"""Job advertisements and their posts.

Advertisement (dates, status) -> Posts (name, package, vacancies, scoring criteria, required documents).
Nothing about posts or dates is hard-coded: HR/admin create every advertisement and post here, and the
storage folders follow the database records.

An advertisement is open to candidates while its status is 'active' and today is between its announcement and
closing dates (inclusive); after the closing date it closes automatically, and extending the date reopens it.
Advertisements and posts with applications cannot be deleted, only closed / deactivated.
"""
import json
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, ValidationError

from auth.db import get_db
from auth.security import STAFF_ROLES, check_post_access, get_current_user, require_roles
from routes.wings_routes import check_wing
from services import storage

router = APIRouter(prefix="/api", tags=["advertisements"])
HR = require_roles("hr", "admin")
STAFF = require_roles(*STAFF_ROLES)  # also Executive Directors, for the posts of their own wing

AD_STATUSES = ("draft", "active", "closed")
EDUCATION = ("none", "fsc", "fa", "dae", "bsc", "ba", "bachelor", "master", "phd")
# documents an applicant can be asked for; each post picks which ones are required at submission
DOC_TYPES = {
    "photo": "Passport-size photograph",
    "cnic": "CNIC copy",
    "degree": "Degree / certificate",
    "transcript": "Transcript",
    "experience": "Experience letter",
    "domicile": "Domicile",
    "other": "Other",
}
DEFAULT_REQUIRED_DOCS = ["photo"]  # supporting documents are optional unless HR ticks them for a post
DATE = r"^\d{4}-\d{2}-\d{2}$"


def today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ------------------------------------------------------------------ models
class AdIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    reference_no: str = Field(default="", max_length=60)
    announcement_date: str = Field(pattern=DATE)
    closing_date: str = Field(pattern=DATE)
    description: str = Field(default="", max_length=10000)
    status: str = "draft"

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        if v not in AD_STATUSES:
            raise ValueError(f"status must be one of {', '.join(AD_STATUSES)}")
        return v


SCORE_KEYS = ("required", "experience", "nice", "education", "credentials", "keywords")


class UniversityScoreCriteria(BaseModel):
    universities: list[str] = Field(default_factory=list, max_length=50)
    international: list[str] = Field(default_factory=list, max_length=50)
    national: list[str] = Field(default_factory=list, max_length=50)
    weight: int = Field(default=10, ge=0, le=15)

    @field_validator("universities", "international", "national")
    @classmethod
    def _universities(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values]
        if any(not value or len(value) > 160 for value in cleaned):
            raise ValueError("university names must be non-empty and at most 160 characters")
        return list(dict.fromkeys(cleaned))


class Criteria(BaseModel):
    minExperience: float = Field(default=0, ge=0, le=60)
    required: list[str] = Field(default_factory=list, max_length=60)
    nice: list[str] = Field(default_factory=list, max_length=60)
    education: str = "none"
    keywords: list[str] = Field(default_factory=list, max_length=80)
    degreeSubjects: list[str] = Field(default_factory=list, max_length=40)  # empty: any subject is accepted
    description: str = Field(default="", max_length=8000)
    # scoring weightage HR set for every applicant of the post (None: the default weightage for the post's title)
    weights: Optional[dict[str, int]] = None
    universityCriteria: Optional[UniversityScoreCriteria] = None

    @field_validator("weights")
    @classmethod
    def _weights(cls, v: Optional[dict[str, int]]) -> Optional[dict[str, int]]:
        if v is None:
            return None
        if set(v) != set(SCORE_KEYS) or any(not 0 <= w <= 100 for w in v.values()):
            raise ValueError(f"weights need a whole number from 0 to 100 for each of: {', '.join(SCORE_KEYS)}")
        if sum(v.values()) != 100:
            raise ValueError(f"weights must add up to 100 (they add up to {sum(v.values())})")
        return {k: v[k] for k in SCORE_KEYS}

    @field_validator("education")
    @classmethod
    def _edu(cls, v: str) -> str:
        return v if v in EDUCATION else "none"

    @field_validator("required", "nice", "keywords", "degreeSubjects")
    @classmethod
    def _clean(cls, v: list[str]) -> list[str]:
        seen, out = set(), []
        for s in v:
            s = s.strip()[:80]
            if s and s.lower() not in seen:
                seen.add(s.lower())
                out.append(s)
        return out


