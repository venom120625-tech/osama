"""Run from the backend folder:  python -m pytest tests/test_engagement.py -q"""
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("AUTH_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("STORAGE_ROOT", tempfile.mkdtemp())
for k in ("SMTP_HOST", "SMTP_FROM", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM", "TWILIO_WHATSAPP_FROM"):
    os.environ.pop(k, None)

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import advertisement_routes, auth_routes, engagement_routes, portal_routes, profile_routes  # noqa: E402
from helpers import apply, complete_profile, full_form  # noqa: E402
from services import notifier  # noqa: E402

app = FastAPI()
for r in (auth_routes, portal_routes, engagement_routes, advertisement_routes, profile_routes):
    app.include_router(r.router)
init_db()
seed_admin()
c = TestClient(app)

# sign-up emails a code; capture it instead of sending mail
CODES = {}


def capture_codes():
    auth_routes._deliver_code = lambda email, code: CODES.__setitem__(email, code)


def signup(payload):
    capture_codes()
    assert c.post("/api/auth/register/send-code", json={"email": payload["email"]}).status_code == 200
    return c.post("/api/auth/register", json={**payload, "code": CODES[payload["email"].lower()]})

JOB = {"title": "GIS Analyst", "minExperience": 1, "required": ["GIS"], "nice": [], "education": "bachelor", "description": "x"}
CV = "Applicant CV text with GIS, remote sensing and ArcGIS experience over several years."
PDF = "data:application/pdf;base64," + "JVBERi0xLjQK" * 10


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def iso(days=0, hours=0):
    return (datetime.now(timezone.utc) + timedelta(days=days, hours=hours)).replace(microsecond=0).isoformat()


def make_post(tok, name):
    """An open advertisement with one active post (no required documents); returns the post id."""
    ad = c.post("/api/advertisements", headers=h(tok), json={"title": f"Ad: {name}", "announcement_date": advertisement_routes.today(),
                                                              "closing_date": "2099-12-31", "status": "active"}).json()
    crit = {k: v for k, v in JOB.items() if k != "title"}
    return c.post(f"/api/advertisements/{ad['id']}/posts", headers=h(tok), json={"post_name": name, "criteria": crit, "required_documents": []}).json()["id"]


POSTS = {}


def register(email, name, phone="0300 1234567"):
    tok = signup({"full_name": name, "email": email, "password": "Passw0rd123"}).json()["token"]
    complete_profile(c, tok, full_form(name=name, email=email, contact=phone), docs=())
    res = apply(c, tok, POSTS["gis"])
    assert res.status_code == 201, res.text
    return tok, res.json()["id"]


def test_phone_and_render():
    assert notifier.normalize_phone("0300 1234567") == "+923001234567"
    assert notifier.normalize_phone("+92 300 1234567") == "+923001234567"
    assert notifier.normalize_phone("0092-300-1234567") == "+923001234567"
    assert notifier.normalize_phone("12345") is None
    assert notifier.render("Hi {name}, {unknown} for {job}", {"name": "Ali", "job": "GIS"}) == "Hi Ali, {unknown} for GIS"
    assert notifier.format_time("2026-10-05T04:30:00Z") == "Mon 5 Oct 2026, 09:30 PKT"


def test_full_engagement_flow(monkeypatch):
    admin = c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]
    POSTS["gis"] = make_post(admin, "GIS Analyst")
    gis = str(POSTS["gis"])
    ali, ali_app = register("ali.eng@x.com", "Ali Raza")
    sara, sara_app = register("sara.eng@x.com", "Sara Khan")

    # --- stage notifications: recorded in-app even without SMTP/Twilio; email/SMS sent when configured
    sent_mail, sent_sms, sent_wa = [], [], []
    monkeypatch.setattr(notifier, "send_email", lambda to, s, b, **kw: sent_mail.append((to, s, b, kw)))
    monkeypatch.setattr(notifier, "send_sms", lambda to, b: sent_sms.append((to, b)))
    def fake_twilio(to, frm, b="", content_sid="", variables=None):
        sent_wa.append((to, frm, b, content_sid, variables))
        return f"SM{len(sent_wa):032d}"
    monkeypatch.setattr(notifier, "_twilio_send", fake_twilio)
    # never reach the real Twilio API from tests; messages stay "sent" unless a test says otherwise
    monkeypatch.setattr(notifier, "twilio_message_status", lambda s: {"status": "sent", "error_code": None, "error_message": None})
    res = c.put(f"/api/portal/applications/{ali_app}/status", headers=h(admin), json={"status": "shortlisted"}).json()
    assert res["notified"]["email_status"] == "off" and not sent_mail

    for k, v in {"SMTP_HOST": "smtp.test", "SMTP_FROM": "hr@ndma.test", "TWILIO_ACCOUNT_SID": "AC1", "TWILIO_AUTH_TOKEN": "t", "TWILIO_FROM": "+1555", "TWILIO_WHATSAPP_FROM": "+14155238886"}.items():
        monkeypatch.setenv(k, v)
    res = c.put(f"/api/portal/applications/{ali_app}/status", headers=h(admin), json={"status": "interview"}).json()
    assert res["notified"] == {"id": res["notified"]["id"], "email_status": "sent", "sms_status": "sent", "whatsapp_status": "sent"}
    # WhatsApp gets the full message with a bold subject, sent from the whatsapp: sender
    assert sent_wa[-1][0] == "whatsapp:+923001234567" and sent_wa[-1][1] == "whatsapp:+14155238886"
    assert sent_wa[-1][2].startswith("*Interview invitation – GIS Analyst*\n\nDear Ali Raza")
    assert sent_mail[-1][0] == "ali.eng@x.com" and "Interview invitation – GIS Analyst" == sent_mail[-1][1] and "Ali Raza" in sent_mail[-1][2]
    assert sent_sms[-1][0] == "+923001234567"
    # same status again -> no duplicate message; disabled template (hold) -> nothing sent
    assert c.put(f"/api/portal/applications/{ali_app}/status", headers=h(admin), json={"status": "interview"}).json()["notified"] is None
    assert c.put(f"/api/portal/applications/{sara_app}/status", headers=h(admin), json={"status": "hold"}).json()["notified"] is None

    # delivery failure is recorded, never breaks the status change
    def boom(*a, **k):
        raise OSError("SMTP down")
    monkeypatch.setattr(notifier, "send_email", boom)
    res = c.put(f"/api/portal/applications/{sara_app}/status", headers=h(admin), json={"status": "shortlisted"})
    assert res.status_code == 200 and res.json()["notified"]["email_status"] == "failed"
    log = c.get(f"/api/portal/applications/{sara_app}/notifications", headers=h(admin)).json()
    assert "SMTP down" in log[0]["error"]
    monkeypatch.setattr(notifier, "send_email", lambda to, s, b, **kw: sent_mail.append((to, s, b, kw)))

    # candidate inbox: own messages only, mark read
    inbox = c.get("/api/portal/notifications/mine", headers=h(ali)).json()
    assert len(inbox) == 2 and all(m["application_id"] == ali_app for m in inbox) and inbox[0]["is_read"] == 0
    assert c.post("/api/portal/notifications/mine/read", headers=h(ali)).status_code == 200
    assert all(m["is_read"] == 1 for m in c.get("/api/portal/notifications/mine", headers=h(ali)).json())
    assert c.get("/api/portal/notifications/mine", headers=h(admin)).status_code == 403

    # --- templates: HR edits, then reset to default
    tpl = {"subject": "Offer for {job}!", "body": "Dear {name}, welcome.", "sms": "", "enabled": True}
    assert c.put("/api/portal/templates/offer", headers=h(admin), json=tpl).status_code == 200
    assert c.get("/api/portal/templates", headers=h(admin)).json()["offer"]["subject"] == "Offer for {job}!"
    assert c.put("/api/portal/templates/bogus", headers=h(admin), json=tpl).status_code == 400
    assert c.put("/api/portal/templates/offer", headers=h(ali), json=tpl).status_code == 403
    c.delete("/api/portal/templates/offer", headers=h(admin))
    assert c.get("/api/portal/templates", headers=h(admin)).json()["offer"]["subject"] == "Offer – {job}"

    # --- approved WhatsApp template (Twilio Content SID): sent with numbered variables instead of free text
    content_sid = "HX" + "a" * 32
    assert c.put("/api/portal/templates/offer", headers=h(admin), json={**tpl, "wa_content_sid": "not-a-sid"}).status_code == 422
    assert c.put("/api/portal/templates/offer", headers=h(admin), json={**tpl, "wa_content_sid": content_sid}).status_code == 200
    assert c.get("/api/portal/templates", headers=h(admin)).json()["offer"]["wa_content_sid"] == content_sid
    c.put(f"/api/portal/applications/{ali_app}/status", headers=h(admin), json={"status": "offer"})
    to, frm, body_text, sid, variables = sent_wa[-1]
    assert sid == content_sid and variables == {"1": "Ali Raza", "2": "GIS Analyst", "3": "NDMA", "4": "the candidate portal"}
    assert c.delete("/api/portal/templates/offer", headers=h(admin)).json()["wa_content_sid"] == ""

    # delivery status is pulled from Twilio when HR opens the log; failures get a readable reason
    offer_sid = f"SM{len(sent_wa):032d}"
    monkeypatch.setattr(notifier, "twilio_message_status", lambda s: (
        {"status": "undelivered", "error_code": 63016, "error_message": "x"} if s == offer_sid else {"status": "read", "error_code": None, "error_message": None}))
    log = c.get(f"/api/portal/applications/{ali_app}/notifications", headers=h(admin)).json()
    assert log[0]["whatsapp_status"] == "failed" and "24-hour window" in log[0]["error"]
    assert log[1]["whatsapp_status"] == "read"
    monkeypatch.setattr(notifier, "twilio_message_status", lambda s: {"status": "delivered", "error_code": None, "error_message": None})
    log = c.get(f"/api/portal/applications/{ali_app}/notifications", headers=h(admin)).json()
    assert log[0]["whatsapp_status"] == "failed" and log[1]["whatsapp_status"] == "read"  # final states are not re-queried
    monkeypatch.setattr(notifier, "twilio_message_status", lambda s: {"status": "sent", "error_code": None, "error_message": None})
    c.put(f"/api/portal/applications/{ali_app}/status", headers=h(admin), json={"status": "interview"})  # back for the slot tests

    # custom HR message
    assert c.post(f"/api/portal/applications/{ali_app}/notify", headers=h(admin), json={"subject": "Hello {name}", "body": "Bring your laptop."}).status_code == 201
    assert sent_mail[-1][1] == "Hello Ali Raza"

    # bulk HR message to multiple applicants at once
    bulk = c.post("/api/portal/applications/notify", headers=h(admin), json={
        "application_ids": [ali_app, sara_app],
        "subject": "Group update for {job}",
        "body": "Please check your portal inbox.",
        "sms": "Portal update"
    })
    assert bulk.status_code == 201, bulk.text
    assert bulk.json()["count"] == 2
    assert sent_mail[-1][1] == "Group update for GIS Analyst"

    # --- interview slots
    assert c.post("/api/portal/slots", headers=h(admin), json={"job_id": gis, "starts": [iso(-1)]}).status_code == 400  # past
    assert c.post("/api/portal/slots", headers=h(admin), json={"job_id": "nope", "starts": [iso(2)]}).status_code == 404
    s1, s2 = iso(2), iso(2, 1)
    res = c.post("/api/portal/slots", headers=h(admin), json={"job_id": gis, "starts": [s1, s2, s1], "duration_min": 30, "location": "NDMA HQ, Room 4"}).json()
    assert res == {"created": 2, "skipped": 0}
    assert c.post("/api/portal/slots", headers=h(admin), json={"job_id": gis, "starts": [s1]}).json() == {"created": 0, "skipped": 1}
    slots = c.get(f"/api/portal/slots?job_id={gis}", headers=h(admin)).json()
    first, second = slots[0]["id"], slots[1]["id"]

    # only applicants at the interview stage can book
    assert c.get(f"/api/portal/applications/mine/{sara_app}/slots", headers=h(sara)).json()["available"] == []
    assert c.post(f"/api/portal/applications/mine/{sara_app}/book", headers=h(sara), json={"slot_id": first}).status_code == 400
    assert c.get(f"/api/portal/applications/mine/{sara_app}/slots", headers=h(ali)).status_code == 404  # not her own

    mine = c.get(f"/api/portal/applications/mine/{ali_app}/slots", headers=h(ali)).json()
    assert mine["can_book"] and len(mine["available"]) == 2 and mine["booked"] is None
    assert c.post(f"/api/portal/applications/mine/{ali_app}/book", headers=h(ali), json={"slot_id": first}).status_code == 200
    assert "Interview confirmed" in sent_mail[-1][1] and "NDMA HQ, Room 4" in sent_mail[-1][2]
    (ics_name, ics_mime, ics), = sent_mail[-1][3]["attachments"]  # calendar invite attached
    assert ics_name == "interview.ics" and ics_mime == "text/calendar"
    assert b"METHOD:PUBLISH" in ics and f"UID:interview-{ali_app}@ndma.recruitment".encode() in ics
    assert b"LOCATION:NDMA HQ\\, Room 4" in ics and b"SUMMARY:Interview - GIS Analyst (NDMA)" in ics
    assert c.get("/api/portal/applications/mine", headers=h(ali)).json()[0]["interview_at"] == slots[0]["starts_at"]

    # a booked slot cannot be taken by someone else
    c.put(f"/api/portal/applications/{sara_app}/status", headers=h(admin), json={"status": "interview"})
    assert c.post(f"/api/portal/applications/mine/{sara_app}/book", headers=h(sara), json={"slot_id": first}).status_code == 409
    avail = c.get(f"/api/portal/applications/mine/{sara_app}/slots", headers=h(sara)).json()["available"]
    assert [s["id"] for s in avail] == [second]

    # reschedule releases the old slot
    assert c.post(f"/api/portal/applications/mine/{ali_app}/book", headers=h(ali), json={"slot_id": second}).status_code == 200
    assert "rescheduled" in sent_mail[-1][1]
    assert c.post(f"/api/portal/applications/mine/{sara_app}/book", headers=h(sara), json={"slot_id": first}).status_code == 200
    by_id = {s["id"]: s for s in c.get("/api/portal/slots", headers=h(admin)).json()}
    assert by_id[first]["booked_by"] == "Sara Khan" and by_id[second]["booked_by"] == "Ali Raza"

    # HR deletes a booked slot -> applicant is told and can book again
    assert c.delete(f"/api/portal/slots/{first}", headers=h(admin)).json()["notified"] is True
    assert "cancelled" in sent_mail[-1][1] and sent_mail[-1][0] == "sara.eng@x.com"
    cancel_ics = sent_mail[-1][3]["attachments"][0][2]
    assert b"METHOD:CANCEL" in cancel_ics and b"STATUS:CANCELLED" in cancel_ics and f"UID:interview-{sara_app}@".encode() in cancel_ics
    assert c.get(f"/api/portal/applications/mine/{sara_app}/slots", headers=h(sara)).json()["booked"] is None

    # candidate cancels own booking
    assert c.delete(f"/api/portal/applications/mine/{ali_app}/book", headers=h(ali)).status_code == 200
    assert c.delete(f"/api/portal/applications/mine/{ali_app}/book", headers=h(ali)).status_code == 404

    # --- documents
    up = lambda tok, app_id, **kw: c.post(f"/api/portal/applications/mine/{app_id}/documents", headers=h(tok), json={"doc_type": "cnic", "file_name": "cnic.pdf", "data": PDF, **kw})  # noqa: E731
    assert up(ali, ali_app, data="data:text/html;base64,PGh0bWw+").status_code == 400
    assert up(ali, ali_app, doc_type="passport").status_code == 400
    assert up(sara, ali_app).status_code == 404  # someone else's application
    d1 = up(ali, ali_app).json()["id"]
    d2 = up(ali, ali_app, doc_type="degree", file_name="bs.pdf").json()["id"]
    docs = c.get(f"/api/portal/applications/{ali_app}/documents", headers=h(admin)).json()
    assert docs[0]["doc_type"] == "ndma_form" and docs[0]["status"] == "verified"  # generated when they applied
    assert c.delete(f"/api/portal/applications/mine/{ali_app}/documents/{docs[0]['id']}", headers=h(ali)).status_code == 400
    docs = [d for d in docs if d["doc_type"] not in ("ndma_form", "cv", "photo")]
    assert [d["status"] for d in docs] == ["pending", "pending"] and "file_data" not in docs[0] and "file_path" not in docs[0]
    assert docs[0]["label"] == "CNIC copy"
    assert c.get(f"/api/portal/documents/{d1}", headers=h(admin)).json()["file_data"] == PDF
    assert c.get(f"/api/portal/documents/{d1}", headers=h(ali)).status_code == 403
    assert c.get(f"/api/portal/applications/mine/{ali_app}/documents/{d1}", headers=h(ali)).json()["file_name"] == "cnic.pdf"

    listed = {r["id"]: r for r in c.get("/api/portal/applications", headers=h(admin)).json()}
    assert listed[ali_app]["doc_count"] == 2 and listed[ali_app]["doc_pending"] == 2

    # verify one, reject the other with a reason (applicant is told)
    assert c.put(f"/api/portal/documents/{d1}/review", headers=h(admin), json={"status": "verified"}).status_code == 200
    assert c.put(f"/api/portal/documents/{d2}/review", headers=h(admin), json={"status": "rejected"}).status_code == 400  # reason required
    assert c.put(f"/api/portal/documents/{d2}/review", headers=h(admin), json={"status": "rejected", "note": "Blurry scan"}).status_code == 200
    assert "re-upload your Degree" in sent_mail[-1][1] and "Blurry scan" in sent_mail[-1][2]
    mine = {d["id"]: d for d in c.get(f"/api/portal/applications/mine/{ali_app}/documents", headers=h(ali)).json()}
    assert mine[d1]["status"] == "verified" and mine[d2]["review_note"] == "Blurry scan"
    assert c.delete(f"/api/portal/applications/mine/{ali_app}/documents/{d1}", headers=h(ali)).status_code == 400  # verified is locked
    assert c.delete(f"/api/portal/applications/mine/{ali_app}/documents/{d2}", headers=h(ali)).status_code == 200

    # withdrawing removes documents and messages, and frees any slot
    assert c.delete(f"/api/portal/applications/mine/{ali_app}", headers=h(ali)).status_code == 200
    assert c.get(f"/api/portal/applications/{ali_app}/documents", headers=h(admin)).status_code == 404
    assert c.get("/api/portal/notifications/mine", headers=h(ali)).json() == []


def test_applicant_cv_file():
    admin = c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]
    cvjob = make_post(admin, "CV Post")
    tok = signup({"full_name": "Hina Noor", "email": "hina.cv@x.com", "password": "Passw0rd123"}).json()["token"]
    bad = c.post("/api/profile/documents", headers=h(tok), json={"doc_type": "cv", "file_name": "cv.html", "data": "data:text/html;base64,PGh0bWw+"})
    assert bad.status_code == 400  # only PDF / DOCX
    complete_profile(c, tok, full_form(name="Hina Noor", email="hina.cv@x.com"), docs=(), cv="Hina CV.pdf")
    app_id = apply(c, tok, cvjob).json()["id"]

    one = c.get(f"/api/portal/applications/{app_id}", headers=h(admin)).json()
    assert one["has_cv_file"] == 1 and one["cv_file_name"] == "Hina CV.pdf" and "cv_file" not in one  # heavy file only on demand
    f = c.get(f"/api/portal/applications/{app_id}/cv-file", headers=h(admin)).json()
    assert f == {"file_name": "Hina CV.pdf", "cv_file": PDF}
    assert c.get(f"/api/portal/applications/{app_id}/cv-file", headers=h(tok)).status_code == 403
    assert all("cv_file" not in r for r in c.get("/api/portal/applications", headers=h(admin)).json())

    # applying with the form only: no file to show
    tok2 = signup({"full_name": "Omar Ali", "email": "omar.cv@x.com", "password": "Passw0rd123"}).json()["token"]
    complete_profile(c, tok2, full_form(name="Omar Ali", email="omar.cv@x.com"), docs=())
    app2 = apply(c, tok2, cvjob).json()["id"]
    assert c.get(f"/api/portal/applications/{app2}/cv-file", headers=h(admin)).status_code == 404


