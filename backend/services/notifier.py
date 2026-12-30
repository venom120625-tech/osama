"""Candidate notifications: every message is stored in-app, and also emailed (SMTP), texted and sent on WhatsApp
(Twilio) when configured.

Email works with any SMTP provider (Gmail app password, SendGrid, Outlook, ...). SMS and WhatsApp use Twilio's REST API.
Delivery failures never break the calling request; they are recorded on the notification row instead.
"""
import base64
import html
import json
import logging
import os
import re
import smtplib
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr
from typing import Optional

from auth.db import get_db

log = logging.getLogger("notifier")

PLACEHOLDERS = ("name", "job", "org", "portal_url", "interview_time", "location")
# Variables of an approved WhatsApp template (Twilio Content API): {{1}} = name, {{2}} = job, {{3}} = org, {{4}} = portal link
WA_TEMPLATE_VARS = ("name", "job", "org", "portal_url")

DEFAULT_TEMPLATES = {
    "shortlisted": {
        "subject": "You have been shortlisted – {job}",
        "body": "Dear {name},\n\nThank you for applying for the {job} position at {org}. We are pleased to let you know that you have been shortlisted for the next stage of the selection process.\n\nWe will contact you shortly with further details. You can follow your application at {portal_url}.\n\nRegards,\nHR Department, {org}",
        "sms": "{org}: Dear {name}, you have been shortlisted for {job}. Details will follow by email.",
        "enabled": True,
    },
    "interview": {
        "subject": "Interview invitation – {job}",
        "body": "Dear {name},\n\nWe would like to invite you to an interview for the {job} position at {org}.\n\nPlease sign in at {portal_url}, open \"My Applications\" and book an interview slot that suits you. Please also upload copies of your CNIC, degree(s) and experience letters there before the interview.\n\nRegards,\nHR Department, {org}",
        "sms": "{org}: Dear {name}, you are invited to interview for {job}. Please book a slot in the candidate portal.",
        "enabled": True,
    },
    "offer": {
        "subject": "Offer – {job}",
        "body": "Dear {name},\n\nCongratulations! Following the selection process, {org} is pleased to offer you the {job} position. The HR department will contact you with the formal offer letter and next steps.\n\nRegards,\nHR Department, {org}",
        "sms": "{org}: Congratulations {name}! You have been selected for {job}. Please check your email.",
        "enabled": True,
    },
    "hired": {
        "subject": "Welcome to {org}",
        "body": "Dear {name},\n\nWelcome to {org}! Your appointment as {job} has been confirmed. We look forward to working with you.\n\nRegards,\nHR Department, {org}",
        "sms": "",
        "enabled": True,
    },
    "hold": {
        "subject": "Your application is under review – {job}",
        "body": "Dear {name},\n\nYour application for {job} is still under review. We will update you as soon as a decision has been made.\n\nRegards,\nHR Department, {org}",
        "sms": "",
        "enabled": False,
    },
    "rejected": {
        "subject": "Update on your application – {job}",
        "body": "Dear {name},\n\nThank you for your interest in the {job} position at {org} and for the time you invested in your application. After careful consideration, we regret to inform you that we will not be taking your application further on this occasion.\n\nWe encourage you to apply for future openings that match your profile.\n\nRegards,\nHR Department, {org}",
        "sms": "",
        "enabled": True,
    },
}
STAGES_WITH_TEMPLATES = tuple(DEFAULT_TEMPLATES)


# ---------------------------------------------------------------- configuration
def org_name() -> str:
    return os.environ.get("ORG_NAME", "NDMA")


def portal_url() -> str:
    return os.environ.get("PORTAL_URL", "").strip() or "the candidate portal"


def sender() -> tuple[str, str]:
    """(display name, address) of SMTP_FROM, e.g. ("NDMA HR", "jobs@ndma.gov.pk"); shown to applicants so they can find the email."""
    return parseaddr(os.environ.get("SMTP_FROM", ""))