class PostIn(BaseModel):
    post_name: str = Field(min_length=2, max_length=200)
    package_equivalent: str = Field(default="", max_length=120)
    number_of_vacancies: int = Field(default=1, ge=1, le=10000)
    is_active: bool = True
    criteria: Criteria = Field(default_factory=Criteria)
    required_documents: list[str] = Field(default_factory=lambda: list(DEFAULT_REQUIRED_DOCS))
    wing_id: Optional[int] = None  # the wing whose Executive Director reviews this post's applications

    @field_validator("required_documents")
    @classmethod
    def _docs(cls, v: list[str]) -> list[str]:
        bad = [d for d in v if d not in DOC_TYPES]
        if bad:
            raise ValueError(f"unknown document type: {', '.join(bad)}")
        return list(dict.fromkeys(v))


class ActiveIn(BaseModel):
    is_active: bool


# ------------------------------------------------------------------ helpers
def effective_status(ad) -> str:
    """'draft' | 'scheduled' | 'open' | 'closed' as candidates experience it."""
    if ad["status"] == "draft":
        return "draft"
    if ad["status"] == "closed" or ad["closing_date"] < today():
        return "closed"
    if ad["announcement_date"] > today():
        return "scheduled"
    return "open"


def post_dict(p, counts: Optional[dict] = None) -> dict:
    return {
        "id": p["id"],
        "advertisement_id": p["advertisement_id"],
        "post_name": p["post_name"],
        "package_equivalent": p["package_equivalent"],
        "number_of_vacancies": p["number_of_vacancies"],
        "is_active": bool(p["is_active"]),
        "criteria": json.loads(p["criteria"] or "{}"),
        "required_documents": json.loads(p["required_documents"] or "[]"),
        "wing_id": p["wing_id"],
        "created_at": p["created_at"],
        "updated_at": p["updated_at"],
        **({"applications": counts.get(p["id"], 0)} if counts is not None else {}),
    }


def _criteria_data(raw: Optional[str]) -> dict:
    """Read criteria written before the university-factor cap was introduced."""
    data = json.loads(raw or "{}")
    university = data.get("universityCriteria")
    weight = university.get("weight") if isinstance(university, dict) else None
    if isinstance(weight, (int, float)) and weight > 15:
        university["weight"] = 15
    return data


def ad_dict(a, posts: list[dict]) -> dict:
    return {
        "id": a["id"],
        "title": a["title"],
        "reference_no": a["reference_no"],
        "announcement_date": a["announcement_date"],
        "closing_date": a["closing_date"],
        "description": a["description"],
        "status": a["status"],
        "effective_status": effective_status(a),
        "created_at": a["created_at"],
        "updated_at": a["updated_at"],
        "posts": posts,
    }


def _get_ad(db, ad_id: int):
    ad = db.execute("SELECT * FROM job_advertisements WHERE id = ?", (ad_id,)).fetchone()
    if not ad:
        raise HTTPException(404, "Advertisement not found")
    return ad


def _get_post(db, post_id: int):
    p = db.execute("SELECT * FROM posts WHERE id = ?", (post_id,)).fetchone()
    if not p:
        raise HTTPException(404, "Post not found")
    return p


def _check_dates(body: AdIn):
    if body.closing_date < body.announcement_date:
        raise HTTPException(400, "The closing date must be on or after the announcement date")


