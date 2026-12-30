"""Candidate profile: filled in once (personal details, education, experience, skills, documents) and reused for
every application. It stays editable; each submitted application keeps its own snapshot of the form and files.
"""
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth.db import get_db
from auth.security import require_roles
from routes.advertisement_routes import DOC_TYPES
from services import profile_form, storage, upload_limits

router = APIRouter(prefix="/api/profile", tags=["profile"])
CANDIDATE = require_roles("candidate")

IMAGES = (storage.MIME["jpg"], storage.MIME["png"], storage.MIME["webp"])
# doc type -> (allowed types, only one kept)
RULES = {
    "photo": (IMAGES, True),
    "cv": ((storage.MIME["pdf"], storage.MIME["docx"]), True),
    "cnic": ((storage.MIME["pdf"],) + IMAGES, True),
    "domicile": ((storage.MIME["pdf"],) + IMAGES, True),
}
DEFAULT_RULE = ((storage.MIME["pdf"],) + IMAGES, False)
LABELS = {**DOC_TYPES, "cv": "CV"}


class ProfileIn(BaseModel):
    form: dict


class ProfileDocIn(BaseModel):
    doc_type: str
    file_name: str = Field(min_length=1, max_length=200)
    data: str = Field(max_length=upload_limits.DATA_URL_MAX_CHARS)
    cv_text: Optional[str] = Field(default=None, max_length=60000)  # text the browser read from the CV, used for screening


def _docs(db, candidate_id: int) -> list:
    return db.execute("SELECT * FROM profile_documents WHERE candidate_id = ? ORDER BY id", (candidate_id,)).fetchall()


def get_profile(db, user_id: int):
    return db.execute("SELECT * FROM candidate_profiles WHERE user_id = ?", (user_id,)).fetchone()


def ensure_profile(db, user: dict):
    row = get_profile(db, user["id"])
    if row:
        return row
    db.execute(
        "INSERT INTO candidate_profiles (user_id, name, email, form_data) VALUES (?,?,?,?)",
        (user["id"], user["full_name"], user["email"], json.dumps({"name": user["full_name"], "email": user["email"]})),
    )
    return get_profile(db, user["id"])


def missing(form: dict, doc_types: set[str]) -> list[str]:
    out = profile_form.missing_fields(form)
    if "photo" not in doc_types:
        out.append("Passport-size photograph")
    return out


def _refresh_completed(db, row) -> None:
    form = profile_form.normalize(json.loads(row["form_data"] or "{}"))
    done = not missing(form, {d["doc_type"] for d in _docs(db, row["id"])})
    db.execute("UPDATE candidate_profiles SET completed = ? WHERE id = ?", (int(done), row["id"]))


def profile_payload(db, row) -> dict:
    form = profile_form.normalize(json.loads(row["form_data"] or "{}")) if row else {}
    docs = _docs(db, row["id"]) if row else []
    gaps = missing(form, {d["doc_type"] for d in docs}) if row else ["Profile"]
    return {
        "exists": bool(row),
        "form": form,
        "completed": not gaps,
        "missing": gaps,
        "experience_years": round(profile_form.experience_months(form) / 12, 1) if row else 0,
        "has_cv_text": bool(row and row["cv_text"]),
        "updated_at": row["updated_at"] if row else None,
        "documents": [{"id": d["id"], "doc_type": d["doc_type"], "label": LABELS.get(d["doc_type"], d["doc_type"]),
                       "file_name": d["file_name"], "mime": d["mime"], "size": d["size"], "uploaded_at": d["uploaded_at"]} for d in docs],
    }


