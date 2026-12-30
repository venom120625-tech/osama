"""Run from the backend folder:  python -m pytest tests/test_wings.py -q"""
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from io import BytesIO

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("AUTH_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("STORAGE_ROOT", tempfile.mkdtemp())

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import (advertisement_routes, auth_routes, candidates_routes, engagement_routes, portal_routes,  # noqa: E402
                    profile_routes, users_routes, wings_routes)
from helpers import apply, complete_profile, full_form, h  # noqa: E402

app = FastAPI()
for r in (auth_routes, users_routes, wings_routes, portal_routes, engagement_routes, advertisement_routes, profile_routes, candidates_routes):
    app.include_router(r.router)
init_db()
seed_admin()
c = TestClient(app)
CODES = {}


def day(offset: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=offset)).strftime("%Y-%m-%d")


def login(email, password="Passw0rd123"):
    res = c.post("/api/auth/login", json={"email": email, "password": password, "portal": "staff"})
    assert res.status_code == 200, res.text
    return res.json()["token"]


def admin():
    return login("admin@talentlens.local", "Admin@12345")


def candidate(email):
    auth_routes._deliver_code = lambda e, code: CODES.__setitem__(e, code)
    assert c.post("/api/auth/register/send-code", json={"email": email}).status_code == 200
    return c.post("/api/auth/register", json={"full_name": "Applicant", "email": email, "password": "Passw0rd123", "code": CODES[email]}).json()["token"]


def wing(tok, name):
    res = c.post("/api/wings", headers=h(tok), json={"name": name})
    assert res.status_code == 201, res.text
    return res.json()["id"]


def staff(tok, email, role, **kw):
    return c.post("/api/users", headers=h(tok), json={"full_name": "Staff Member", "email": email, "password": "Passw0rd123", "role": role, **kw})


def post(tok, ad_id, name, wing_id):
    res = c.post(f"/api/advertisements/{ad_id}/posts", headers=h(tok), json={"post_name": name, "required_documents": [], "wing_id": wing_id})
    assert res.status_code == 201, res.text
    return res.json()


def test_wings_and_staff_accounts():
    a = admin()
    ops = wing(a, "Operations Wing")
    assert c.post("/api/wings", headers=h(a), json={"name": "  operations   wing "}).status_code == 409
    assert c.put(f"/api/wings/{ops}", headers=h(a), json={"name": "Operations"}).json()["name"] == "Operations"

    # an Executive Director needs a wing; designations come from the fixed list
    assert staff(a, "ed0@ndma.gov.pk", "ed").status_code == 400
    assert staff(a, "ed0@ndma.gov.pk", "ed", wing_id=9999).status_code == 400
    assert staff(a, "ed0@ndma.gov.pk", "ed", wing_id=ops, designation="Chief").status_code == 400
    ed = staff(a, "ed0@ndma.gov.pk", "ed", wing_id=ops, designation="Executive Director")
    assert ed.status_code == 201, ed.text
    assert ed.json()["wing_id"] == ops and ed.json()["designation"] == "Executive Director" and ed.json()["role"] == "ed"
    hr = staff(a, "mgr0@ndma.gov.pk", "hr", designation="Deputy Manager").json()
    assert hr["wing_id"] is None and hr["designation"] == "Deputy Manager"

    # changing the account keeps the rule: no wing, no Executive Director
    uid = ed.json()["id"]
    assert c.patch(f"/api/users/{uid}", headers=h(a), json={"wing_id": None}).status_code == 400
    assert c.patch(f"/api/users/{hr['id']}", headers=h(a), json={"role": "ed"}).status_code == 400
    moved = c.patch(f"/api/users/{hr['id']}", headers=h(a), json={"role": "ed", "wing_id": ops, "designation": "Senior Manager"})
    assert moved.status_code == 200 and moved.json()["role"] == "ed" and moved.json()["designation"] == "Senior Manager"
    assert c.patch(f"/api/users/{hr['id']}", headers=h(a), json={"is_active": True}).json()["wing_id"] == ops  # left alone

    # a wing in use cannot be deleted; an empty one can
    listed = {w["id"]: w for w in c.get("/api/wings", headers=h(a)).json()}
    assert listed[ops]["user_count"] == 2
    assert c.delete(f"/api/wings/{ops}", headers=h(a)).status_code == 409
    assert c.delete(f"/api/wings/{wing(a, 'Spare Wing')}", headers=h(a)).status_code == 200

    # Executive Directors sign in at the staff page but cannot manage wings or users
    t = login("ed0@ndma.gov.pk")
    assert c.get("/api/auth/me", headers=h(t)).json()["wing_id"] == ops
    assert c.get("/api/wings", headers=h(t)).status_code == 200
    assert c.post("/api/wings", headers=h(t), json={"name": "Mine"}).status_code == 403
    assert c.get("/api/users", headers=h(t)).status_code == 403