def email_configured() -> bool:
    return bool(os.environ.get("SMTP_HOST") and os.environ.get("SMTP_FROM"))


def sms_configured() -> bool:
    return all(os.environ.get(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"))


def whatsapp_provider() -> str:
    """'openwa' (self-hosted open-wa Easy API, https://openwa.dev) or 'twilio' (official WhatsApp Business API)."""
    explicit = os.environ.get("WHATSAPP_PROVIDER", "").strip().lower()
    if explicit in ("openwa", "twilio"):
        return explicit
    return "openwa" if os.environ.get("OPENWA_URL") else "twilio"


def whatsapp_configured() -> bool:
    if whatsapp_provider() == "openwa":
        return bool(os.environ.get("OPENWA_URL"))
    return all(os.environ.get(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"))


def _openwa_url(path: str) -> str:
    return os.environ["OPENWA_URL"].rstrip("/") + path


def _http_json(url: str, payload: Optional[dict] = None, headers: Optional[dict] = None, timeout: float = 15) -> dict:
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method="POST" if payload is not None else "GET")
    req.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read() or b"{}")


def openwa_status() -> dict:
    """Whether the open-wa session is logged in and ready to send (GET /health)."""
    try:
        h = _http_json(_openwa_url("/health"), timeout=3)
    except Exception as e:
        return {"connected": False, "detail": f"open-wa is not reachable at {os.environ.get('OPENWA_URL')} ({e.__class__.__name__})"}
    session = h.get("session") or {}
    ready = bool(h.get("connected")) and bool(session.get("ready"))
    detail = "ready" if ready else f"session {session.get('state') or session.get('status') or 'not ready'} — scan the QR code shown in the open-wa terminal"
    return {"connected": ready, "detail": detail}


def _openwa_send(to_e164: str, body: str) -> None:
    key = os.environ.get("OPENWA_API_KEY", "")
    res = _http_json(
        _openwa_url("/api/messages/sendText"),
        {"to": to_e164.lstrip("+") + "@c.us", "content": body[:4000], "options": {}},
        {"X-API-Key": key} if key else {},
    )
    data = res.get("data")
    # success returns a message id; false or a status text (e.g. "Not a contact") means it was not sent
    if not res.get("success") or data in (None, False) or (isinstance(data, str) and "_" not in data and "@" not in data):
        raise RuntimeError(f"open-wa did not send the message: {data if data not in (None, '') else res}")


def format_time(iso: str) -> str:
    """ISO UTC timestamp -> 'Mon 5 Oct 2026, 09:30 PKT' in the organisation's timezone (APP_UTC_OFFSET hours)."""
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        offset = float(os.environ.get("APP_UTC_OFFSET", "5"))
        local = dt.astimezone(timezone(timedelta(hours=offset)))
        return f"{local.strftime('%a')} {local.day} {local.strftime('%b %Y, %H:%M')} {os.environ.get('APP_TZ_LABEL', 'PKT')}"
    except ValueError:
        return iso


# ---------------------------------------------------------------- templates
_PH = re.compile(r"\{(\w+)\}")


def render(text: str, ctx: dict) -> str:
    """Fill {placeholders}; unknown ones are left as typed so HR can see the mistake."""
    return _PH.sub(lambda m: str(ctx[m.group(1)]) if m.group(1) in ctx else m.group(0), text)


def get_templates(db) -> dict:
    out = {k: {**v, "wa_content_sid": ""} for k, v in DEFAULT_TEMPLATES.items()}
    for r in db.execute("SELECT * FROM message_templates"):
        if r["stage"] in out:
            out[r["stage"]] = {"subject": r["subject"], "body": r["body"], "sms": r["sms"], "enabled": bool(r["enabled"]),
                               "wa_content_sid": r["wa_content_sid"] or ""}
    return out


# ---------------------------------------------------------------- delivery
def normalize_phone(raw: str) -> Optional[str]:
    """Pakistani-friendly E.164 normalisation: 0300 1234567 / 92300... / +92 300... -> +923001234567."""
    digits = re.sub(r"\D", "", raw or "")
    if raw and raw.strip().startswith("+") and 10 <= len(digits) <= 15:
        return "+" + digits
    if digits.startswith("00") and 12 <= len(digits) <= 17:
        return "+" + digits[2:]
    if digits.startswith("03") and len(digits) == 11:
        return "+92" + digits[1:]
    if digits.startswith("923") and len(digits) == 12:
        return "+" + digits
    return None


def email_html(subject: str, body: str, footer: Optional[str] = None, portal_button: bool = True) -> str:
    """Branded, email-client-safe HTML version of a plain-text message (table layout, inline styles, no images)."""
    org = html.escape(org_name())
    url = os.environ.get("PORTAL_URL", "").strip() if portal_button else ""
    footer = html.escape(footer) if footer else (
        f"You are receiving this email because you applied for a position at {org} through its online recruitment portal."
    )
    paragraphs = []
    for p in re.split(r"\n\s*\n", body.strip()):
        if not p.strip():
            continue
        text = html.escape(p.strip()).replace("\n", "<br>")
        if url:
            safe = html.escape(url)
            text = text.replace(safe, f'<a href="{safe}" style="color:#1d4ed8">{safe}</a>')
        paragraphs.append(f'<p style="margin:0 0 14px;line-height:1.6">{text}</p>')
    button = (
        f'<p style="margin:24px 0 8px"><a href="{html.escape(url)}" style="background:#1d4ed8;color:#ffffff;padding:11px 22px;'
        f'border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">Open the candidate portal</a></p>'
        if url else ""
    )
    return (
        '<!doctype html><html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">'
        '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;'
        'border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">'
        f'<tr><td style="background:#0f2a4a;color:#ffffff;padding:18px 28px;font-size:16px;font-weight:700">{org} &middot; HR Department</td></tr>'
        f'<tr><td style="padding:28px 28px 12px;font-size:15px"><h1 style="font-size:19px;line-height:1.3;margin:0 0 18px">{html.escape(subject)}</h1>'
        f'{"".join(paragraphs)}{button}</td></tr>'
        f'<tr><td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5">'
        f'{footer}</td></tr>'
        '</table></td></tr></table></body></html>'
    )


def interview_ics(app_id: int, starts_at: str, duration_min: int, job: str, location: str = "", cancel: bool = False) -> bytes:
    """Calendar invite for an interview. The UID is fixed per application, so a reschedule or cancellation updates
    the same calendar entry instead of adding a second one."""
    start = datetime.fromisoformat(starts_at.replace("Z", "+00:00")).astimezone(timezone.utc)
    end = start + timedelta(minutes=duration_min)
    stamp = lambda d: d.strftime("%Y%m%dT%H%M%SZ")  # noqa: E731
    esc = lambda s: s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")  # noqa: E731
    domain = re.sub(r"[^a-z0-9]", "", org_name().lower()) or "hr"
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:-//{esc(org_name())}//Recruitment//EN",
        f"METHOD:{'CANCEL' if cancel else 'PUBLISH'}", "BEGIN:VEVENT",
        f"UID:interview-{app_id}@{domain}.recruitment", f"SEQUENCE:{int(time.time() // 60)}",
        f"DTSTAMP:{stamp(datetime.now(timezone.utc))}", f"DTSTART:{stamp(start)}", f"DTEND:{stamp(end)}",
        f"SUMMARY:{esc(f'Interview - {job} ({org_name()})')}",
        f"DESCRIPTION:{esc(f'Interview for the {job} position. Please bring your original CNIC and educational documents.')}",
    ]
    if location:
        lines.append(f"LOCATION:{esc(location)}")
    lines += [f"STATUS:{'CANCELLED' if cancel else 'CONFIRMED'}", "END:VEVENT", "END:VCALENDAR"]
    return ("\r\n".join(lines) + "\r\n").encode()


def email_error(e: Exception) -> str:
    """Turn SMTP failures into an explanation HR can act on."""
    host, port = os.environ.get("SMTP_HOST", "?"), os.environ.get("SMTP_PORT", "587")
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return ("the mail server rejected the login (SMTP_USER / SMTP_PASSWORD). Gmail needs an App Password, "
                "not the normal password; Microsoft 365 needs SMTP AUTH enabled for the mailbox")
    if isinstance(e, smtplib.SMTPSenderRefused):
        return "the server refused the sender: SMTP_FROM must be the SMTP_USER address or an alias it may send as"
    if isinstance(e, smtplib.SMTPRecipientsRefused):
        return "the recipient address was rejected by the mail server"
    if isinstance(e, smtplib.SMTPNotSupportedError) or isinstance(e, ssl.SSLError):
        return "secure connection failed: use port 587 (STARTTLS) or 465 (SSL)"
    if isinstance(e, socket.gaierror):
        return f"the mail server '{host}' was not found (check SMTP_HOST)"
    if isinstance(e, (TimeoutError, socket.timeout, ConnectionRefusedError)):
        return f"could not connect to {host}:{port} (check SMTP_HOST / SMTP_PORT, or a firewall blocking outgoing mail)"
    return str(e)[:250]


def send_email(to: str, subject: str, body: str, html_body: Optional[str] = None, attachments: Optional[list] = None) -> None:
    """Send a multipart email (plain text + branded HTML) with optional (filename, mime type, bytes) attachments."""
    sender = os.environ["SMTP_FROM"]
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = to
    msg["Subject"] = subject.replace("\r", " ").replace("\n", " ")
    msg["Date"] = formatdate(localtime=False)
    sender_domain = re.search(r"@([\w.-]+)", sender)
    msg["Message-ID"] = make_msgid(domain=sender_domain.group(1) if sender_domain else None)
    if os.environ.get("SMTP_REPLY_TO"):
        msg["Reply-To"] = os.environ["SMTP_REPLY_TO"]
    msg.set_content(body)
    msg.add_alternative(html_body or email_html(subject, body), subtype="html")
    for filename, mime, data in attachments or []:
        maintype, subtype = mime.split("/", 1)
        msg.add_attachment(data, maintype=maintype, subtype=subtype, filename=filename)
    host, port = os.environ["SMTP_HOST"], int(os.environ.get("SMTP_PORT", "587"))
    user, password = os.environ.get("SMTP_USER"), os.environ.get("SMTP_PASSWORD")
    ctx = ssl.create_default_context()
    if port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=10, context=ctx)
    else:
        server = smtplib.SMTP(host, port, timeout=10)
        server.starttls(context=ctx)
    try:
        if user:
            server.login(user, password or "")
        server.send_message(msg)
    finally:
        server.quit()


