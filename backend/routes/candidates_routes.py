"""HR-side candidate database sync: persists scored candidates (and their original CV file) so they
survive beyond a single browser's localStorage and can be viewed later in their original format."""
import json
import re
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth.db import get_db
from auth.security import STAFF_ROLES, check_post_access, require_roles

router = APIRouter(prefix="/api/candidates", tags=["candidates"])
STAFF = require_roles(*STAFF_ROLES)  # an Executive Director only for candidates of their own wing's posts (job_id = post id)

# application/pdf, .docx, and plain text — matches what the client-side parser accepts
CV_FILE_RE = re.compile(r"^data:(application/pdf|application/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|text/plain);base64,[A-Za-z0-9+/=]+$")
MAX_CV_FILE_CHARS = 6_000_000  # ~4.4 MB decoded; keeps requests comfortably under serverless body limits


class EducationEntry(BaseModel):
    degree: Optional[str] = None
    field_of_study: Optional[str] = None
    institution: Optional[str] = None
    completion_year: Optional[int] = None


class ExperienceEntry(BaseModel):
    job_title: Optional[str] = None
    company_name: Optional[str] = None
    is_current: bool = False
    years_of_experience: Optional[float] = None
    job_description: Optional[str] = None


class SkillEntry(BaseModel):
    skill_name: str


class CandidateIn(BaseModel):
    job_id: Optional[str] = None
    job_title: Optional[str] = None
    full_name: Optional[str] = None
    father_name: Optional[str] = None
    cnic: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    date_of_birth: Optional[str] = None
    address: Optional[str] = None
    cv_file_name: Optional[str] = None
    cv_file: Optional[str] = Field(default=None, description="Original CV as a data URL")
    experience_score: Optional[float] = None
    education_score: Optional[float] = None
    university_score: Optional[float] = Field(default=None, ge=0, le=100)
    university_weight: Optional[float] = Field(default=None, ge=0, le=15)
    university_tier: Optional[Literal["international", "top_national", "recognized", "unlisted", "not_detected", "legacy_selected"]] = None
    skills_score: Optional[float] = None
    overall_score: Optional[float] = None
    screening_status: Optional[str] = None
    shortlist_status: Optional[bool] = None
    referred_by: Optional[str] = None
    education: list[EducationEntry] = []
    experience: list[ExperienceEntry] = []
    skills: list[SkillEntry] = []


def _validate_cv_file(cv_file: Optional[str]):
    if cv_file is None:
        return
    if len(cv_file) > MAX_CV_FILE_CHARS or not CV_FILE_RE.match(cv_file):
        raise HTTPException(400, "The CV file must be a PDF, DOCX or TXT under about 4 MB")


def _row_to_dict(row) -> dict[str, Any]:
    out = dict(row)
    for key in ("education", "experience", "skills"):
        try:
            out[key] = json.loads(out[key]) if out.get(key) else []
        except (TypeError, ValueError):
            out[key] = []
    out["shortlist_status"] = bool(out.get("shortlist_status"))
    return out


@router.post("", status_code=201)
def create_candidate(body: CandidateIn, user: dict = Depends(STAFF)):
    _validate_cv_file(body.cv_file)
    with get_db() as db:
        check_post_access(db, user, body.job_id)
        new_id = db.execute(
            """INSERT INTO candidates (
                job_id, job_title, full_name, father_name, cnic, email, phone, date_of_birth, address,
                cv_file_name, cv_file, experience_score, education_score, university_score, university_weight,
                university_tier, skills_score, overall_score,
                screening_status, shortlist_status, referred_by, education, experience, skills, created_by
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id""",
            (
                body.job_id, body.job_title, body.full_name, body.father_name, body.cnic, body.email, body.phone,
                body.date_of_birth, body.address, body.cv_file_name, body.cv_file, body.experience_score,
                body.education_score, body.university_score, body.university_weight, body.university_tier,
                body.skills_score, body.overall_score, body.screening_status,
                int(bool(body.shortlist_status)), body.referred_by,
                json.dumps([e.model_dump() for e in body.education]),
                json.dumps([e.model_dump() for e in body.experience]),
                json.dumps([s.model_dump() for s in body.skills]),
                user["id"],
            ),
        ).fetchone()["id"]
    return {"success": True, "data": {"id": new_id}}


@router.put("/{candidate_id}")
def update_candidate(candidate_id: int, body: CandidateIn, user: dict = Depends(STAFF)):
    _validate_cv_file(body.cv_file)
    with get_db() as db:
        row = db.execute("SELECT job_id FROM candidates WHERE id = ?", (candidate_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Candidate not found")
        check_post_access(db, user, row["job_id"], "Candidate not found")
        check_post_access(db, user, body.job_id)
        db.execute(
            """UPDATE candidates SET
                job_id=?, job_title=?, full_name=?, father_name=?, cnic=?, email=?, phone=?, date_of_birth=?,
                address=?, cv_file_name=?, cv_file=COALESCE(?, cv_file), experience_score=?, education_score=?,
                university_score=?, university_weight=?, university_tier=?, skills_score=?, overall_score=?,
                screening_status=?, shortlist_status=?, referred_by=?,
                education=?, experience=?, skills=?, updated_at=datetime('now')
               WHERE id=?""",
            (
                body.job_id, body.job_title, body.full_name, body.father_name, body.cnic, body.email, body.phone,
                body.date_of_birth, body.address, body.cv_file_name, body.cv_file, body.experience_score,
                body.education_score, body.university_score, body.university_weight, body.university_tier,
                body.skills_score, body.overall_score, body.screening_status,
                int(bool(body.shortlist_status)), body.referred_by,
                json.dumps([e.model_dump() for e in body.education]),
                json.dumps([e.model_dump() for e in body.experience]),
                json.dumps([s.model_dump() for s in body.skills]),
                candidate_id,
            ),
        )
    return {"success": True}


@router.get("/{candidate_id}")
def get_candidate(candidate_id: int, user: dict = Depends(STAFF)):
    with get_db() as db:
        row = db.execute("SELECT * FROM candidates WHERE id = ?", (candidate_id,)).fetchone()
        if row:
            check_post_access(db, user, row["job_id"], "Candidate not found")
    if not row:
        raise HTTPException(404, "Candidate not found")
    return {"success": True, "data": _row_to_dict(row)}
