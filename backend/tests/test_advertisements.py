"""Run from the backend folder:  python -m pytest tests/test_advertisements.py -q"""
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from io import BytesIO

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("AUTH_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("STORAGE_ROOT", tempfile.mkdtemp())

import pytest  # noqa: E402
from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import advertisement_routes, auth_routes, candidates_routes, engagement_routes, portal_routes, profile_routes  # noqa: E402
from services import storage  # noqa: E402
from helpers import apply, complete_profile, full_form  # noqa: E402

app = FastAPI()
for r in (auth_routes, portal_routes, engagement_routes, advertisement_routes, profile_routes, candidates_routes):
    app.include_router(r.router)
init_db()
seed_admin()
c = TestClient(app)
CODES = {}

PDF = "data:application/pdf;base64," + "JVBERi0xLjQK" * 10  # "%PDF-1.4\n" repeated
JPEG = "data:image/jpeg;base64," + "/9j/4AAQSkZJRgABAQ" * 20
CV = "Applicant CV text with GIS, remote sensing and ArcGIS experience over several years."
FORM = full_form(name="Ayesha Khan", email="ayesha.ad@x.com", cnic="61101-1234567-8", fatherName="Khan Sahib")


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def day(offset: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=offset)).strftime("%Y-%m-%d")


def admin():
    return c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]


def candidate(email, name="Test Applicant"):
    auth_routes._deliver_code = lambda e, code: CODES.__setitem__(e, code)
    assert c.post("/api/auth/register/send-code", json={"email": email}).status_code == 200
    return c.post("/api/auth/register", json={"full_name": name, "email": email, "password": "Passw0rd123", "code": CODES[email]}).json()["token"]


def new_ad(tok, **kw):
    body = {"title": "NDMA Advertisement", "announcement_date": day(0), "closing_date": day(10), "status": "active", **kw}
    res = c.post("/api/advertisements", headers=h(tok), json=body)
    assert res.status_code == 201, res.text
    return res.json()


def new_post(tok, ad_id, name="GIS Analyst", **kw):
    body = {"post_name": name, "package_equivalent": "PPS-07", "number_of_vacancies": 2,
            "criteria": {"minExperience": 2, "required": ["GIS", "gis", " ArcGIS "], "education": "master"}, "required_documents": [], **kw}
    res = c.post(f"/api/advertisements/{ad_id}/posts", headers=h(tok), json=body)
    assert res.status_code == 201, res.text
    return res.json()


def open_post_ids(tok):
    return {p["id"] for a in c.get("/api/portal/advertisements", headers=h(tok)).json() for p in a["posts"]}


def test_any_number_of_ads_and_posts_without_code_changes():
    a = admin()
    ad1 = new_ad(a, title="Advertisement 1/2026", closing_date=day(5))
    posts1 = [new_post(a, ad1["id"], f"Post {i}") for i in range(5)]
    ad2 = new_ad(a, title="Advertisement 2/2026", closing_date=day(30))
    posts2 = [new_post(a, ad2["id"], f"Role {i}") for i in range(20)]
    listed = {x["id"]: x for x in c.get("/api/advertisements", headers=h(a)).json()}
    assert len(listed[ad1["id"]]["posts"]) == 5 and len(listed[ad2["id"]]["posts"]) == 20
    assert listed[ad1["id"]]["closing_date"] == day(5) and listed[ad2["id"]]["effective_status"] == "open"
    # criteria are cleaned (duplicates / blanks removed) and folders follow the records
    assert posts1[0]["criteria"]["required"] == ["GIS", "ArcGIS"] and posts1[0]["required_documents"] == []
    for p in posts1 + posts2:
        assert os.path.isdir(os.path.join(storage.STORAGE_ROOT, storage.post_dir(p["advertisement_id"], p["id"])))
    # keywords added while screening are saved on the post, leaving the other criteria alone
    kw = c.put(f"/api/posts/{posts1[0]['id']}/keywords", headers=h(a), json={"keywords": ["flood mapping", " "]}).json()
    assert kw["criteria"]["keywords"] == ["flood mapping"] and kw["criteria"]["required"] == ["GIS", "ArcGIS"]
    synced = next(p for p in c.get("/api/portal/posts-all", headers=h(a)).json() if p["post_id"] == posts1[0]["id"])
    assert synced["keywords"] == ["flood mapping"] and synced["updated_at"] and synced["ad_title"] == "Advertisement 1/2026"
    # validation
    assert c.post("/api/advertisements", headers=h(a), json={"title": "Bad", "announcement_date": day(5), "closing_date": day(1)}).status_code == 400
    assert c.post("/api/advertisements", headers=h(a), json={"title": "Bad", "announcement_date": "05/10/2026", "closing_date": day(1)}).status_code == 422
    assert c.post(f"/api/advertisements/{ad1['id']}/posts", headers=h(a), json={"post_name": "X", "required_documents": ["passport"]}).status_code == 422


