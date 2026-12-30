"""Run from the backend folder:  python -m pytest tests/test_upload_limits.py -q

Candidates who sign up under the new limits upload files of at most 2.2 MB, and at most 5 supporting documents per
profile or application (the photograph, CV and generated NDMA form are not counted). Candidates who signed up before
keep the previous limits: 5 MB files, 20 files per profile and 16 per application.
"""
import base64
import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("AUTH_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("STORAGE_ROOT", tempfile.mkdtemp())
for k in ("SMTP_HOST", "SMTP_FROM", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM", "TWILIO_WHATSAPP_FROM"):
    os.environ.pop(k, None)

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import get_db, init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import advertisement_routes, auth_routes, engagement_routes, portal_routes, profile_routes  # noqa: E402
from helpers import JPEG, PDF, apply, complete_profile, full_form, h  # noqa: E402
from services import upload_limits  # noqa: E402

app = FastAPI()
for r in (auth_routes, portal_routes, engagement_routes, advertisement_routes, profile_routes):
    app.include_router(r.router)
init_db()
seed_admin()
c = TestClient(app)
MB = 1024 * 1024
LIMIT = upload_limits.NEW.max_bytes  # 2.2 MB
SIGNED_UP_22 = upload_limits.NEW_LIMITS_FROM  # under the 2.2 MB / 5 documents limits
SIGNED_UP_NOW = upload_limits.DOC_LIMITS_FROM  # under the 300 KB / 3 MB limits for supporting documents
KB = 1024
CODES = {}


def pdf_of(size: int) -> str:
    """A PDF data URL of exactly `size` bytes."""
    return "data:application/pdf;base64," + base64.b64encode(b"%PDF-1.4\n" + b"0" * (size - 9)).decode()


def candidate(email: str, signed_up: str = "") -> str:
    """A new candidate; with signed_up, one who signed up then (before the new limits, for example)."""
    auth_routes._deliver_code = lambda e, code: CODES.__setitem__(e, code)
    assert c.post("/api/auth/register/send-code", json={"email": email}).status_code == 200
    tok = c.post("/api/auth/register", json={"full_name": "Limit Tester", "email": email, "password": "Passw0rd123",
                                             "code": CODES[email]}).json()["token"]
    if signed_up:
        with get_db() as db:
            db.execute("UPDATE users SET created_at = ? WHERE email = ?", (signed_up, email))
    return tok


def admin() -> str:
    return c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]


def open_post(tok: str) -> int:
    ad = c.post("/api/advertisements", headers=h(tok), json={"title": "Ad: limits", "announcement_date": advertisement_routes.today(),
                                                             "closing_date": "2099-12-31", "status": "active"}).json()
    crit = {"minExperience": 1, "required": ["GIS"], "nice": [], "education": "bachelor", "description": "x"}
    return c.post(f"/api/advertisements/{ad['id']}/posts", headers=h(tok), json={"post_name": "GIS Analyst", "criteria": crit, "required_documents": []}).json()["id"]


def test_profile_file_size_limit():
    tok = candidate("size.limit@x.com", signed_up=SIGNED_UP_22)
    up = lambda t, data: c.post("/api/profile/documents", headers=h(tok), json={"doc_type": t, "file_name": "f.pdf", "data": data})  # noqa: E731
    assert up("degree", pdf_of(LIMIT)).status_code == 201
    r = up("degree", pdf_of(LIMIT + 1))
    assert r.status_code == 413 and "2.2 MB" in r.json()["detail"]
    assert up("cv", pdf_of(LIMIT + 1)).status_code == 413
    assert up("cv", pdf_of(2 * MB)).status_code == 201
    assert c.get("/api/profile/upload-limits", headers=h(tok)).json() == {"max_bytes": LIMIT, "max_docs": 5, "doc_max_bytes": LIMIT, "max_total_bytes": None}


def test_profile_document_count_limit():
    tok = candidate("count.limit@x.com", signed_up=SIGNED_UP_22)
    complete_profile(c, tok, full_form(email="count.limit@x.com"), docs=("cnic", "domicile", "degree", "transcript", "experience"), cv="cv.pdf")
    up = lambda t: c.post("/api/profile/documents", headers=h(tok), json={"doc_type": t, "file_name": f"{t}.pdf", "data": PDF})  # noqa: E731
    r = up("other")
    assert r.status_code == 400 and "up to 5 documents" in r.json()["detail"]
    assert up("degree").status_code == 400
    # the photograph and CV have their own place, and a CNIC or domicile upload replaces the one kept
    assert c.post("/api/profile/documents", headers=h(tok), json={"doc_type": "photo", "file_name": "me.jpg", "data": JPEG}).status_code == 201
    assert up("cv").status_code == 201
    assert up("cnic").status_code == 201
    docs = c.get("/api/profile", headers=h(tok)).json()["documents"]
    assert len([d for d in docs if d["doc_type"] not in ("photo", "cv")]) == 5
    # after removing one, another can be added
    degree = next(d for d in docs if d["doc_type"] == "degree")
    assert c.delete(f"/api/profile/documents/{degree['id']}", headers=h(tok)).status_code == 200
    assert up("other").status_code == 201


def test_application_document_limits():
    hr = admin()
    post_id = open_post(hr)
    tok = candidate("app.limit@x.com", signed_up=SIGNED_UP_22)
    complete_profile(c, tok, full_form(email="app.limit@x.com"), docs=("cnic", "degree", "experience"), cv="cv.pdf")
    res = apply(c, tok, post_id)
    assert res.status_code == 201, res.text
    app_id = res.json()["id"]
    url = f"/api/portal/applications/mine/{app_id}/documents"
    up = lambda t, data=PDF: c.post(url, headers=h(tok), json={"doc_type": t, "file_name": f"{t}.pdf", "data": data})  # noqa: E731

    assert up("transcript", pdf_of(LIMIT + 1)).status_code == 413
    assert up("transcript").status_code == 201
    assert up("domicile").status_code == 201  # 5 documents copied from the profile or uploaded
    r = up("other")
    assert r.status_code == 400 and "up to 5 documents" in r.json()["detail"]

    # HR rejects one: its corrected copy replaces it, even at the limit
    docs = c.get(url, headers=h(tok)).json()
    degree = next(d for d in docs if d["doc_type"] == "degree")
    assert c.put(f"/api/portal/documents/{degree['id']}/review", headers=h(hr), json={"status": "rejected", "note": "Blurry scan"}).status_code == 200
    assert up("degree").status_code == 201
    docs = c.get(url, headers=h(tok)).json()
    counted = [d for d in docs if d["doc_type"] not in ("ndma_form", "cv", "photo")]
    assert len(counted) == 5 and degree["id"] not in {d["id"] for d in docs}
    assert all(d["status"] == "pending" for d in counted if d["doc_type"] == "degree")
    assert up("other").status_code == 400


def test_previous_candidates_keep_their_limits():
    before = "2026-10-01 09:00:00"
    assert before < upload_limits.NEW_LIMITS_FROM
    tok = candidate("previous.profile@x.com", signed_up=before)
    assert c.get("/api/profile/upload-limits", headers=h(tok)).json() == {"max_bytes": 5 * MB, "max_docs": None, "doc_max_bytes": 5 * MB, "max_total_bytes": None}
    up = lambda t, data=PDF: c.post("/api/profile/documents", headers=h(tok), json={"doc_type": t, "file_name": f"{t}.pdf", "data": data})  # noqa: E731
    assert up("degree", pdf_of(3 * MB)).status_code == 201  # over 2.2 MB, within their 5 MB
    assert up("degree", pdf_of(5 * MB + 1)).status_code == 413
    assert sum(up("other").status_code == 201 for _ in range(25)) == 19  # 20 files per profile, as before
    r = up("other")
    assert r.status_code == 400 and "up to 20 documents" in r.json()["detail"]

    # applications: 16 files each, counting the NDMA form, photograph and CV, as before
    hr = admin()
    post_id = open_post(hr)
    tok = candidate("previous.app@x.com", signed_up=before)
    complete_profile(c, tok, full_form(email="previous.app@x.com"), docs=("cnic", "degree", "experience"), cv="cv.pdf")
    res = apply(c, tok, post_id)
    assert res.status_code == 201, res.text
    url = f"/api/portal/applications/mine/{res.json()['id']}/documents"
    assert len(c.get(url, headers=h(tok)).json()) == 6  # NDMA form, photograph, 3 documents, CV
    up = lambda t, data=PDF: c.post(url, headers=h(tok), json={"doc_type": t, "file_name": f"{t}.pdf", "data": data})  # noqa: E731
    assert up("transcript", pdf_of(3 * MB)).status_code == 201
    assert sum(up("other").status_code == 201 for _ in range(12)) == 9
    assert up("other").status_code == 400


def test_new_candidates_300kb_per_document_and_3mb_combined():
    assert SIGNED_UP_22 < SIGNED_UP_NOW
    tok = candidate("kb.limits@x.com", signed_up=SIGNED_UP_NOW)
    assert c.get("/api/profile/upload-limits", headers=h(tok)).json() == {
        "max_bytes": LIMIT, "max_docs": 5, "doc_max_bytes": 300 * KB, "max_total_bytes": 3 * MB}
    up = lambda t, size: c.post("/api/profile/documents", headers=h(tok), json={"doc_type": t, "file_name": f"{t}.pdf", "data": pdf_of(size)})  # noqa: E731
    # each supporting document: 300 KB at most, with a message in KB
    r = up("degree", 300 * KB + 1)
    assert r.status_code == 413 and "300 KB" in r.json()["detail"]
    assert up("degree", 300 * KB).status_code == 201
    # the CV and photograph keep their own limits
    assert up("cv", 2 * MB).status_code == 201
    # five documents of 300 KB fit (1.5 MB); the combined check counts supporting documents only
    for t in ("cnic", "transcript", "experience", "domicile"):
        assert up(t, 300 * KB).status_code == 201
    assert up("other", KB).status_code == 400  # the 5-document limit still applies
    # replacing the CNIC with a copy of the same size is fine
    assert up("cnic", 300 * KB).status_code == 201

    # combined 3 MB: checked with the limits as configured (a lower total shows the message)
    small = upload_limits.Limits(max_bytes=LIMIT, max_profile_docs=5, max_app_docs=5, supporting_only=True, replaces_rejected=True,
                                 doc_max_bytes=300 * KB, max_total_bytes=1600 * KB)
    docs = [{"id": i, "doc_type": "degree", "size": 300 * KB} for i in range(5)]
    small.check_total(docs, 100 * KB)  # 1.5 MB + 100 KB = 1600 KB: fits
    try:
        small.check_total(docs, 101 * KB)
        raise AssertionError("should be refused")
    except Exception as e:
        assert "up to 1.5625 MB in total" in e.detail and "100 KB left" in e.detail
    small.check_total(docs, 300 * KB, replacing=[docs[0]])  # a replaced document no longer counts


def test_new_candidates_application_documents_300kb():
    hr = admin()
    post_id = open_post(hr)
    tok = candidate("kb.app@x.com", signed_up=SIGNED_UP_NOW)
    complete_profile(c, tok, full_form(email="kb.app@x.com"), docs=("cnic",), cv="cv.pdf")
    res = apply(c, tok, post_id)
    assert res.status_code == 201, res.text
    url = f"/api/portal/applications/mine/{res.json()['id']}/documents"
    up = lambda t, size: c.post(url, headers=h(tok), json={"doc_type": t, "file_name": f"{t}.pdf", "data": pdf_of(size)})  # noqa: E731
    r = up("degree", 300 * KB + 1)
    assert r.status_code == 413 and "300 KB" in r.json()["detail"]
    assert up("degree", 300 * KB).status_code == 201


def test_earlier_candidates_unaffected_by_300kb_limit():
    tok = candidate("kb.earlier@x.com", signed_up=SIGNED_UP_22)
    assert c.post("/api/profile/documents", headers=h(tok), json={"doc_type": "degree", "file_name": "d.pdf", "data": pdf_of(2 * MB)}).status_code == 201
    assert c.get("/api/profile/upload-limits", headers=h(tok)).json()["doc_max_bytes"] == LIMIT