def test_openwa_whatsapp(monkeypatch):
    monkeypatch.setenv("OPENWA_URL", "http://127.0.0.1:8080/")
    monkeypatch.setenv("OPENWA_API_KEY", "secret-key")
    monkeypatch.delenv("WHATSAPP_PROVIDER", raising=False)
    assert notifier.whatsapp_provider() == "openwa" and notifier.whatsapp_configured()

    calls = []
    reply = {"success": True, "data": "true_923001234567@c.us_3EB0ABC"}

    def fake_http(url, payload=None, headers=None, timeout=15):
        calls.append((url, payload, headers))
        if url.endswith("/health"):
            return {"status": "ok", "connected": True, "session": {"status": "ready", "ready": True, "state": "READY"}}
        return reply

    monkeypatch.setattr(notifier, "_http_json", fake_http)
    notifier.send_whatsapp("+923001234567", "*Hi*\n\nHello")
    url, payload, headers = calls[-1]
    assert url == "http://127.0.0.1:8080/api/messages/sendText"
    assert payload == {"to": "923001234567@c.us", "content": "*Hi*\n\nHello", "options": {}}
    assert headers == {"X-API-Key": "secret-key"}
    assert notifier.openwa_status() == {"connected": True, "detail": "ready"}

    # WhatsApp refusing the message ("Not a contact" / false) is reported as a failure
    for bad in ({"success": True, "data": "Not a contact"}, {"success": True, "data": False}, {"success": False, "error": "x"}):
        reply = bad
        try:
            notifier.send_whatsapp("+923001234567", "x")
            raise AssertionError(f"should fail for {bad}")
        except RuntimeError:
            pass

    def down(*a, **k):
        raise OSError("refused")
    monkeypatch.setattr(notifier, "_http_json", down)
    st = notifier.openwa_status()
    assert st["connected"] is False and "not reachable" in st["detail"]

    # the provider can be forced back to Twilio even when OPENWA_URL is set
    monkeypatch.setenv("WHATSAPP_PROVIDER", "twilio")
    assert notifier.whatsapp_provider() == "twilio"