def test_dates_status_and_auto_close():
    a = admin()
    tok = candidate("dates@x.com")
    complete_profile(c, tok)
    draft = new_ad(a, status="draft")
    scheduled = new_ad(a, announcement_date=day(3), closing_date=day(9))
    closing = new_ad(a, closing_date=day(0))
    pd, ps, pc = (new_post(a, x["id"])["id"] for x in (draft, scheduled, closing))
    visible = open_post_ids(tok)
    assert pd not in visible and ps not in visible and pc in visible  # last day is still open
    assert c.get("/api/advertisements", headers=h(a)).json()  # HR still sees all of them
    statuses = {x["id"]: x["effective_status"] for x in c.get("/api/advertisements", headers=h(a)).json()}
    assert statuses[draft["id"]] == "draft" and statuses[scheduled["id"]] == "scheduled" and statuses[closing["id"]] == "open"

    # past the closing date it closes automatically; extending the date reopens it
    body = {k: closing[k] for k in ("title", "reference_no", "description", "status")}
    c.put(f"/api/advertisements/{closing['id']}", headers=h(a), json={**body, "announcement_date": day(-5), "closing_date": day(-1)})
    assert pc not in open_post_ids(tok)
    assert apply(c, tok, pc).status_code == 404
    c.put(f"/api/advertisements/{closing['id']}", headers=h(a), json={**body, "announcement_date": day(-5), "closing_date": day(4)})
    assert pc in open_post_ids(tok)
    # HR can close it early, and deactivate a single post
    c.put(f"/api/advertisements/{closing['id']}", headers=h(a), json={**body, "announcement_date": day(-5), "closing_date": day(4), "status": "closed"})
    assert pc not in open_post_ids(tok)
    open_ad = new_ad(a)
    p1, p2 = new_post(a, open_ad["id"], "Post A")["id"], new_post(a, open_ad["id"], "Post B")["id"]
    assert c.put(f"/api/posts/{p1}/active", headers=h(a), json={"is_active": False}).status_code == 200
    assert p1 not in open_post_ids(tok) and p2 in open_post_ids(tok)