def _twilio_request(path: str, data: Optional[dict] = None) -> dict:
    sid, token = os.environ["TWILIO_ACCOUNT_SID"], os.environ["TWILIO_AUTH_TOKEN"]
    req = urllib.request.Request(
        f"https://api.twilio.com/2010-04-01/Accounts/{sid}{path}",
        data=urllib.parse.urlencode(data).encode() if data is not None else None,
        method="POST" if data is not None else "GET",
    )
    req.add_header("Authorization", "Basic " + base64.b64encode(f"{sid}:{token}".encode()).decode())
    with urllib.request.urlopen(req, timeout=10) as res:
        return json.loads(res.read() or b"{}")


def _twilio_send(to: str, sender: str, body: str = "", content_sid: str = "", variables: Optional[dict] = None) -> str:
    """Send via Twilio's Messages API and return the message SID. `sender` may be a number or a Messaging Service (MG...)."""
    data = {"To": to}
    bare = sender.removeprefix("whatsapp:")
    if bare.startswith("MG"):
        data["MessagingServiceSid"] = bare
    else:
        data["From"] = sender
    if content_sid:  # approved WhatsApp template: required to start a conversation outside the 24-hour window
        data["ContentSid"] = content_sid
        data["ContentVariables"] = json.dumps(variables or {})
    else:
        data["Body"] = body[:1500]
    return _twilio_request("/Messages.json", data).get("sid", "")