def test_email_message_format(monkeypatch):
    """The real send_email builds text + branded HTML + attachments and talks SMTP correctly (server is faked)."""
    import smtplib
    from email import message_from_bytes

    sent = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout=None, **kw):
            sent["server"] = (host, port)

        def starttls(self, context=None):
            sent["tls"] = True

        def login(self, user, password):
            sent["login"] = (user, password)

        def send_message(self, msg):
            sent["raw"] = msg.as_bytes()

        def quit(self):
            pass

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    for k, v in {"SMTP_HOST": "smtp.gmail.com", "SMTP_PORT": "587", "SMTP_USER": "hr@ndma.test", "SMTP_PASSWORD": "app-pass",
                 "SMTP_FROM": "NDMA HR <hr@ndma.test>", "SMTP_REPLY_TO": "careers@ndma.test", "PORTAL_URL": "https://portal.test"}.items():
        monkeypatch.setenv(k, v)
    body = "Dear Ali,\n\nPlease book at https://portal.test <now> & bring documents.\n\nRegards"
    notifier.send_email("ali@x.com", "Interview – GIS", body, attachments=[("interview.ics", "text/calendar", b"BEGIN:VCALENDAR")])

    assert sent["server"] == ("smtp.gmail.com", 587) and sent["tls"] and sent["login"] == ("hr@ndma.test", "app-pass")
    msg = message_from_bytes(sent["raw"])
    assert msg["Reply-To"] == "careers@ndma.test" and msg["Message-ID"].endswith("@ndma.test>") and msg["Date"]
    parts = {p.get_content_type(): p for p in msg.walk()}
    assert "Please book at https://portal.test <now>" in parts["text/plain"].get_payload(decode=True).decode()
    html_part = parts["text/html"].get_payload(decode=True).decode()
    assert "&lt;now&gt; &amp; bring" in html_part  # applicant/HR text is escaped
    assert 'href="https://portal.test"' in html_part and "Open the candidate portal" in html_part and "NDMA &middot; HR Department" in html_part
    assert parts["text/calendar"].get_filename() == "interview.ics"


