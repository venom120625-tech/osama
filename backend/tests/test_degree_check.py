"""Run from the backend folder:  python -m pytest tests/test_degree_check.py -q"""
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("AUTH_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("STORAGE_ROOT", tempfile.mkdtemp())

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import advertisement_routes, auth_routes, portal_routes, profile_routes  # noqa: E402
from services.profile_form import applicant_subjects, degree_level, degree_subjects, jd_subjects  # noqa: E402
from helpers import apply, complete_profile, full_form, h  # noqa: E402

app = FastAPI()
for r in (auth_routes, portal_routes, advertisement_routes, profile_routes):
    app.include_router(r.router)
init_db()
seed_admin()
c = TestClient(app)
CODES = {}
IT = ["Computer Science", "Software Engineering", "IT"]


def day(n):
    return (datetime.now(timezone.utc) + timedelta(days=n)).strftime("%Y-%m-%d")


def admin():
    return c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]


def candidate(email):
    auth_routes._deliver_code = lambda e, code: CODES.__setitem__(e, code)
    c.post("/api/auth/register/send-code", json={"email": email})
    return c.post("/api/auth/register", json={"full_name": "Applicant", "email": email, "password": "Passw0rd123", "code": CODES[email]}).json()["token"]


def quals(*rows):
    return {"qualifications": [{"degree": d, "specialization": s, "board": "Uni", "year": "2015"} for d, s in rows]}


def test_subject_matching_on_real_spellings():
    ok = lambda *rows: bool(degree_subjects(quals(*rows), IT)[0])  # noqa: E731
    assert ok(("bs", "computer science")) and ok(("Bachelor", "Information Technology")) and ok(("bachelors in computer science", ""))
    assert ok(("BSCS", "")) and ok(("ms / mphil", "Software Engineering")) and ok(("BS", "Computer Sciences")) and ok(("bit", ""))
    assert not ok(("bs", "Electrical Engineering")) and not ok(("bs", "computer")) and not ok(("master", "Project Management"))
    # school certificates never count, even in a matching subject
    assert not ok(("intermediate / hssc (fa, fsc, ics)", "Computer Science"), ("matric / ssc", "science"))
    # a Master's post needs the subject at Master's level
    assert not degree_subjects(quals(("bs", "computer science"), ("mba", "finance")), IT, need_level=3)[0]
    assert degree_level("BSCS") == 2 and degree_level("MSCS") == 3 and degree_level("bbs") == 2


def test_subject_suggestions():
    assert jd_subjects("BS / BE in Computer Science, Software Engineering, IT or a related field from an HEC recognized university.") == [
        "Computer Science", "Software Engineering", "Information Technology"]
    assert jd_subjects("16 years of education in Environmental Sciences/Geography/Disaster Management with GIS skills.") == [
        "Environmental Science", "Disaster Management", "Geography"]
    assert jd_subjects("") == []
    forms = [{"qualifications": [{"degree": "BS", "specialization": s}, {"degree": "FSc", "specialization": "Pre-Engineering"}]}
             for s in ("Computer Science", "CS", "Information Technology")]
    assert applicant_subjects(forms) == [("Computer Science", 2), ("Information Technology", 1)]  # FSc never counts


def test_degree_check_flow():
    a = admin()
    ad = c.post("/api/advertisements", headers=h(a), json={"title": "IT posts", "announcement_date": day(0), "closing_date": day(9), "status": "active"}).json()
    post = c.post(f"/api/advertisements/{ad['id']}/posts", headers=h(a), json={"post_name": "Assistant Manager (IT Ops)", "required_documents": []}).json()
    form = lambda email, subject: full_form(email=email, qualifications=[{"degree": "BS", "specialization": subject, "board": "NUST", "year": "2016"}])  # noqa: E731
    people = {}
    for email, subject in [("cs@x.com", "Computer Science"), ("ee@x.com", "Electrical Engineering"), ("eng@x.com", "English")]:
        tok = candidate(email)
        complete_profile(c, tok, form=form(email, subject))
        people[email] = (tok, apply(c, tok, post["id"]).json()["id"])

    # HR adds the accepted subjects after people applied: the preview lists who does not match, and changes nothing
    body = {"post_name": "Assistant Manager (IT Ops)", "required_documents": [], "criteria": {"degreeSubjects": IT}}
    assert c.put(f"/api/posts/{post['id']}", headers=h(a), json=body).json()["criteria"]["degreeSubjects"] == IT
    preview = c.post(f"/api/portal/posts/{post['id']}/degree-check", headers=h(a), json={"apply": False}).json()
    assert {x["email"] for x in preview["not_eligible"]} == {"ee@x.com", "eng@x.com"} and preview["eligible"] == 1
    assert "BS Electrical Engineering" in next(x["note"] for x in preview["not_eligible"] if x["email"] == "ee@x.com")
    sug = preview["suggestions"]
    assert "Electrical Engineering" in {x["subject"] for x in sug["applicants"]} and "Computer Science" in sug["common"]
    pasted = c.post(f"/api/portal/posts/{post['id']}/degree-check", headers=h(a), json={"apply": False, "jd": "MS in Data Science or AI"}).json()
    assert pasted["suggestions"]["jd"] == ["Data Science", "Artificial Intelligence"] and pasted["has_jd"]
    listed = lambda: {r["email"]: r["eligibility"] for r in c.get(f"/api/portal/applications?post_id={post['id']}", headers=h(a)).json()}  # noqa: E731
    assert set(listed().values()) == {""}

    # applying marks them; the status (and so no regret message) is untouched
    assert c.post(f"/api/portal/posts/{post['id']}/degree-check", headers=h(a), json={"apply": True}).json()["applied"]
    assert listed() == {"cs@x.com": "", "ee@x.com": "not_eligible", "eng@x.com": "not_eligible"}
    assert {r["status"] for r in c.get(f"/api/portal/applications?post_id={post['id']}", headers=h(a)).json()} == {"new"}

    # HR can restore one by hand, and a later check keeps that decision
    ee_app = people["ee@x.com"][1]
    assert c.put(f"/api/portal/applications/{ee_app}/eligibility", headers=h(a), json={"eligible": True}).status_code == 200
    again = c.post(f"/api/portal/posts/{post['id']}/degree-check", headers=h(a), json={"apply": True}).json()
    assert again["marked_eligible_by_hand"] == 1 and [x["email"] for x in again["not_eligible"]] == ["eng@x.com"]
    assert listed()["ee@x.com"] == "override"

    # new applicants with a non-matching degree cannot apply at all
    tok = candidate("bio@x.com")
    complete_profile(c, tok, form=form("bio@x.com", "Biology"))
    check = c.get(f"/api/portal/posts/{post['id']}/eligibility", headers=h(tok)).json()
    degree_row = next(x for x in check["checks"] if x["label"].startswith("Degree in"))
    assert not degree_row["ok"] and "Biology" in degree_row["detail"] and not check["eligible"]
    assert apply(c, tok, post["id"]).status_code == 400

    # removing the subjects clears every automatic mark
    c.put(f"/api/posts/{post['id']}", headers=h(a), json={**body, "criteria": {"degreeSubjects": []}})
    c.post(f"/api/portal/posts/{post['id']}/degree-check", headers=h(a), json={"apply": True})
    assert listed()["eng@x.com"] == ""