@router.get("")
def my_profile(user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        return profile_payload(db, get_profile(db, user["id"]))


@router.put("")
def save_profile(body: ProfileIn, user: dict = Depends(CANDIDATE)):
    form = profile_form.normalize(body.form)
    blob = json.dumps(form)
    if len(blob) > 60_000:
        raise HTTPException(413, "The profile is too large")
    with get_db() as db:
        row = ensure_profile(db, user)
        db.execute(
            """UPDATE candidate_profiles SET name = ?, phone = ?, cnic = ?, marital_status = ?, permanent_address = ?, present_address = ?,
               form_data = ?, updated_at = datetime('now') WHERE id = ?""",
            ((form["name"] or user["full_name"])[:120], form["contact"][:40], form["cnic"][:20], form["maritalStatus"],
             form["permanentAddress"], form["presentAddress"], blob, row["id"]),
        )
        row = get_profile(db, user["id"])
        _refresh_completed(db, row)
        return profile_payload(db, get_profile(db, user["id"]))


@router.post("/documents", status_code=201)
def upload_profile_document(body: ProfileDocIn, user: dict = Depends(CANDIDATE)):
    if body.doc_type not in RULES and body.doc_type not in DOC_TYPES:
        raise HTTPException(400, f"Unknown document type: {body.doc_type}")
    allowed, single = RULES.get(body.doc_type, DEFAULT_RULE)
    limits = upload_limits.for_user(user)
    data, mime = storage.decode_data_url(body.data, allowed, limits.max_bytes_for(body.doc_type), LABELS.get(body.doc_type, "document"))
    with get_db() as db:
        row = ensure_profile(db, user)
        docs = _docs(db, row["id"])
        old = [d for d in docs if single and d["doc_type"] == body.doc_type]
        if not limits.exempt(body.doc_type) and len(limits.counted(docs)) - len(old) >= limits.max_profile_docs:
            raise HTTPException(400, f"You can upload up to {limits.max_profile_docs} documents. Remove one to add another.")
        if not limits.exempt(body.doc_type):
            limits.check_total(docs, len(data), replacing=old)
        folder = storage.profile_dir(row["id"])
        kind = "cv" if body.doc_type == "cv" else "other"
        rel = storage.save(folder, kind, data, mime, body.doc_type)
        try:
            new_id = db.execute(
                "INSERT INTO profile_documents (candidate_id, doc_type, file_name, file_path, mime, size) VALUES (?,?,?,?,?,?) RETURNING id",
                (row["id"], body.doc_type, body.file_name.strip(), rel, mime, len(data)),
            ).fetchone()["id"]
            for d in old:
                db.execute("DELETE FROM profile_documents WHERE id = ?", (d["id"],))
            if body.doc_type == "cv":
                db.execute("UPDATE candidate_profiles SET cv_text = ? WHERE id = ?", ((body.cv_text or "").strip(), row["id"]))
            _refresh_completed(db, row)
        except Exception:
            storage.delete(rel)
            raise
    for d in old:
        storage.delete(d["file_path"])
    return {"id": new_id}


@router.get("/upload-limits")
def my_upload_limits(user: dict = Depends(CANDIDATE)):
    """The limits on this candidate's uploads (they depend on when the candidate signed up)."""
    return upload_limits.for_user(user).public()


@router.get("/documents/{doc_id}")
def profile_document_file(doc_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        row = get_profile(db, user["id"])
        doc = row and db.execute("SELECT * FROM profile_documents WHERE id = ? AND candidate_id = ?", (doc_id, row["id"])).fetchone()
    if not doc:
        raise HTTPException(404, "Document not found")
    return {"file_name": doc["file_name"], "file_data": storage.read_data_url(doc["file_path"], doc["mime"])}


@router.delete("/documents/{doc_id}")
def delete_profile_document(doc_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        row = get_profile(db, user["id"])
        doc = row and db.execute("SELECT * FROM profile_documents WHERE id = ? AND candidate_id = ?", (doc_id, row["id"])).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")
        db.execute("DELETE FROM profile_documents WHERE id = ?", (doc_id,))
        if doc["doc_type"] == "cv":
            db.execute("UPDATE candidate_profiles SET cv_text = '' WHERE id = ?", (row["id"],))
        _refresh_completed(db, row)
    storage.delete(doc["file_path"])
    return {"ok": True}