def test_email_error_hints(monkeypatch):
    import smtplib
    import socket

    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    assert "App Password" in notifier.email_error(smtplib.SMTPAuthenticationError(535, b"bad"))
    assert "SMTP_FROM" in notifier.email_error(smtplib.SMTPSenderRefused(553, b"no", "x@y"))
    assert "not found" in notifier.email_error(socket.gaierror(11001, "getaddrinfo failed"))
    assert "could not connect" in notifier.email_error(TimeoutError())
    assert notifier.email_error(RuntimeError("other")) == "other"


def test_application_referrer():
    admin = c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]
    refjob = make_post(admin, "Referral Job")
    tok = signup({"full_name": "Bilal Ref", "email": "bilal.ref@x.com", "password": "Passw0rd123"}).json()["token"]
    complete_profile(c, tok, full_form(name="Bilal Ref", email="bilal.ref@x.com"), docs=())
    app_id = apply(c, tok, refjob, referred_by="  Dr. Asad, Director Admin  ").json()["id"]

    assert c.get(f"/api/portal/applications/{app_id}", headers=h(admin)).json()["referred_by"] == "Dr. Asad, Director Admin"
    assert next(r for r in c.get("/api/portal/applications", headers=h(admin)).json() if r["id"] == app_id)["referred_by"] == "Dr. Asad, Director Admin"

    # HR corrects it; candidates cannot change it
    assert c.put(f"/api/portal/applications/{app_id}/referrer", headers=h(admin), json={"referred_by": "Brig. Khan"}).status_code == 200
    assert c.get(f"/api/portal/applications/{app_id}", headers=h(admin)).json()["referred_by"] == "Brig. Khan"
    assert c.put(f"/api/portal/applications/{app_id}/referrer", headers=h(tok), json={"referred_by": "me"}).status_code == 403
    assert c.put("/api/portal/applications/999999/referrer", headers=h(admin), json={"referred_by": "x"}).status_code == 404
    c.put(f"/api/portal/applications/{app_id}/referrer", headers=h(admin), json={"referred_by": ""})
    assert c.get(f"/api/portal/applications/{app_id}", headers=h(admin)).json()["referred_by"] is None