def twilio_message_status(message_sid: str) -> dict:
    """Current delivery state of a sent message: queued / sent / delivered / read / failed / undelivered (+ error)."""
    m = _twilio_request(f"/Messages/{message_sid}.json")
    return {"status": m.get("status", ""), "error_code": m.get("error_code"), "error_message": m.get("error_message")}


TWILIO_ERRORS = {
    63016: "outside the 24-hour window - set an approved WhatsApp template (Content SID) for this message",
    63003: "the number is not on WhatsApp",
    63015: "the recipient has not joined the Twilio sandbox (they must send the join code first)",
    63024: "invalid recipient",
    63032: "WhatsApp blocked this message (user opted out or a limit was reached)",
}


def send_sms(to: str, body: str) -> str:
    return _twilio_send(to, os.environ["TWILIO_FROM"], body)


def send_whatsapp(to: str, body: str, content_sid: str = "", variables: Optional[dict] = None) -> str:
    """Send a WhatsApp message; returns the provider message id ('' for open-wa). Templates apply to Twilio only."""
    if whatsapp_provider() == "openwa":
        _openwa_send(to, body)
        return ""
    sender = os.environ["TWILIO_WHATSAPP_FROM"].strip()
    if not sender.startswith(("whatsapp:", "MG")):
        sender = f"whatsapp:{sender}"
    return _twilio_send(f"whatsapp:{to}", sender, body, content_sid, variables)