def test_apply_with_required_documents_and_secure_storage():
    a = admin()
    ad = new_ad(a, title="Advertisement 3/2026")
    post = new_post(a, ad["id"], "Deputy Manager GIS", required_documents=["photo", "cnic", "degree", "experience"])
    other = new_post(a, ad["id"], "Assistant Manager GIS")
    tok = candidate("ayesha.ad@x.com", "Ayesha Khan")

    # documents are checked by content, not by name: an HTML file labelled as PDF, or a PDF as the photo, is refused
    up = lambda t, data: c.post("/api/profile/documents", headers=h(tok), json={"doc_type": t, "file_name": "x.pdf", "data": data})  # noqa: E731
    assert up("experience", "data:application/pdf;base64,PGh0bWw+").status_code == 400
    assert up("photo", PDF).status_code == 400

    # a profile missing documents the post requires: Apply Now is blocked and says what is missing
    complete_profile(c, tok, FORM, docs=("cnic",), cv="Ayesha CV.pdf")
    elig = c.get(f"/api/portal/posts/{post['id']}/eligibility", headers=h(tok)).json()
    assert elig["profile_complete"] and not elig["eligible"]
    assert {x["label"] for x in elig["checks"] if not x["ok"]} == {"Degree / certificate", "Experience letter"}
    missing = apply(c, tok, post["id"])
    assert missing.status_code == 400 and "Experience letter" in missing.json()["detail"]

    for t in ("degree", "experience"):
        assert up(t, PDF).status_code == 201
    assert c.get(f"/api/portal/posts/{post['id']}/eligibility", headers=h(tok)).json()["eligible"]
    ok = apply(c, tok, post["id"])
    assert ok.status_code == 201, ok.text
    app_id = ok.json()["id"]
    assert apply(c, tok, post["id"]).status_code == 409  # duplicate application
    # no limit on posts per advertisement
    assert apply(c, tok, other["id"]).status_code == 201

    # folder layout: Advertisement_x/Post_y/Candidate_z/{NDMA_Form,CV,Other_Documents}
    listed = c.get(f"/api/portal/applications/{app_id}/documents", headers=h(a)).json()
    assert {d["doc_type"] for d in listed} == {"ndma_form", "cv", "photo", "cnic", "degree", "experience"}
    assert all("file_path" not in d for d in listed)  # physical paths never leave the server
    from auth.db import get_db
    with get_db() as db:
        app_row = db.execute("SELECT * FROM applications WHERE id = ?", (app_id,)).fetchone()
        rows = {r["doc_type"]: r for r in db.execute("SELECT * FROM application_documents WHERE application_id = ?", (app_id,))}
    folder = app_row["storage_dir"].replace("\\", "/")
    assert folder.startswith(f"Advertisement_{ad['id']:03d}/Post_{post['id']:03d}/Candidate_")
    assert rows["ndma_form"]["file_path"].startswith(folder + "/NDMA_Form/")
    assert rows["cv"]["file_path"].startswith(folder + "/CV/")
    assert rows["cnic"]["file_path"].startswith(folder + "/Other_Documents/")
    assert "cnic.pdf" not in rows["cnic"]["file_path"]  # server-generated names, original kept as metadata
    with open(os.path.join(storage.STORAGE_ROOT, rows["ndma_form"]["file_path"]), "rb") as f:
        assert f.read(5) == b"%PDF-"

    # HR views files through the API; the photo comes back with the application
    one = c.get(f"/api/portal/applications/{app_id}", headers=h(a)).json()
    assert one["photo"].startswith("data:image/jpeg;base64,") and one["ad_title"] == "Advertisement 3/2026"
    form_doc = next(d for d in listed if d["doc_type"] == "ndma_form")
    assert c.get(f"/api/portal/documents/{form_doc['id']}", headers=h(a)).json()["file_data"].startswith("data:application/pdf;base64,")
    assert c.get(f"/api/portal/documents/{form_doc['id']}", headers=h(tok)).status_code == 403
    mine = c.get("/api/portal/applications/mine", headers=h(tok)).json()
    assert {m["ad_title"] for m in mine} == {"Advertisement 3/2026"} and len(mine) == 2

    # deleting is blocked once there are applications; withdrawing removes the files
    assert c.delete(f"/api/posts/{post['id']}", headers=h(a)).status_code == 409
    assert c.delete(f"/api/advertisements/{ad['id']}", headers=h(a)).status_code == 409
    assert c.delete(f"/api/portal/applications/mine/{app_id}", headers=h(tok)).status_code == 200
    assert not os.path.exists(os.path.join(storage.STORAGE_ROOT, folder))


def test_storage_refuses_paths_outside_root():
    for bad in ("../../etc/passwd", "/etc/passwd", "Advertisement_001/../../x"):
        with pytest.raises(HTTPException):
            storage.read(bad)
    with pytest.raises(HTTPException):
        storage.decode_data_url("data:application/pdf;base64,TVqQAAMAAAAEAAAA", (storage.MIME["pdf"],), 1024, "file")  # an .exe


