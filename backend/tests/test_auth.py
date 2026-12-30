"""Run from the backend folder:  python -m pytest tests/test_auth.py -q   (or: python tests/test_auth.py)"""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["AUTH_DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["JWT_SECRET"] = "test-secret"
os.environ.setdefault("STORAGE_ROOT", tempfile.mkdtemp())

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import get_db, init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import advertisement_routes, auth_routes, portal_routes, profile_routes, users_routes  # noqa: E402
from helpers import apply, complete_profile, full_form  # noqa: E402

app = FastAPI()
for r in (auth_routes, users_routes, portal_routes, advertisement_routes, profile_routes):
    app.include_router(r.router)
init_db()
seed_admin()
c = TestClient(app)

# sign-up emails a code; capture it instead of sending mail
CODES = {}
_real_deliver = auth_routes._deliver_code


def capture_codes():
    auth_routes._deliver_code = lambda email, code: CODES.__setitem__(email, code)


def signup(payload):
    capture_codes()
    assert c.post("/api/auth/register/send-code", json={"email": payload["email"]}).status_code == 200
    return c.post("/api/auth/register", json={**payload, "code": CODES[payload["email"].lower()]})

JOB = {"title": "Data Analyst", "minExperience": 2, "required": ["SQL"], "nice": [], "education": "bachelor", "description": "x"}
TODAY = advertisement_routes.today()


def make_post(tok, name="Data Analyst", required_documents=()):
    """An open advertisement with one active post; returns the post id."""
    ad = c.post("/api/advertisements", headers=h(tok), json={"title": f"Ad for {name}", "announcement_date": TODAY,
                                                              "closing_date": "2099-12-31", "status": "active"})
    assert ad.status_code == 201, ad.text
    crit = {k: v for k, v in JOB.items() if k != "title"}
    post = c.post(f"/api/advertisements/{ad.json()['id']}/posts", headers=h(tok),
                  json={"post_name": name, "criteria": crit, "required_documents": list(required_documents)})
    assert post.status_code == 201, post.text
    return post.json()["id"]
CV = "Jane Doe. Experienced analyst with SQL and Python skills for many years."


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def login(email, pw):
    return c.post("/api/auth/login", json={"email": email, "password": pw})


def test_full_flow():
    # unauthenticated requests are rejected
    assert c.get("/api/auth/me").status_code == 401
    assert c.get("/api/users").status_code == 401

    admin = login("admin@talentlens.local", "Admin@12345").json()["token"]
    assert login("admin@talentlens.local", "wrong").status_code == 401

    # admin creates an HR account; weak passwords rejected
    bad = c.post("/api/users", headers=h(admin), json={"full_name": "Hina HR", "email": "hr@x.com", "password": "short", "role": "hr"})
    assert bad.status_code == 400
    ok = c.post("/api/users", headers=h(admin), json={"full_name": "Hina HR", "email": "hr@x.com", "password": "Hr12345678", "role": "hr"})
    assert ok.status_code == 201
    hr = login("hr@x.com", "Hr12345678").json()["token"]

    # candidate self-registers (always candidate, even if role is sent)
    reg = signup({"full_name": "Jane Doe", "email": "jane@x.com", "password": "Jane12345", "role": "admin"})
    assert reg.status_code == 201 and reg.json()["user"]["role"] == "candidate"
    cand = reg.json()["token"]
    assert c.post("/api/auth/register/send-code", json={"email": "JANE@x.com"}).status_code == 409
    assert c.post("/api/auth/register", json={"full_name": "Jane Doe", "email": "JANE@x.com", "password": "Jane12345", "code": "000000"}).status_code == 409

    # role enforcement
    assert c.get("/api/users", headers=h(hr)).status_code == 403
    assert c.get("/api/users", headers=h(cand)).status_code == 403
    assert c.post("/api/advertisements", headers=h(cand), json={"title": "x", "announcement_date": TODAY, "closing_date": TODAY}).status_code == 403
    assert c.get("/api/portal/applications", headers=h(cand)).status_code == 403

    # HR creates an advertisement with a post; the candidate sees it and applies once
    j1 = make_post(hr)
    ads = c.get("/api/portal/advertisements", headers=h(cand)).json()
    assert any(p["id"] == j1 and p["post_name"] == "Data Analyst" and not p["applied"] for ad in ads for p in ad["posts"])
    complete_profile(c, cand, full_form(name="Jane Doe", email="jane@x.com", skills=["SQL, Python", ""]))
    assert apply(c, cand, j1).status_code == 201
    assert apply(c, cand, j1).status_code == 409
    assert apply(c, hr, j1).status_code == 403
    assert c.put("/api/profile", headers=h(hr), json={"form": full_form()}).status_code == 403  # profiles are for candidates

    # HR sees the CV, updates status; candidate sees only a friendly label
    light = c.get(f"/api/portal/applications?post_id={j1}", headers=h(hr)).json()
    assert light[0]["email"] == "jane@x.com" and light[0]["job_title"] == "Data Analyst" and "cv_text" not in light[0]
    apps = c.get(f"/api/portal/applications?post_id={j1}&with_text=true", headers=h(hr)).json()
    assert apps[0]["email"] == "jane@x.com" and "Jane Doe" in apps[0]["cv_text"] and "SQL, Python" in apps[0]["cv_text"]
    assert c.get(f"/api/portal/applications/{apps[0]['id']}", headers=h(hr)).json()["cv_text"] == apps[0]["cv_text"]
    assert c.get(f"/api/portal/applications/{apps[0]['id']}", headers=h(cand)).status_code == 403
    all_posts = c.get("/api/portal/posts-all", headers=h(hr)).json()
    assert next(p for p in all_posts if p["id"] == str(j1))["required"] == ["SQL"]
    assert c.get("/api/portal/posts-all", headers=h(cand)).status_code == 403
    assert c.put(f"/api/portal/applications/{apps[0]['id']}/status", headers=h(hr), json={"status": "interview"}).status_code == 200
    assert c.get("/api/portal/applications/mine", headers=h(cand)).json()[0]["status"] == "Interview stage"

    # last-admin protection and deactivation revocation
    admin_id = c.get("/api/auth/me", headers=h(admin)).json()["id"]
    assert c.patch(f"/api/users/{admin_id}", headers=h(admin), json={"role": "hr"}).status_code == 400
    uid = ok.json()["id"]
    assert c.patch(f"/api/users/{uid}", headers=h(admin), json={"is_active": False}).status_code == 200
    assert c.get("/api/auth/me", headers=h(hr)).status_code == 401  # token revoked immediately
    assert login("hr@x.com", "Hr12345678").status_code == 403


PHOTO = "data:image/jpeg;base64," + "/9j/4AAQSkZJRgABAQ" * 20
FORM = {**full_form(name="Kiran Shah", fatherName="Shah Jee", email="kiran@x.com",
                   qualifications=[{"degree": "BS", "specialization": "CS", "board": "NUST", "year": "2018"}]), "evil": "<script>"}


def test_application_form_and_photo():
    admin = login("admin@talentlens.local", "Admin@12345").json()["token"]
    post = make_post(admin, "Form Post")
    reg = signup({"full_name": "Kiran Shah", "email": "kiran@x.com", "password": "Kiran12345"}).json()
    cand = reg["token"]
    photo = lambda data: c.post("/api/profile/documents", headers=h(cand), json={"doc_type": "photo", "file_name": "me.jpg", "data": data})  # noqa: E731
    assert photo("data:text/html;base64,PHNjcmlwdD4=").status_code == 400  # only images are accepted as photos
    assert photo("data:image/jpeg;base64," + "/9j/" + "A" * 3_000_000).status_code in (413, 422)  # over the size limit
    complete_profile(c, cand, FORM, docs=(), photo=False)
    assert photo(PHOTO).status_code == 201
    ok = apply(c, cand, post)
    assert ok.status_code == 201, ok.text
    one = c.get(f"/api/portal/applications/{ok.json()['id']}", headers=h(admin)).json()
    saved = json.loads(one["form_data"])
    assert saved["fatherName"] == "Shah Jee" and saved["qualifications"][0]["board"] == "NUST"
    assert "evil" not in saved  # unknown keys are dropped
    assert one["photo"] == PHOTO
    listed = c.get("/api/portal/applications", headers=h(admin)).json()
    assert all("photo" not in r and "form_data" not in r for r in listed)  # heavy fields only on the single fetch


def test_refuses_pre_advertisement_database():
    """Databases from before advertisements/posts are not migrated (the new structure starts empty)."""
    import sqlite3

    import auth.db as d

    path = os.path.join(tempfile.mkdtemp(), "old.db")
    con = sqlite3.connect(path)
    con.executescript("CREATE TABLE applications (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, user_id INTEGER NOT NULL);")
    con.close()
    old = d.DB_PATH
    d.DB_PATH = path
    try:
        try:
            d.init_db()
            raise AssertionError("old schema should be refused")
        except RuntimeError as e:
            assert "empty database" in str(e)
    finally:
        d.DB_PATH = old
    d.init_db()  # the real test database is fine, and init is idempotent


def test_login_throttle():
    for _ in range(5):
        login("nobody@x.com", "bad")
    assert login("nobody@x.com", "bad").status_code == 429


if __name__ == "__main__":
    test_full_flow()
    test_application_form_and_photo()
    test_refuses_pre_advertisement_database()
    test_login_throttle()
    print("auth tests passed")


def test_signup_requires_emailed_code(monkeypatch):
    new = {"full_name": "Noor Fatima", "email": "noor@x.com", "password": "Noor12345"}
    capture_codes()
    # no code requested yet
    assert c.post("/api/auth/register", json={**new, "code": "123456"}).status_code == 400
    assert c.post("/api/auth/register/send-code", json={"email": "not-an-email"}).status_code == 422
    assert c.post("/api/auth/register/send-code", json={"email": "noor@x.com"}).status_code == 200
    # resend is throttled
    assert c.post("/api/auth/register/send-code", json={"email": "noor@x.com"}).status_code == 429
    good = CODES["noor@x.com"]
    wrong = "000000" if good != "000000" else "111111"
    for _ in range(5):
        assert c.post("/api/auth/register", json={**new, "code": wrong}).status_code == 400
    # locked after 5 wrong guesses, even with the right code
    assert c.post("/api/auth/register", json={**new, "code": good}).status_code == 429
    assert login("noor@x.com", "Noor12345").status_code == 401

    # expired code
    assert c.post("/api/auth/register/send-code", json={"email": "late@x.com"}).status_code == 200
    monkeypatch.setattr(auth_routes.time, "time", lambda: 9e12)
    late = {"full_name": "Late User", "email": "late@x.com", "password": "Late12345", "code": CODES["late@x.com"]}
    assert c.post("/api/auth/register", json=late).status_code == 400
    monkeypatch.undo()

    # without SMTP settings the server refuses to create unverified accounts
    auth_routes._deliver_code = _real_deliver
    monkeypatch.delenv("SMTP_HOST", raising=False)
    assert c.post("/api/auth/register/send-code", json={"email": "nosmtp@x.com"}).status_code == 503


def test_google_sign_in(monkeypatch):
    tok = {"credential": "x" * 40}
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    assert c.get("/api/auth/google/config").json() == {"client_id": None}
    assert c.post("/api/auth/google", json=tok).status_code == 503

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "cid.apps.googleusercontent.com")
    assert c.get("/api/auth/google/config").json() == {"client_id": "cid.apps.googleusercontent.com"}
    claims = {"sub": "g-1", "email": "Ayesha.G@gmail.com", "email_verified": True, "name": "Ayesha Khan", "iss": "accounts.google.com"}
    monkeypatch.setattr(auth_routes, "_verify_google_token", lambda cred: dict(claims))

    # first Google sign-in creates a candidate, no email code needed
    r = c.post("/api/auth/google", json=tok)
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == "ayesha.g@gmail.com" and r.json()["user"]["role"] == "candidate"
    assert c.get("/api/auth/me", headers=h(r.json()["token"])).json()["full_name"] == "Ayesha Khan"
    # second time signs in to the same account
    assert c.post("/api/auth/google", json=tok).json()["user"]["id"] == r.json()["user"]["id"]
    # same email but a different Google account is refused
    monkeypatch.setattr(auth_routes, "_verify_google_token", lambda cred: {**claims, "sub": "g-2"})
    assert c.post("/api/auth/google", json=tok).status_code == 401
    # an existing password account (admin) can sign in with Google and keeps its role
    monkeypatch.setattr(auth_routes, "_verify_google_token", lambda cred: {**claims, "sub": "g-3", "email": "admin@talentlens.local"})
    assert c.post("/api/auth/google", json=tok).json()["user"]["role"] == "admin"
    # unverified Google email, or a token that fails verification
    monkeypatch.setattr(auth_routes, "_verify_google_token", lambda cred: {**claims, "sub": "g-4", "email": "new@x.com", "email_verified": False})
    assert c.post("/api/auth/google", json=tok).status_code == 401

    def bad(cred):
        raise ValueError("bad signature")
    monkeypatch.setattr(auth_routes, "_verify_google_token", bad)
    assert c.post("/api/auth/google", json=tok).status_code == 401


