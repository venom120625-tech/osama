"""Candidate engagement: message templates and notifications, interview-slot booking, and document uploads."""
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from auth.db import get_db
from auth.security import STAFF_ROLES, check_application_access, check_post_access, require_roles, wing_condition
from routes.advertisement_routes import DOC_TYPES as POST_DOC_TYPES
from services import notifier, storage, upload_limits

router = APIRouter(prefix="/api/portal", tags=["engagement"])

HR = require_roles("hr", "admin")
STAFF = require_roles(*STAFF_ROLES)  # also Executive Directors, limited to the applications of their own wing
CANDIDATE = require_roles("candidate")

# documents a candidate can add after applying (the NDMA form, CV and photo are stored when they apply)
DOC_TYPES = {k: v for k, v in POST_DOC_TYPES.items() if k != "photo"}
DOC_LABELS = {**POST_DOC_TYPES, "ndma_form": "NDMA application form", "cv": "CV"}
DOC_STATUSES = ("pending", "verified", "rejected")
DOC_MIMES = (storage.MIME["pdf"], storage.MIME["jpg"], storage.MIME["png"], storage.MIME["webp"])
MAX_SLOTS_PER_REQUEST = 60


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _iso(value: str) -> str:
    """Validate and normalise a timestamp to UTC ISO (…Z) so string comparison orders correctly."""
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, f"Invalid date/time: {value}")
    if dt.tzinfo is None:
        raise HTTPException(400, "Date/time must include a timezone")
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _own_application(db, app_id: int, user_id: int):
    row = db.execute("SELECT id, post_id, status, storage_dir FROM applications WHERE id = ? AND user_id = ?", (app_id, user_id)).fetchone()
    if not row:
        raise HTTPException(404, "Application not found")
    return row