def test_executive_director_sees_only_own_wing():
    a = admin()
    w1, w2 = wing(a, "Wing One"), wing(a, "Wing Two")
    ad = c.post("/api/advertisements", headers=h(a), json={"title": "NDMA Ad", "announcement_date": day(0), "closing_date": day(10), "status": "active"}).json()
    mine, other = post(a, ad["id"], "Mine Post", w1), post(a, ad["id"], "Other Post", w2)
    assert mine["wing_id"] == w1
    # editing a post without sending the wing keeps it
    kept = c.put(f"/api/posts/{mine['id']}", headers=h(a), json={"post_name": "Mine Post", "required_documents": []}).json()
    assert kept["wing_id"] == w1

    tok = candidate("wing.applicant@x.com")
    complete_profile(c, tok, form=full_form(email="wing.applicant@x.com"))
    app_mine = apply(c, tok, mine["id"]).json()["id"]
    app_other = apply(c, tok, other["id"]).json()["id"]
    assert staff(a, "ed1@ndma.gov.pk", "ed", wing_id=w1, designation="Executive Director").status_code == 201
    ed = login("ed1@ndma.gov.pk")

    # lists contain only the wing's posts and applications; HR still sees both
    assert {r["id"] for r in c.get("/api/portal/applications", headers=h(ed)).json()} == {app_mine}
    assert {p["post_id"] for p in c.get("/api/portal/posts-all", headers=h(ed)).json()} == {mine["id"]}
    assert {app_mine, app_other} <= {r["id"] for r in c.get("/api/portal/applications", headers=h(a)).json()}

    # the wing's application can be handled; the other wing's is not found
    assert c.get(f"/api/portal/applications/{app_mine}", headers=h(ed)).status_code == 200
    assert c.post(f"/api/portal/posts/{mine['id']}/degree-check", headers=h(ed), json={"apply": False}).status_code == 200
    set_subjects = c.put(f"/api/posts/{mine['id']}/degree-subjects", headers=h(ed), json={"subjects": ["Computer Science", " IT "]})
    assert set_subjects.status_code == 200 and set_subjects.json()["criteria"]["degreeSubjects"] == ["Computer Science", "IT"]
    assert c.put(f"/api/portal/applications/{app_mine}/status", headers=h(ed), json={"status": "shortlisted"}).status_code == 200
    for method, path, body in [
        ("get", f"/api/portal/applications/{app_other}", None),
        ("put", f"/api/portal/applications/{app_other}/status", {"status": "rejected"}),
        ("put", f"/api/portal/applications/{app_other}/score", {"ai_score": 10}),
        ("put", f"/api/portal/applications/{app_other}/referrer", {"referred_by": "x"}),
        ("get", f"/api/portal/applications/{app_other}/cv-file", None),
        ("get", f"/api/portal/applications/{app_other}/documents", None),
        ("get", f"/api/portal/applications/{app_other}/notifications", None),
        ("post", f"/api/portal/applications/{app_other}/notify", {"subject": "Hello", "body": "Hello there"}),
        ("put", f"/api/posts/{other['id']}/keywords", {"keywords": ["x"]}),
        ("put", f"/api/posts/{other['id']}/weights", {"weights": None}),
        ("post", "/api/portal/slots", {"job_id": str(other["id"]), "starts": ["2099-01-01T09:00:00Z"]}),
        ("post", "/api/candidates", {"job_id": str(other["id"]), "full_name": "X"}),
        ("post", f"/api/portal/posts/{other['id']}/degree-check", {"apply": False}),
        ("put", f"/api/posts/{other['id']}/degree-subjects", {"subjects": ["Law"]}),
    ]:
        res = getattr(c, method)(path, headers=h(ed), **({"json": body} if body is not None else {}))
        assert res.status_code == 404, (path, res.status_code, res.text)
    other_doc = next(d for d in c.get(f"/api/portal/applications/{app_other}/documents", headers=h(a)).json())
    assert c.get(f"/api/portal/documents/{other_doc['id']}", headers=h(ed)).status_code == 404
    assert c.put(f"/api/portal/documents/{other_doc['id']}/review", headers=h(ed), json={"status": "verified"}).status_code == 404
    assert c.get(f"/api/portal/applications/{app_other}", headers=h(a)).json()["status"] == "new"  # untouched

    # bulk messages skip the other wing; slots only for the wing's posts
    bulk = c.post("/api/portal/applications/notify", headers=h(ed), json={"application_ids": [app_mine, app_other], "subject": "Hi", "body": "Hello all"}).json()
    assert bulk["missing"] == [app_other] and bulk["sent"] == 1
    assert c.post("/api/portal/slots", headers=h(ed), json={"job_id": str(mine["id"]), "starts": ["2099-01-01T09:00:00Z"]}).json()["created"] == 1
    c.post("/api/portal/slots", headers=h(a), json={"job_id": str(other["id"]), "starts": ["2099-01-01T10:00:00Z"]})
    slots = c.get("/api/portal/slots", headers=h(ed)).json()
    assert {s["post_id"] for s in slots} == {mine["id"]}
    other_slot = next(s for s in c.get(f"/api/portal/slots?job_id={other['id']}", headers=h(a)).json())
    assert c.delete(f"/api/portal/slots/{other_slot['id']}", headers=h(ed)).status_code == 404

    # Excel export holds only the wing's applicants
    from openpyxl import load_workbook
    res = c.get("/api/portal/export/shortlisted.xlsx?all_stages=true", headers=h(ed))
    posts_in_sheet = {row[2] for row in load_workbook(BytesIO(res.content)).active.iter_rows(min_row=2, values_only=True)}
    assert posts_in_sheet == {"Mine Post"}

    # HR-only work stays with HR
    assert c.post("/api/advertisements", headers=h(ed), json={"title": "Nope", "announcement_date": day(0), "closing_date": day(1)}).status_code == 403
    assert c.put(f"/api/posts/{mine['id']}", headers=h(ed), json={"post_name": "Renamed"}).status_code == 403
    assert c.get("/api/portal/templates", headers=h(ed)).status_code == 403

    # moving the post to another wing takes it out of the Executive Director's view
    c.put(f"/api/posts/{mine['id']}", headers=h(a), json={"post_name": "Mine Post", "required_documents": [], "wing_id": w2})
    assert c.get("/api/portal/applications", headers=h(ed)).json() == []