def _delivery_error(e: Exception) -> str:
    return e.read().decode("utf-8", "ignore")[:200] if isinstance(e, urllib.error.HTTPError) else str(e)


def _contact(db, app_id: int) -> Optional[dict]:
    row = db.execute(
        """SELECT a.id, a.user_id, a.form_data, u.email, u.full_name, p.post_name AS title
           FROM applications a JOIN users u ON u.id = a.user_id JOIN posts p ON p.id = a.post_id WHERE a.id = ?""",
        (app_id,),
    ).fetchone()
    if not row:
        return None
    form = {}
    try:
        form = json.loads(row["form_data"]) if row["form_data"] else {}
    except ValueError:
        pass
    return {
        "user_id": row["user_id"], "email": row["email"], "phone": form.get("contact") or "",
        "name": (form.get("name") or row["full_name"] or "Applicant").strip(), "job": row["title"],
    }


def base_context(contact: dict) -> dict:
    return {"name": contact["name"], "job": contact["job"], "org": org_name(), "portal_url": portal_url(), "interview_time": "", "location": ""}


def notify(app_id: int, kind: str, subject: str, body: str, sms: str = "", wa_template: Optional[tuple[str, dict]] = None,
           attachments: Optional[list] = None) -> Optional[dict]:
    """Record an in-app message for the applicant and deliver it by email/SMS where configured. Never raises."""
    try:
        with get_db() as db:
            contact = _contact(db, app_id)
        if not contact:
            return None
        email_status, sms_status, wa_status, wa_sid, errors = "off", "off", "off", None, []
        phone = normalize_phone(contact["phone"])
        if email_configured():
            try:
                send_email(contact["email"], subject, body, attachments=attachments)
                email_status = "sent"
            except Exception as e:  # SMTP auth, network, refused recipient...
                email_status = "failed"
                errors.append(f"email: {email_error(e)}"[:300])
                log.error("email to application %s failed: %s", app_id, e)
        if sms and sms_configured():
            if not phone:
                sms_status = "no_number"
            else:
                try:
                    send_sms(phone, sms)
                    sms_status = "sent"
                except Exception as e:
                    sms_status = "failed"
                    errors.append(f"sms: {_delivery_error(e)}"[:300])
                    log.error("sms to application %s failed: %s", app_id, _delivery_error(e))
        if whatsapp_configured():  # WhatsApp carries the full message, so it does not depend on the short SMS text
            if not phone:
                wa_status = "no_number"
            else:
                try:
                    content_sid, variables = wa_template or ("", None)
                    wa_sid = send_whatsapp(phone, f"*{subject}*\n\n{body}", content_sid, variables) or None
                    wa_status = "sent"
                except Exception as e:
                    wa_status = "failed"
                    errors.append(f"whatsapp: {_delivery_error(e)}"[:300])
                    log.error("whatsapp to application %s failed: %s", app_id, _delivery_error(e))
        with get_db() as db:
            new_id = db.execute(
                """INSERT INTO notifications (application_id, user_id, kind, subject, body, email_status, sms_status, whatsapp_status, wa_sid, error)
                   VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id""",
                (app_id, contact["user_id"], kind, subject, body, email_status, sms_status, wa_status, wa_sid, "; ".join(errors) or None),
            ).fetchone()["id"]
        return {"id": new_id, "email_status": email_status, "sms_status": sms_status, "whatsapp_status": wa_status}
    except Exception as e:  # a notification problem must never block the HR action that triggered it
        log.error("notify(%s, %s) failed: %s", app_id, kind, e)
        return None