def open_post(db, post_id: int):
    """The post and its advertisement, if candidates may apply to it right now; otherwise 404."""
    p = db.execute(
        "SELECT p.*, a.status AS ad_status, a.announcement_date, a.closing_date, a.title AS ad_title "
        "FROM posts p JOIN job_advertisements a ON a.id = p.advertisement_id WHERE p.id = ?",
        (post_id,),
    ).fetchone()
    if not p or not p["is_active"] or effective_status({**dict(p), "status": p["ad_status"]}) != "open":
        raise HTTPException(404, "This post is not open for applications")
    return p


# ------------------------------------------------------------------ HR / admin
@router.get("/advertisements")
def list_ads(user: dict = Depends(HR)):
    """Every advertisement with its posts and application counts, newest first."""
    with get_db() as db:
        ads = db.execute("SELECT * FROM job_advertisements ORDER BY announcement_date DESC, id DESC").fetchall()
        posts = db.execute("SELECT * FROM posts ORDER BY id").fetchall()
        counts = {r["post_id"]: r["n"] for r in db.execute("SELECT post_id, COUNT(*) AS n FROM applications GROUP BY post_id")}
    by_ad: dict[int, list] = {}
    for p in posts:
        by_ad.setdefault(p["advertisement_id"], []).append(post_dict(p, counts))
    return [ad_dict(a, by_ad.get(a["id"], [])) for a in ads]


@router.post("/advertisements", status_code=201)
def create_ad(body: AdIn, user: dict = Depends(HR)):
    _check_dates(body)
    with get_db() as db:
        new_id = db.execute(
            "INSERT INTO job_advertisements (title, reference_no, announcement_date, closing_date, description, status, created_by) "
            "VALUES (?,?,?,?,?,?,?) RETURNING id",
            (body.title.strip(), body.reference_no.strip(), body.announcement_date, body.closing_date, body.description.strip(), body.status, user["id"]),
        ).fetchone()["id"]
        ad = _get_ad(db, new_id)
    storage.ensure_dir(f"Advertisement_{new_id:03d}")
    return ad_dict(ad, [])


@router.put("/advertisements/{ad_id}")
def update_ad(ad_id: int, body: AdIn, user: dict = Depends(HR)):
    _check_dates(body)
    with get_db() as db:
        _get_ad(db, ad_id)
        db.execute(
            "UPDATE job_advertisements SET title=?, reference_no=?, announcement_date=?, closing_date=?, description=?, status=?, "
            "updated_at=datetime('now') WHERE id = ?",
            (body.title.strip(), body.reference_no.strip(), body.announcement_date, body.closing_date, body.description.strip(), body.status, ad_id),
        )
        ad = _get_ad(db, ad_id)
        posts = [post_dict(p) for p in db.execute("SELECT * FROM posts WHERE advertisement_id = ? ORDER BY id", (ad_id,))]
    return ad_dict(ad, posts)


@router.delete("/advertisements/{ad_id}")
def delete_ad(ad_id: int, user: dict = Depends(HR)):
    """Only an advertisement nobody has applied to can be deleted; otherwise close it instead."""
    with get_db() as db:
        _get_ad(db, ad_id)
        n = db.execute(
            "SELECT COUNT(*) AS n FROM applications a JOIN posts p ON p.id = a.post_id WHERE p.advertisement_id = ?", (ad_id,)
        ).fetchone()["n"]
        if n:
            raise HTTPException(409, "This advertisement has applications, so it cannot be deleted. Close it instead.")
        db.execute("DELETE FROM interview_slots WHERE post_id IN (SELECT id FROM posts WHERE advertisement_id = ?)", (ad_id,))
        db.execute("DELETE FROM posts WHERE advertisement_id = ?", (ad_id,))
        db.execute("DELETE FROM job_advertisements WHERE id = ?", (ad_id,))
    storage.delete_dir(f"Advertisement_{ad_id:03d}")
    return {"ok": True}