def test_google_token_rejects_wrong_audience(monkeypatch):
    """Real verification path with a locally signed token instead of Google's keys."""
    from cryptography.hazmat.primitives.asymmetric import rsa
    import jwt as pyjwt
    import time as _t

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "mine.apps.googleusercontent.com")
    monkeypatch.setattr(auth_routes, "_google_keys", type("K", (), {"get_signing_key_from_jwt": lambda self, t: type("S", (), {"key": key.public_key()})()})())
    base = {"sub": "1", "email": "a@b.com", "email_verified": True, "iss": "https://accounts.google.com", "exp": int(_t.time()) + 300}
    good = pyjwt.encode({**base, "aud": "mine.apps.googleusercontent.com"}, key, algorithm="RS256")
    assert auth_routes._verify_google_token(good)["email"] == "a@b.com"
    for bad in ({**base, "aud": "someone-else"}, {**base, "aud": "mine.apps.googleusercontent.com", "iss": "evil.com"},
                {**base, "aud": "mine.apps.googleusercontent.com", "exp": int(_t.time()) - 10}):
        try:
            auth_routes._verify_google_token(pyjwt.encode(bad, key, algorithm="RS256"))
            raise AssertionError("token should be rejected")
        except pyjwt.InvalidTokenError:
            pass