def notify_stage(app_id: int, stage: str) -> Optional[dict]:
    """Send the stage template (if enabled) after an application's status changed."""
    with get_db() as db:
        tpl = get_templates(db).get(stage)
        contact = _contact(db, app_id)
    if not tpl or not tpl["enabled"] or not contact:
        return None
    ctx = base_context(contact)
    wa_template = None
    if tpl.get("wa_content_sid"):
        wa_template = (tpl["wa_content_sid"], {str(i + 1): str(ctx[k]) for i, k in enumerate(WA_TEMPLATE_VARS)})
    return notify(app_id, f"status:{stage}", render(tpl["subject"], ctx), render(tpl["body"], ctx), render(tpl["sms"], ctx), wa_template)


def refresh_whatsapp_status(db, rows: list) -> None:
    """Update recently sent Twilio WhatsApp messages with their real delivery state (delivered/read/failed)."""
    if whatsapp_provider() != "twilio" or not whatsapp_configured():
        return
    for r in [x for x in rows if x.get("wa_sid") and x.get("whatsapp_status") == "sent"][:5]:
        try:
            st = twilio_message_status(r["wa_sid"])
        except Exception as e:
            log.warning("twilio status for %s failed: %s", r["wa_sid"], e)
            continue
        new = {"delivered": "delivered", "read": "read", "failed": "failed", "undelivered": "failed"}.get(st["status"])
        if not new:
            continue
        err = r.get("error")
        if new == "failed":
            reason = TWILIO_ERRORS.get(st["error_code"]) or st["error_message"] or f"error {st['error_code']}"
            err = "; ".join(x for x in (r.get("error"), f"whatsapp: {reason} ({st['error_code']})") if x)
        db.execute("UPDATE notifications SET whatsapp_status = ?, error = ? WHERE id = ?", (new, err, r["id"]))
        r["whatsapp_status"], r["error"] = new, err


def notify_with_context(app_id: int, kind: str, subject: str, body: str, sms: str = "", attachments: Optional[list] = None,
                        **extra) -> Optional[dict]:
    """Render ad-hoc text (booking confirmations, document requests, HR messages) with the applicant's details."""
    with get_db() as db:
        contact = _contact(db, app_id)
    if not contact:
        return None
    ctx = {**base_context(contact), **extra}
    return notify(app_id, kind, render(subject, ctx), render(body, ctx), render(sms, ctx), attachments=attachments)


def job_title_for(app_id: int) -> str:
    with get_db() as db:
        c = _contact(db, app_id)
    return c["job"] if c else "the position"