@router.post("/advertisements/{ad_id}/posts", status_code=201)
def add_post(ad_id: int, body: PostIn, user: dict = Depends(HR)):
    with get_db() as db:
        _get_ad(db, ad_id)
        check_wing(db, body.wing_id)
        new_id = db.execute(
            "INSERT INTO posts (advertisement_id, post_name, package_equivalent, number_of_vacancies, is_active, criteria, required_documents, wing_id) "
            "VALUES (?,?,?,?,?,?,?,?) RETURNING id",
            (ad_id, body.post_name.strip(), body.package_equivalent.strip(), body.number_of_vacancies, int(body.is_active),
             body.criteria.model_dump_json(), json.dumps(body.required_documents), body.wing_id),
        ).fetchone()["id"]
        p = _get_post(db, new_id)
    storage.ensure_dir(storage.post_dir(ad_id, new_id))
    return post_dict(p, {})


@router.put("/posts/{post_id}")
def update_post(post_id: int, body: PostIn, user: dict = Depends(HR)):
    with get_db() as db:
        row = _get_post(db, post_id)
        old = _criteria_data(row["criteria"])
        if body.criteria.weights is None and old.get("weights"):  # the post form does not edit the weightage: keep it
            body.criteria.weights = old["weights"]
        if "universityCriteria" not in body.criteria.model_fields_set:
            body.criteria.universityCriteria = old.get("universityCriteria")
        wing_id = body.wing_id if "wing_id" in body.model_fields_set else row["wing_id"]
        check_wing(db, wing_id)
        db.execute(
            "UPDATE posts SET post_name=?, package_equivalent=?, number_of_vacancies=?, is_active=?, criteria=?, required_documents=?, "
            "wing_id=?, updated_at=datetime('now') WHERE id = ?",
            (body.post_name.strip(), body.package_equivalent.strip(), body.number_of_vacancies, int(body.is_active),
             body.criteria.model_dump_json(), json.dumps(body.required_documents), wing_id, post_id),
        )
        return post_dict(_get_post(db, post_id))


@router.put("/posts/{post_id}/active")
def set_post_active(post_id: int, body: ActiveIn, user: dict = Depends(HR)):
    with get_db() as db:
        _get_post(db, post_id)
        db.execute("UPDATE posts SET is_active = ?, updated_at = datetime('now') WHERE id = ?", (int(body.is_active), post_id))
    return {"ok": True, "is_active": body.is_active}


class KeywordsIn(BaseModel):
    keywords: list[str] = Field(default_factory=list, max_length=80)


@router.put("/posts/{post_id}/keywords")
def set_post_keywords(post_id: int, body: KeywordsIn, user: dict = Depends(STAFF)):
    """Screening keywords added or removed while reviewing candidates (the rest of the criteria are unchanged)."""
    with get_db() as db:
        check_post_access(db, user, post_id)
        crit = Criteria(**{**_criteria_data(_get_post(db, post_id)["criteria"]), "keywords": body.keywords})
        db.execute("UPDATE posts SET criteria = ?, updated_at = datetime('now') WHERE id = ?", (crit.model_dump_json(), post_id))
        return post_dict(_get_post(db, post_id))


class SubjectsIn(BaseModel):
    subjects: list[str] = Field(default_factory=list, max_length=40)


@router.put("/posts/{post_id}/degree-subjects")
def set_post_degree_subjects(post_id: int, body: SubjectsIn, user: dict = Depends(STAFF)):
    """The degree subjects a post accepts, set from Applications → Check degrees by HR or the wing's Executive Director
    (the rest of the criteria are unchanged)."""
    with get_db() as db:
        check_post_access(db, user, post_id)
        crit = Criteria(**{**_criteria_data(_get_post(db, post_id)["criteria"]), "degreeSubjects": body.subjects})
        db.execute("UPDATE posts SET criteria = ?, updated_at = datetime('now') WHERE id = ?", (crit.model_dump_json(), post_id))
        return post_dict(_get_post(db, post_id))