def test_scores_stats_and_excel_export():
    from openpyxl import load_workbook

    a = admin()
    ad = new_ad(a, title="Advertisement 4/2026")
    post = new_post(a, ad["id"], "Manager AI")
    empty = new_post(a, ad["id"], "Manager Data")
    ids = []
    for i, name in enumerate(("Bilal", "Sana", "Omar")):
        tok = candidate(f"{name.lower()}.st@x.com", name)
        complete_profile(c, tok, {**FORM, "name": name})
        ids.append(apply(c, tok, post["id"]).json()["id"])
    for app_id, score in zip(ids, (82.4, 61, 35)):
        assert c.put(f"/api/portal/applications/{app_id}/score", headers=h(a), json={"ai_score": score, "grade": "Good", "detail": {"total": score}}).status_code == 200
    assert c.put(f"/api/portal/applications/{ids[0]}/score", headers=h(a), json={"ai_score": 101}).status_code == 422
    c.put(f"/api/portal/applications/{ids[0]}/status", headers=h(a), json={"status": "shortlisted"})
    c.put(f"/api/portal/applications/{ids[1]}/status", headers=h(a), json={"status": "interview"})
    c.put(f"/api/portal/applications/{ids[2]}/status", headers=h(a), json={"status": "rejected"})

    rows = {r["id"]: r for r in c.get(f"/api/portal/applications?advertisement_id={ad['id']}", headers=h(a)).json()}
    assert set(rows) == set(ids) and rows[ids[0]]["ai_score"] == 82.4 and rows[ids[0]]["screening_status"] == "Good"

    st = {p["post_id"]: p for p in c.get("/api/portal/stats", headers=h(a)).json()["posts"]}
    assert st[post["id"]]["total"] == 3 and st[post["id"]]["shortlisted"] == 2 and st[post["id"]]["avg_score"] == round((82.4 + 61 + 35) / 3, 1)
    assert st[post["id"]]["by_status"] == {"shortlisted": 1, "interview": 1, "rejected": 1}
    assert st[empty["id"]]["total"] == 0 and st[empty["id"]]["avg_score"] is None

    res = c.get(f"/api/portal/export/shortlisted.xlsx?advertisement_id={ad['id']}", headers=h(a))
    assert res.status_code == 200 and "spreadsheetml" in res.headers["content-type"]
    ws = load_workbook(BytesIO(res.content)).active
    data = [[cell.value for cell in row] for row in ws.iter_rows(min_row=2)]
    assert [r[3] for r in data] == ["Bilal", "Sana"]  # shortlisted only, best score first
    assert data[0][1] == "Advertisement 4/2026" and data[0][2] == "Manager AI" and data[0][10] == 82.4 and data[0][5] == FORM["cnic"]
    everyone = load_workbook(BytesIO(c.get(f"/api/portal/export/shortlisted.xlsx?post_id={post['id']}&all_stages=true", headers=h(a)).content)).active
    assert everyone.max_row == 4
    tok = candidate("nosy.st@x.com")
    assert c.get("/api/portal/export/shortlisted.xlsx", headers=h(tok)).status_code == 403
    assert c.get("/api/portal/stats", headers=h(tok)).status_code == 403
    assert json.loads(c.get(f"/api/portal/applications/{ids[0]}", headers=h(a)).json()["form_data"])["bloodGroup"] == "B+"


def test_profile_once_then_eligibility_and_snapshot():
    a = admin()
    ad = new_ad(a, title="Advertisement 5/2026")
    senior = new_post(a, ad["id"], "Director GIS", criteria={"minExperience": 12, "required": ["GIS"], "education": "phd"})
    junior = new_post(a, ad["id"], "GIS Officer", criteria={"minExperience": 2, "required": ["GIS"], "education": "bachelor"}, required_documents=["photo"])
    tok = candidate("profile.flow@x.com", "Profile Flow")

    # no profile yet: cannot apply
    assert c.get("/api/profile", headers=h(tok)).json()["exists"] is False
    r = apply(c, tok, junior["id"])
    assert r.status_code == 400 and "Complete your profile" in r.json()["detail"]

    # incomplete profile: the missing parts are listed (marital status, present address, photo, ...)
    p = c.put("/api/profile", headers=h(tok), json={"form": full_form(maritalStatus="Divorced", gender="Unknown", presentSameAsPermanent=False, presentAddress="")}).json()
    assert not p["completed"] and {"Gender", "Marital status", "Present address", "Passport-size photograph"} <= set(p["missing"])
    # "same as above" copies the permanent address into the present address
    p = c.put("/api/profile", headers=h(tok), json={"form": full_form(presentAddress="old", presentSameAsPermanent=True)}).json()
    assert p["form"]["presentAddress"] == p["form"]["permanentAddress"] == "House 1, Street 2, Lahore"
    # older forms used "address"; it is read as the permanent address
    p = c.put("/api/profile", headers=h(tok), json={"form": {**full_form(permanentAddress=""), "address": "Old street"}}).json()
    assert p["form"]["permanentAddress"] == "Old street"

    p = complete_profile(c, tok, full_form(name="Profile Flow", email="profile.flow@x.com"), docs=())
    assert p["completed"] and p["missing"] == [] and 8 <= p["experience_years"] <= 9.5
    assert p["form"]["maritalStatus"] == "Single" and "presentOrg" not in p["form"]

    # eligibility: 12 years + PhD are not met, and the application is blocked with the reasons
    elig = c.get(f"/api/portal/posts/{senior['id']}/eligibility", headers=h(tok)).json()
    assert not elig["eligible"] and [x["ok"] for x in elig["checks"]] == [False, False]
    r = apply(c, tok, senior["id"])
    assert r.status_code == 400 and "12 years" in r.json()["detail"] and "PhD" in r.json()["detail"]
    assert c.post("/api/portal/applications", headers=h(tok), json={"post_id": junior["id"]}).status_code == 400  # declaration required
    app_id = apply(c, tok, junior["id"]).json()["id"]

    # the profile stays editable; the submitted application keeps its snapshot
    c.put("/api/profile", headers=h(tok), json={"form": full_form(name="Changed Name", email="profile.flow@x.com")})
    one = c.get(f"/api/portal/applications/{app_id}", headers=h(a)).json()
    saved = json.loads(one["form_data"])
    assert saved["name"] == "Profile Flow" and saved["maritalStatus"] == "Single" and saved["presentAddress"] == saved["permanentAddress"]
    assert "Profile Flow" in one["cv_text"] and "Present Address" in one["cv_text"]
    # profile documents can be replaced (one photo kept) and removed
    docs = c.get("/api/profile", headers=h(tok)).json()["documents"]
    assert [d["doc_type"] for d in docs] == ["photo"]
    assert c.get(f"/api/profile/documents/{docs[0]['id']}", headers=h(tok)).json()["file_data"].startswith("data:image/jpeg")
    other = candidate("other.profile@x.com")
    assert c.get(f"/api/profile/documents/{docs[0]['id']}", headers=h(other)).status_code == 404  # someone else's
    assert c.delete(f"/api/profile/documents/{docs[0]['id']}", headers=h(tok)).status_code == 200
    assert not c.get("/api/profile", headers=h(tok)).json()["completed"]  # photo is required
    assert c.get(f"/api/portal/applications/{app_id}/documents", headers=h(a)).json()[1]["doc_type"] == "photo"  # the application kept its copy