def _application(db, app_id: int):
    row = db.execute("SELECT id, post_id, status, user_id FROM applications WHERE id = ?", (app_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Application not found")
    return row


# ================================================================= templates & delivery settings (HR)
class TemplateIn(BaseModel):
    subject: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=10, max_length=5000)
    sms: str = Field(default="", max_length=480)
    enabled: bool = True
    wa_content_sid: str = Field(default="", pattern=r"^(HX[0-9a-fA-F]{32})?$")


@router.get("/notify-config")
def notify_config(user: dict = Depends(STAFF)):
    wa = {"whatsapp_provider": notifier.whatsapp_provider()}
    if notifier.whatsapp_configured() and wa["whatsapp_provider"] == "openwa":
        wa["whatsapp_status"] = notifier.openwa_status()
    return {
        **wa,
        "email": notifier.email_configured(), "sms": notifier.sms_configured(), "whatsapp": notifier.whatsapp_configured(),
        "org": notifier.org_name(), "portal_url": notifier.portal_url(), "placeholders": list(notifier.PLACEHOLDERS),
    }


class TestIn(BaseModel):
    phone: str = Field(default="", max_length=30)
    email: Optional[EmailStr] = None  # defaults to the signed-in user's address
    stage: str = "interview"  # which real candidate message to send
    name: str = Field(default="", max_length=100)


@router.post("/notify-test")
def notify_test(body: TestIn, user: dict = Depends(HR)):
    """Send a real candidate message (the chosen stage template, filled with sample details) so HR sees exactly
    what applicants receive, and report any delivery error."""
    if body.stage not in notifier.STAGES_WITH_TEMPLATES:
        raise HTTPException(400, "Unknown message")
    with get_db() as db:
        tpl = notifier.get_templates(db)[body.stage]
        job = db.execute("SELECT post_name FROM posts WHERE is_active = 1 ORDER BY id DESC LIMIT 1").fetchone()
    ctx = {"name": body.name.strip() or "Applicant", "job": job["post_name"] if job else "the advertised position",
           "org": notifier.org_name(), "portal_url": notifier.portal_url(), "interview_time": "", "location": ""}
    subject, text = notifier.render(tpl["subject"], ctx), notifier.render(tpl["body"], ctx)
    out: dict = {}
    if notifier.email_configured():
        try:
            to = body.email or user["email"]
            notifier.send_email(to, subject, text)
            out["email"] = {"ok": True, "to": to}
        except Exception as e:
            out["email"] = {"ok": False, "error": notifier.email_error(e)}
    if notifier.whatsapp_configured() and body.phone.strip():
        phone = notifier.normalize_phone(body.phone)
        if not phone:
            out["whatsapp"] = {"ok": False, "error": "Enter the number as 03001234567 or +923001234567"}
        else:
            try:
                notifier.send_whatsapp(phone, f"*{subject}*\n\n{text}")
                out["whatsapp"] = {"ok": True, "to": phone}
            except Exception as e:
                out["whatsapp"] = {"ok": False, "error": notifier._delivery_error(e)[:300]}
    return out


class PreviewIn(BaseModel):
    subject: str = Field(max_length=200)
    body: str = Field(max_length=5000)


@router.post("/email-preview")
def email_preview(body: PreviewIn, user: dict = Depends(HR)):
    """The exact branded HTML an applicant would receive for this subject and text."""
    return {"html": notifier.email_html(body.subject, body.body)}


@router.get("/templates")
def list_templates(user: dict = Depends(HR)):
    with get_db() as db:
        return notifier.get_templates(db)


@router.put("/templates/{stage}")
def save_template(stage: str, body: TemplateIn, user: dict = Depends(HR)):
    if stage not in notifier.STAGES_WITH_TEMPLATES:
        raise HTTPException(400, "Unknown stage")
    with get_db() as db:
        db.execute(
            """INSERT INTO message_templates (stage, subject, body, sms, wa_content_sid, enabled, updated_at) VALUES (?,?,?,?,?,?, datetime('now'))
               ON CONFLICT(stage) DO UPDATE SET subject=excluded.subject, body=excluded.body, sms=excluded.sms,
               wa_content_sid=excluded.wa_content_sid, enabled=excluded.enabled, updated_at=datetime('now')""",
            (stage, body.subject.strip(), body.body, body.sms.strip(), body.wa_content_sid, int(body.enabled)),
        )
    return {"ok": True}


@router.delete("/templates/{stage}")
def reset_template(stage: str, user: dict = Depends(HR)):
    with get_db() as db:
        db.execute("DELETE FROM message_templates WHERE stage = ?", (stage,))
    return {**notifier.DEFAULT_TEMPLATES[stage], "wa_content_sid": ""} if stage in notifier.DEFAULT_TEMPLATES else {}


# ================================================================= notifications
class MessageIn(BaseModel):
    subject: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=2, max_length=5000)
    sms: str = Field(default="", max_length=480)


class BulkMessageIn(MessageIn):
    application_ids: list[int] = Field(min_length=1, max_length=200)


@router.get("/applications/{app_id}/notifications")
def application_notifications(app_id: int, user: dict = Depends(STAFF)):
    with get_db() as db:
        check_application_access(db, user, app_id)
        rows = [dict(r) for r in db.execute("SELECT * FROM notifications WHERE application_id = ? ORDER BY id DESC", (app_id,))]
        notifier.refresh_whatsapp_status(db, rows)
    return rows


@router.post("/applications/{app_id}/notify", status_code=201)
def send_message(app_id: int, body: MessageIn, user: dict = Depends(STAFF)):
    with get_db() as db:
        check_application_access(db, user, app_id)
        _application(db, app_id)
    res = notifier.notify_with_context(app_id, "message", body.subject, body.body, body.sms)
    if not res:
        raise HTTPException(500, "The message could not be recorded")
    return res