def test_separate_candidate_and_staff_sign_in(monkeypatch):
    admin = login("admin@talentlens.local", "Admin@12345").json()["token"]
    assert c.post("/api/users", headers=h(admin), json={"full_name": "Sana HR", "email": "sana.hr@x.com", "password": "Hr12345678", "role": "hr"}).status_code in (200, 201)
    assert signup({"full_name": "Bilal Candidate", "email": "bilal.portal@x.com", "password": "Bilal12345"}).status_code in (200, 201)
    sign_in = lambda email, pw, portal=None: c.post("/api/auth/login", json={"email": email, "password": pw, **({"portal": portal} if portal else {})})  # noqa: E731

    # each page signs in its own accounts
    assert sign_in("bilal.portal@x.com", "Bilal12345", "candidate").json()["user"]["role"] == "candidate"
    assert sign_in("sana.hr@x.com", "Hr12345678", "staff").json()["user"]["role"] == "hr"
    assert sign_in("admin@talentlens.local", "Admin@12345", "staff").json()["user"]["role"] == "admin"
    # the wrong page is refused without a token, and says where to go
    r = sign_in("admin@talentlens.local", "Admin@12345", "candidate")
    assert r.status_code == 403 and "token" not in r.json() and "staff sign-in" in r.json()["detail"]
    r = sign_in("bilal.portal@x.com", "Bilal12345", "staff")
    assert r.status_code == 403 and "token" not in r.json() and "candidate sign-in" in r.json()["detail"]
    # a wrong password still says only "invalid", so the page never reveals which accounts are staff
    assert sign_in("sana.hr@x.com", "wrong-pass", "candidate").status_code == 401
    assert sign_in("bilal.portal@x.com", "Bilal12345", "admin").status_code == 422
    # without a portal (older pages / API clients) any account signs in as before
    assert sign_in("sana.hr@x.com", "Hr12345678").status_code == 200

    # Google: staff accounts are refused on the candidate page, and the staff page never creates candidates
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "cid.apps.googleusercontent.com")
    claims = {"sub": "gp-1", "email": "sana.hr@x.com", "email_verified": True, "name": "Sana", "iss": "accounts.google.com"}
    monkeypatch.setattr(auth_routes, "_verify_google_token", lambda cred: dict(claims))
    google = lambda portal: c.post("/api/auth/google", json={"credential": "x" * 40, "portal": portal})  # noqa: E731
    assert google("candidate").status_code == 403
    assert google("staff").json()["user"]["role"] == "hr"
    monkeypatch.setattr(auth_routes, "_verify_google_token", lambda cred: {**claims, "sub": "gp-2", "email": "brand.new@x.com"})
    assert google("staff").status_code == 403
    with get_db() as db:
        assert db.execute("SELECT 1 FROM users WHERE email = 'brand.new@x.com'").fetchone() is None
    assert google("candidate").json()["user"]["role"] == "candidate"