def test_deleting_a_user_removes_their_files():
    a = admin()
    post = new_post(a, new_ad(a)["id"], "Cleanup Post")
    tok = candidate("cleanup.user@x.com")
    complete_profile(c, tok, docs=("cnic",))
    app_id = apply(c, tok, post["id"]).json()["id"]
    from auth.db import get_db
    with get_db() as db:
        app_dir = db.execute("SELECT storage_dir FROM applications WHERE id = ?", (app_id,)).fetchone()["storage_dir"]
        prof_dir = storage.profile_dir(db.execute("SELECT candidate_id FROM applications WHERE id = ?", (app_id,)).fetchone()["candidate_id"])
    assert os.path.isdir(os.path.join(storage.STORAGE_ROOT, app_dir)) and os.path.isdir(os.path.join(storage.STORAGE_ROOT, prof_dir))
    uid = c.get("/api/auth/me", headers=h(tok)).json()["id"]
    from routes import users_routes
    users_routes.delete_user(uid, {"id": -1})
    assert not os.path.exists(os.path.join(storage.STORAGE_ROOT, app_dir)) and not os.path.exists(os.path.join(storage.STORAGE_ROOT, prof_dir))


def test_photo_is_required_to_apply():
    a = admin()
    ad = new_ad(a, title="Advertisement 7/2026")
    post = new_post(a, ad["id"], "Data Officer")  # HR ticked no documents: the photograph is still required
    tok = candidate("no.photo@x.com", "No Photo")
    p = complete_profile(c, tok, full_form(email="no.photo@x.com"), docs=(), photo=False)
    assert not p["completed"] and p["missing"] == ["Passport-size photograph"]
    r = apply(c, tok, post["id"])
    assert r.status_code == 400 and "Passport-size photograph" in r.json()["detail"]


def test_qualification_needs_all_fields_and_passing_year():
    a = admin()
    post = new_post(a, new_ad(a, title="Advertisement 8/2026")["id"], "Records Officer", criteria={"minExperience": 0, "required": ["Records"], "education": "none"})
    tok = candidate("quals.check@x.com", "Quals Check")
    q = lambda **kw: [{"degree": "BS", "specialization": "Commerce", "board": "AIOU", "year": "2025", **kw}, {"degree": "", "specialization": "", "board": "", "year": ""}]  # noqa: E731
    p = complete_profile(c, tok, full_form(email="quals.check@x.com", qualifications=q(year="")), docs=())
    assert not p["completed"] and p["missing"] == ["Academic qualification 1 (passing year)"]
    r = apply(c, tok, post["id"])
    assert r.status_code == 400 and "passing year" in r.json()["detail"]
    p = c.put("/api/profile", headers=h(tok), json={"form": full_form(email="quals.check@x.com", qualifications=q(year="1890", board=""))}).json()
    assert p["missing"] == ["Academic qualification 1 (board / university, passing year)"]
    # a row with only a year still needs the rest; an empty row is ignored
    p = c.put("/api/profile", headers=h(tok), json={"form": full_form(email="quals.check@x.com", qualifications=q() + [{"degree": "", "specialization": "", "board": "", "year": "2019"}])}).json()
    assert p["missing"] == ["Academic qualification 3 (degree / certificate, specialization, board / university)"]
    p = c.put("/api/profile", headers=h(tok), json={"form": full_form(email="quals.check@x.com", qualifications=q())}).json()
    assert p["completed"] and p["missing"] == []
    r = apply(c, tok, post["id"])
    assert r.status_code == 201, r.text