@router.post("/applications/notify", status_code=201)
def send_messages_bulk(body: BulkMessageIn, user: dict = Depends(STAFF)):
    if not body.application_ids:
        raise HTTPException(400, "Select at least one applicant")
    cond, args = wing_condition(user)
    with get_db() as db:
        valid_ids = {  # applications outside an Executive Director's wing count as missing
            row["id"] for row in db.execute(
                "SELECT a.id FROM applications a JOIN posts p ON p.id = a.post_id WHERE a.id IN ({}) AND {}".format(
                    ",".join("?" for _ in body.application_ids), cond),
                (*body.application_ids, *args),
            ).fetchall()
        }
    missing = [app_id for app_id in body.application_ids if app_id not in valid_ids]
    sent = []
    for app_id in body.application_ids:
        if app_id not in valid_ids:
            continue
        res = notifier.notify_with_context(app_id, "message", body.subject, body.body, body.sms)
        if not res:
            sent.append({"application_id": app_id, "ok": False, "error": "The message could not be recorded"})
        else:
            sent.append({"application_id": app_id, "ok": True, **res})
    return {"count": len(sent), "sent": len([r for r in sent if r.get("ok")]), "failed": len([r for r in sent if not r.get("ok")]), "missing": missing, "results": sent}


@router.get("/notifications/mine")
def my_notifications(user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        rows = db.execute(
            """SELECT n.id, n.application_id, n.kind, n.subject, n.body, n.is_read, n.created_at, p.post_name AS job_title
               FROM notifications n LEFT JOIN applications a ON a.id = n.application_id
               LEFT JOIN posts p ON p.id = a.post_id
               WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 200""",
            (user["id"],),
        ).fetchall()
    return [dict(r) for r in rows]


@router.post("/notifications/mine/read")
def mark_read(user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        db.execute("UPDATE notifications SET is_read = 1 WHERE user_id = ?", (user["id"],))
    return {"ok": True}


# ================================================================= interview slots
class SlotsIn(BaseModel):
    job_id: str  # the post id (HR screens address posts as "jobs")
    starts: list[str] = Field(min_length=1, max_length=MAX_SLOTS_PER_REQUEST)
    duration_min: int = Field(default=30, ge=5, le=480)
    location: str = Field(default="", max_length=300)


class BookIn(BaseModel):
    slot_id: int


def _post_id(job_id: str) -> int:
    try:
        return int(job_id)
    except ValueError:
        raise HTTPException(404, "Post not found")


def _slot_row(r) -> dict:
    return {k: r[k] for k in r.keys()}


@router.get("/slots")
def list_slots(job_id: Optional[str] = None, user: dict = Depends(STAFF)):
    cond, args = wing_condition(user)
    sql = f"""SELECT s.*, u.full_name AS booked_by, u.email AS booked_email, p.post_name AS job_title
             FROM interview_slots s JOIN posts p ON p.id = s.post_id
             LEFT JOIN applications a ON a.id = s.application_id LEFT JOIN users u ON u.id = a.user_id WHERE {cond}"""
    if job_id:
        sql += " AND s.post_id = ?"
        args = (*args, _post_id(job_id))
    with get_db() as db:
        return [{**_slot_row(r), "job_id": str(r["post_id"])} for r in db.execute(sql + " ORDER BY s.starts_at", args)]


@router.post("/slots", status_code=201)
def create_slots(body: SlotsIn, user: dict = Depends(STAFF)):
    starts = sorted({_iso(s) for s in body.starts})
    if any(s < _now_iso() for s in starts):
        raise HTTPException(400, "Interview slots must be in the future")
    with get_db() as db:
        post_id = _post_id(body.job_id)
        check_post_access(db, user, post_id)
        if not db.execute("SELECT 1 FROM posts WHERE id = ?", (post_id,)).fetchone():
            raise HTTPException(404, "Post not found")
        taken = {r["starts_at"] for r in db.execute("SELECT starts_at FROM interview_slots WHERE post_id = ?", (post_id,))}
        created = 0
        for s in starts:
            if s in taken:
                continue
            db.execute(
                "INSERT INTO interview_slots (post_id, starts_at, duration_min, location, created_by) VALUES (?,?,?,?,?)",
                (post_id, s, body.duration_min, body.location.strip(), user["id"]),
            )
            created += 1
    return {"created": created, "skipped": len(starts) - created}


@router.delete("/slots/{slot_id}")
def delete_slot(slot_id: int, user: dict = Depends(STAFF)):
    with get_db() as db:
        slot = db.execute("SELECT * FROM interview_slots WHERE id = ?", (slot_id,)).fetchone()
        if not slot:
            raise HTTPException(404, "Slot not found")
        check_post_access(db, user, slot["post_id"], "Slot not found")
        db.execute("DELETE FROM interview_slots WHERE id = ?", (slot_id,))
    if slot["application_id"]:
        notifier.notify_with_context(
            slot["application_id"], "slot_cancelled", "Interview slot cancelled – {job}",
            "Dear {name},\n\nUnfortunately your interview slot on {interview_time} for {job} had to be cancelled. "
            "Please sign in at {portal_url} and book another available slot.\n\nWe apologise for the inconvenience.\n\nRegards,\nHR Department, {org}",
            "{org}: Your interview slot for {job} on {interview_time} was cancelled. Please book a new slot in the portal.",
            attachments=[("interview-cancelled.ics", "text/calendar", notifier.interview_ics(
                slot["application_id"], slot["starts_at"], slot["duration_min"], notifier.job_title_for(slot["application_id"]),
                slot["location"], cancel=True))],
            interview_time=notifier.format_time(slot["starts_at"]),
        )
    return {"ok": True, "notified": bool(slot["application_id"])}


@router.get("/applications/mine/{app_id}/slots")
def my_slots(app_id: int, user: dict = Depends(CANDIDATE)):
    """The applicant's booking plus the open future slots for this job (only offered at the interview stage)."""
    with get_db() as db:
        app = _own_application(db, app_id, user["id"])
        booked = db.execute("SELECT id, starts_at, duration_min, location FROM interview_slots WHERE application_id = ?", (app_id,)).fetchone()
        open_slots = []
        if app["status"] == "interview":
            open_slots = [dict(r) for r in db.execute(
                """SELECT id, starts_at, duration_min, location FROM interview_slots
                   WHERE post_id = ? AND application_id IS NULL AND starts_at > ? ORDER BY starts_at""",
                (app["post_id"], _now_iso()),
            )]
    return {"can_book": app["status"] == "interview", "booked": dict(booked) if booked else None, "available": open_slots}


@router.post("/applications/mine/{app_id}/book")
def book_slot(app_id: int, body: BookIn, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        app = _own_application(db, app_id, user["id"])
        if app["status"] != "interview":
            raise HTTPException(400, "Interview booking opens once you are invited to interview")
        slot = db.execute("SELECT * FROM interview_slots WHERE id = ? AND post_id = ?", (body.slot_id, app["post_id"])).fetchone()
        if not slot or slot["starts_at"] <= _now_iso():
            raise HTTPException(404, "This slot is not available")
        previous = db.execute("SELECT id, starts_at FROM interview_slots WHERE application_id = ?", (app_id,)).fetchone()
        if previous and previous["id"] == slot["id"]:
            return {"ok": True, "starts_at": slot["starts_at"]}
        if previous and previous["starts_at"] <= _now_iso():
            raise HTTPException(400, "Your interview time has already passed")
        if previous:
            db.execute("UPDATE interview_slots SET application_id = NULL, booked_at = NULL WHERE id = ?", (previous["id"],))
        # atomic claim: only succeeds if nobody booked the slot in the meantime
        cur = db.execute(
            "UPDATE interview_slots SET application_id = ?, booked_at = datetime('now') WHERE id = ? AND application_id IS NULL",
            (app_id, slot["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(409, "Sorry, someone has just booked this slot. Please choose another one.")
    when = notifier.format_time(slot["starts_at"])
    verb = "rescheduled" if previous else "confirmed"
    notifier.notify_with_context(
        app_id, "booking", f"Interview {verb} – {{job}}",
        f"Dear {{name}},\n\nYour interview for {{job}} is {verb} for {{interview_time}} ({slot['duration_min']} minutes)."
        + ("\nVenue / link: {location}" if slot["location"] else "")
        + "\n\nThe attached calendar invite (interview.ics) adds this interview to your calendar."
        + "\n\nPlease bring your original CNIC and educational documents. You can reschedule from {portal_url} if needed.\n\nRegards,\nHR Department, {org}",
        f"{{org}}: Interview for {{job}} {verb}: {{interview_time}}." + (" Venue: {location}" if slot["location"] else ""),
        attachments=[("interview.ics", "text/calendar", notifier.interview_ics(
            app_id, slot["starts_at"], slot["duration_min"], notifier.job_title_for(app_id), slot["location"]))],
        interview_time=when, location=slot["location"],
    )
    return {"ok": True, "starts_at": slot["starts_at"]}


@router.delete("/applications/mine/{app_id}/book")
def cancel_booking(app_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        _own_application(db, app_id, user["id"])
        cur = db.execute(
            "UPDATE interview_slots SET application_id = NULL, booked_at = NULL WHERE application_id = ? AND starts_at > ?",
            (app_id, _now_iso()),
        )
        if cur.rowcount == 0:
            raise HTTPException(404, "No upcoming booking to cancel")
    return {"ok": True}


# ================================================================= documents
class DocumentIn(BaseModel):
    doc_type: str
    file_name: str = Field(min_length=1, max_length=200)
    data: str = Field(max_length=upload_limits.DATA_URL_MAX_CHARS)


class ReviewIn(BaseModel):
    status: str
    note: str = Field(default="", max_length=500)


DOC_LIST_COLS = "id, application_id, doc_type, file_name, mime, size, status, review_note, reviewed_at, uploaded_at"


def _doc_list(db, app_id: int) -> list[dict]:
    rows = db.execute(f"SELECT {DOC_LIST_COLS} FROM application_documents WHERE application_id = ? ORDER BY id", (app_id,))
    return [{**dict(r), "label": DOC_LABELS.get(r["doc_type"], r["doc_type"])} for r in rows]


def _file_payload(row) -> dict:
    """File contents for an authenticated viewer; the storage path itself is never sent."""
    return {"file_name": row["file_name"], "file_data": storage.read_data_url(row["file_path"], row["mime"])}


@router.get("/document-types")
def document_types():
    return DOC_TYPES


@router.get("/applications/mine/{app_id}/documents")
def my_documents(app_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        _own_application(db, app_id, user["id"])
        return _doc_list(db, app_id)


@router.post("/applications/mine/{app_id}/documents", status_code=201)
def upload_document(app_id: int, body: DocumentIn, user: dict = Depends(CANDIDATE)):
    if body.doc_type not in DOC_TYPES:
        raise HTTPException(400, "Unknown document type")
    limits = upload_limits.for_user(user)
    data, mime = storage.decode_data_url(body.data, DOC_MIMES, limits.max_bytes_for(body.doc_type), DOC_TYPES[body.doc_type])
    with get_db() as db:
        app = _own_application(db, app_id, user["id"])
        if app["status"] in ("rejected", "hired"):
            raise HTTPException(400, "This application is closed")
        docs = db.execute("SELECT id, doc_type, status, file_path, size FROM application_documents WHERE application_id = ? ORDER BY id", (app_id,)).fetchall()
        rejected = next((d for d in docs if d["doc_type"] == body.doc_type and d["status"] == "rejected"), None) if limits.replaces_rejected else None
        if not rejected and len(limits.counted(docs)) >= limits.max_app_docs:
            raise HTTPException(400, f"You can upload up to {limits.max_app_docs} documents per application. Remove one to add another.")
        limits.check_total(docs, len(data), replacing=[rejected] if rejected else [])
        rel = storage.save(app["storage_dir"], "other", data, mime, body.doc_type)
        try:
            new_id = db.execute(
                "INSERT INTO application_documents (application_id, doc_type, file_name, file_path, mime, size) VALUES (?,?,?,?,?,?) RETURNING id",
                (app_id, body.doc_type, body.file_name.strip(), rel, mime, len(data)),
            ).fetchone()["id"]
            if rejected:
                db.execute("DELETE FROM application_documents WHERE id = ?", (rejected["id"],))
        except Exception:
            storage.delete(rel)
            raise
    if rejected:
        storage.delete(rejected["file_path"])
    return {"id": new_id}


@router.delete("/applications/mine/{app_id}/documents/{doc_id}")
def delete_my_document(app_id: int, doc_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        _own_application(db, app_id, user["id"])
        doc = db.execute("SELECT doc_type, status, file_path FROM application_documents WHERE id = ? AND application_id = ?", (doc_id, app_id)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")
        if doc["status"] == "verified" or doc["doc_type"] in ("ndma_form", "cv", "photo"):
            raise HTTPException(400, "This document cannot be removed")
        db.execute("DELETE FROM application_documents WHERE id = ?", (doc_id,))
    storage.delete(doc["file_path"])
    return {"ok": True}


@router.get("/applications/mine/{app_id}/documents/{doc_id}")
def my_document_file(app_id: int, doc_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        _own_application(db, app_id, user["id"])
        row = db.execute("SELECT file_name, file_path, mime FROM application_documents WHERE id = ? AND application_id = ?", (doc_id, app_id)).fetchone()
    if not row:
        raise HTTPException(404, "Document not found")
    return _file_payload(row)


@router.get("/applications/{app_id}/documents")
def application_documents(app_id: int, user: dict = Depends(STAFF)):
    with get_db() as db:
        check_application_access(db, user, app_id)
        _application(db, app_id)
        return _doc_list(db, app_id)


@router.get("/documents/{doc_id}")
def document_file(doc_id: int, user: dict = Depends(STAFF)):
    with get_db() as db:
        row = db.execute("SELECT application_id, file_name, file_path, mime FROM application_documents WHERE id = ?", (doc_id,)).fetchone()
        if row:
            check_application_access(db, user, row["application_id"])
    if not row:
        raise HTTPException(404, "Document not found")
    return _file_payload(row)


@router.put("/documents/{doc_id}/review")
def review_document(doc_id: int, body: ReviewIn, user: dict = Depends(STAFF)):
    if body.status not in DOC_STATUSES:
        raise HTTPException(400, "Invalid status")
    if body.status == "rejected" and not body.note.strip():
        raise HTTPException(400, "Please give a reason so the applicant knows what to re-upload")
    with get_db() as db:
        doc = db.execute("SELECT application_id, doc_type, file_name FROM application_documents WHERE id = ?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")
        check_application_access(db, user, doc["application_id"])
        reviewed_at = None if body.status == "pending" else _now_iso()
        db.execute(
            "UPDATE application_documents SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
            (body.status, body.note.strip(), user["id"] if reviewed_at else None, reviewed_at, doc_id),
        )
    if body.status == "rejected":
        label = DOC_LABELS.get(doc["doc_type"], "document")
        notifier.notify_with_context(
            doc["application_id"], "document", f"Please re-upload your {label} – {{job}}",
            f"Dear {{name}},\n\nThe {label} you uploaded for your {{job}} application ({doc['file_name']}) could not be accepted.\n"
            f"Reason: {body.note.strip()}\n\nPlease sign in at {{portal_url}} and upload a corrected copy.\n\nRegards,\nHR Department, {{org}}",
        )
    return {"ok": True}