class WeightsIn(BaseModel):
    weights: Optional[dict[str, int]] = None  # None: back to the default weightage for the post's title


class UniversityCriteriaIn(BaseModel):
    universityCriteria: Optional[UniversityScoreCriteria] = None


@router.put("/posts/{post_id}/university-criteria")
def set_university_criteria(post_id: int, body: UniversityCriteriaIn, user: dict = Depends(STAFF)):
    """Set the tiered university preference bonus and its cap on the overall candidate rank."""
    with get_db() as db:
        check_post_access(db, user, post_id)
        current = _get_post(db, post_id)
        try:
            criteria = Criteria(**{**_criteria_data(current["criteria"]), "universityCriteria": body.universityCriteria.model_dump() if body.universityCriteria else None})
        except ValidationError as e:
            raise HTTPException(422, e.errors()[0]["msg"].removeprefix("Value error, "))
        db.execute("UPDATE posts SET criteria = ?, updated_at = datetime('now') WHERE id = ?", (criteria.model_dump_json(), post_id))
        return {"updated_at": _get_post(db, post_id)["updated_at"]}


@router.put("/posts/{post_id}/weights")
def set_post_weights(post_id: int, body: WeightsIn, user: dict = Depends(STAFF)):
    """The scoring weightage for every applicant of this post, set from the Candidates page (the rest of the criteria are unchanged)."""
    with get_db() as db:
        check_post_access(db, user, post_id)
        try:
            crit = Criteria(**{**_criteria_data(_get_post(db, post_id)["criteria"]), "weights": body.weights})
        except ValidationError as e:
            raise HTTPException(422, e.errors()[0]["msg"].removeprefix("Value error, "))
        db.execute("UPDATE posts SET criteria = ?, updated_at = datetime('now') WHERE id = ?", (crit.model_dump_json(), post_id))
        return post_dict(_get_post(db, post_id))


@router.delete("/posts/{post_id}")
def delete_post(post_id: int, user: dict = Depends(HR)):
    with get_db() as db:
        p = _get_post(db, post_id)
        if db.execute("SELECT 1 FROM applications WHERE post_id = ? LIMIT 1", (post_id,)).fetchone():
            raise HTTPException(409, "This post has applications, so it cannot be deleted. Deactivate it instead.")
        db.execute("DELETE FROM interview_slots WHERE post_id = ?", (post_id,))
        db.execute("DELETE FROM posts WHERE id = ?", (post_id,))
    storage.delete_dir(storage.post_dir(p["advertisement_id"], post_id))
    return {"ok": True}


@router.get("/document-types")
def document_types():
    return {"types": DOC_TYPES, "default_required": DEFAULT_REQUIRED_DOCS}


# ------------------------------------------------------------------ candidates (public listing)
@router.get("/portal/advertisements")
def open_ads(user: dict = Depends(get_current_user)):
    """Advertisements open right now, each with its active posts (and whether this user already applied)."""
    t = today()
    with get_db() as db:
        ads = db.execute(
            "SELECT * FROM job_advertisements WHERE status = 'active' AND announcement_date <= ? AND closing_date >= ? "
            "ORDER BY closing_date, id",
            (t, t),
        ).fetchall()
        ids = [a["id"] for a in ads]
        posts = db.execute(
            f"SELECT * FROM posts WHERE is_active = 1 AND advertisement_id IN ({','.join('?' * len(ids)) or 'NULL'}) ORDER BY id", tuple(ids)
        ).fetchall() if ids else []
        mine = {r["post_id"] for r in db.execute("SELECT post_id FROM applications WHERE user_id = ?", (user["id"],))}
    by_ad: dict[int, list] = {}
    for p in posts:
        d = post_dict(p)
        d["applied"] = p["id"] in mine
        by_ad.setdefault(p["advertisement_id"], []).append(d)
    return [ad_dict(a, by_ad[a["id"]]) for a in ads if by_ad.get(a["id"])]