def test_post_weightage_for_all_applicants():
    a = admin()
    post = new_post(a, new_ad(a, title="Advertisement 9/2026")["id"], "Deputy Manager GIS")
    w = {"required": 50, "experience": 10, "nice": 10, "education": 10, "credentials": 10, "keywords": 10}
    url = f"/api/posts/{post['id']}/weights"
    r = c.put(url, headers=h(a), json={"weights": w})
    assert r.status_code == 200 and r.json()["criteria"]["weights"] == w and r.json()["updated_at"]
    listed = {p["post_id"]: p for p in c.get("/api/portal/posts-all", headers=h(a)).json()}
    assert listed[post["id"]]["weights"] == w
    # must cover all six criteria with whole numbers 0-100 that add up to 100
    r = c.put(url, headers=h(a), json={"weights": {**w, "required": 40}})
    assert r.status_code == 422 and "add up to 100 (they add up to 90)" in r.json()["detail"]
    assert c.put(url, headers=h(a), json={"weights": {k: v for k, v in w.items() if k != "keywords"}}).status_code == 422
    assert c.put(url, headers=h(a), json={"weights": {**w, "required": 150, "experience": -40}}).status_code == 422
    # editing the post's other criteria (post form, keywords) keeps the weightage
    body = {"post_name": "Deputy Manager GIS", "criteria": {"minExperience": 3, "required": ["GIS"], "education": "master"}, "required_documents": []}
    assert c.put(f"/api/posts/{post['id']}", headers=h(a), json=body).json()["criteria"]["weights"] == w
    assert c.put(f"/api/posts/{post['id']}/keywords", headers=h(a), json={"keywords": ["flood"]}).json()["criteria"]["weights"] == w
    # back to the default weightage; candidates may not change it
    assert c.put(url, headers=h(a), json={"weights": None}).json()["criteria"]["weights"] is None
    assert c.put(url, headers=h(candidate("weights.cand@x.com")), json={"weights": w}).status_code == 403


def test_university_tiers_persist_on_post():
    a = admin()
    post = new_post(a, new_ad(a, title="Advertisement 10/2026")["id"], "Analyst")
    criteria = {
        "international": ["University of Oxford"],
        "national": ["NUST"],
        "weight": 10,
    }
    url = f"/api/posts/{post['id']}/university-criteria"
    response = c.put(url, headers=h(a), json={"universityCriteria": criteria})
    assert response.status_code == 200, response.text
    listed = {p["post_id"]: p for p in c.get("/api/portal/posts-all", headers=h(a)).json()}
    assert listed[post["id"]]["universityCriteria"] == {**criteria, "universities": []}
    assert c.put(url, headers=h(a), json={"universityCriteria": {**criteria, "weight": 16}}).status_code == 422


def test_candidate_database_stores_university_score():
    a = admin()
    body = {
        "full_name": "Ayesha Khan",
        "education": [{"degree": "MS", "field_of_study": "GIS", "institution": "NUST", "completion_year": 2017}],
        "university_score": 80,
        "university_weight": 10,
        "university_tier": "top_national",
        "overall_score": 84,
    }
    created = c.post("/api/candidates", headers=h(a), json=body)
    assert created.status_code == 201, created.text
    candidate_id = created.json()["data"]["id"]
    stored = c.get(f"/api/candidates/{candidate_id}", headers=h(a))
    assert stored.status_code == 200
    assert stored.json()["data"]["university_score"] == 80
    assert stored.json()["data"]["university_weight"] == 10
    assert stored.json()["data"]["university_tier"] == "top_national"
    assert stored.json()["data"]["education"][0]["institution"] == "NUST"