def test_forgotten_password_reset(monkeypatch):
    sent = {}
    monkeypatch.setattr(auth_routes, "_deliver_reset_code", lambda email, code: sent.__setitem__(email, code))
    send = lambda email: c.post("/api/auth/password-reset/send-code", json={"email": email})  # noqa: E731
    reset = lambda email, code, pw: c.post("/api/auth/password-reset", json={"email": email, "code": code, "new_password": pw})  # noqa: E731
    assert signup({"full_name": "Sana Riaz", "email": "sana@x.com", "password": "Sana12345"}).status_code == 201

    # unknown and staff addresses get the same refusal; nothing is emailed
    assert send("nobody.here@x.com").status_code == 404
    admin = login("admin@talentlens.local", "Admin@12345").json()["token"]
    staff = {"full_name": "Reset Staff", "email": "reset.staff@x.com", "password": "Staff12345", "role": "hr"}
    assert c.post("/api/users", headers=h(admin), json=staff).status_code == 201
    assert send("reset.staff@x.com").status_code == 404
    assert not sent

    assert send("SANA@x.com").status_code == 200
    assert send("sana@x.com").status_code == 429  # resend is throttled
    code = sent["sana@x.com"]
    wrong = "000000" if code != "000000" else "111111"
    assert reset("sana@x.com", code, "weak").status_code == 400  # weak password refused before the code is used
    assert reset("sana@x.com", wrong, "Sana98765").status_code == 400
    r = reset("sana@x.com", code, "Sana98765")
    assert r.status_code == 200 and r.json()["user"]["email"] == "sana@x.com" and r.json()["token"]
    assert reset("sana@x.com", code, "Sana55555").status_code == 400  # a code works once
    assert login("sana@x.com", "Sana12345").status_code == 401
    assert login("sana@x.com", "Sana98765").status_code == 200

    # a sign-up code can't be used as a reset code
    capture_codes()
    assert c.post("/api/auth/register/send-code", json={"email": "fresh.reset@x.com"}).status_code == 200
    monkeypatch.setattr(auth_routes, "_reset_account", lambda email: {"id": -1})
    assert reset("fresh.reset@x.com", CODES["fresh.reset@x.com"], "Fresh12345").status_code == 400


def test_send_code_says_who_the_email_is_from(monkeypatch):
    capture_codes()
    monkeypatch.setenv("SMTP_FROM", '"NDMA HR" <jobs@ndma.gov.pk>')
    r = c.post("/api/auth/register/send-code", json={"email": "sender.check@x.com"}).json()
    assert r["sender_name"] == "NDMA HR" and r["sender"] == "jobs@ndma.gov.pk" and r["resend_in"] > 0
