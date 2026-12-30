"""Applications: candidates apply to an open post of a job advertisement; HR reviews, screens and shortlists.

Advertisement -> Post -> Application <- Candidate. A candidate completes their profile once; applying runs the
eligibility and duplicate checks, then stores a snapshot of the profile (form, NDMA form PDF, CV, photo and
documents) under Advertisement_<id>/Post_<id>/Candidate_<id>/ in secure storage.
"""
import json
from io import BytesIO
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from auth.db import get_db
from auth.security import STAFF_ROLES, check_application_access, check_post_access, require_roles, wing_condition
from routes.advertisement_routes import DOC_TYPES, effective_status, open_post
from routes.profile_routes import get_profile, missing as profile_missing
from services import ndma_form, notifier, profile_form, storage

router = APIRouter(prefix="/api/portal", tags=["portal"])
HR = require_roles("hr", "admin")
STAFF = require_roles(*STAFF_ROLES)  # also Executive Directors, limited to the applications of their own wing
CANDIDATE = require_roles("candidate")

STAGES = ("new", "shortlisted", "interview", "offer", "hired", "hold", "rejected")
SHORTLIST_STAGES = ("shortlisted", "interview", "offer", "hired")
# What a candidate is allowed to see (internal scores and notes are never exposed)
CANDIDATE_LABEL = {
    "new": "Received", "shortlisted": "Shortlisted", "interview": "Interview stage", "offer": "Offer extended",
    "hired": "Hired", "hold": "Under review", "rejected": "Not selected",
}


class ApplicationIn(BaseModel):
    post_id: int
    declaration: bool = False  # "the information in my profile is true and complete"
    referred_by: Optional[str] = Field(default=None, max_length=200)


class ReferrerIn(BaseModel):
    referred_by: str = Field(default="", max_length=200)


class StatusIn(BaseModel):
    status: str


class ScoreIn(BaseModel):
    ai_score: float = Field(ge=0, le=100)
    grade: str = Field(default="", max_length=20)
    detail: Optional[dict] = None


# ------------------------------------------------------------------ helpers
def _eligibility(db, user: dict, post) -> dict:
    """Profile completeness, the post's requirements and the duplicate check for this candidate and post."""
    prof = get_profile(db, user["id"])
    form = profile_form.normalize(json.loads(prof["form_data"] or "{}")) if prof else {}
    docs = db.execute("SELECT * FROM profile_documents WHERE candidate_id = ? ORDER BY id", (prof["id"],)).fetchall() if prof else []
    have = {d["doc_type"] for d in docs}
    gaps = profile_missing(form, have) if prof else ["Profile"]
    checks = profile_form.eligibility(form, have, json.loads(post["criteria"] or "{}"),
                                      json.loads(post["required_documents"] or "[]"), DOC_TYPES) if prof else []
    applied = bool(db.execute("SELECT 1 FROM applications WHERE post_id = ? AND user_id = ?", (post["id"], user["id"])).fetchone())
    return {"profile": prof, "form": form, "docs": docs, "profile_complete": not gaps, "missing_profile": gaps,
            "checks": checks, "already_applied": applied, "eligible": not gaps and not applied and all(c["ok"] for c in checks)}


def _insert_doc(db, app_id: int, doc_type: str, file_name: str, rel: str, mime: str, size: int, status: str = "pending") -> int:
    return db.execute(
        "INSERT INTO application_documents (application_id, doc_type, file_name, file_path, mime, size, status) VALUES (?,?,?,?,?,?,?) RETURNING id",
        (app_id, doc_type, file_name[:200], rel, mime, size, status),
    ).fetchone()["id"]


def _doc_of(db, app_id: int, doc_type: str):
    return db.execute(
        "SELECT * FROM application_documents WHERE application_id = ? AND doc_type = ? ORDER BY id DESC LIMIT 1", (app_id, doc_type)
    ).fetchone()


APP_JOIN = """FROM applications a
              JOIN users u ON u.id = a.user_id
              JOIN candidate_profiles c ON c.id = a.candidate_id
              JOIN posts p ON p.id = a.post_id
              JOIN job_advertisements ad ON ad.id = p.advertisement_id"""


# ------------------------------------------------------------------ applications (candidate)
@router.get("/posts/{post_id}/eligibility")
def check_eligibility(post_id: int, user: dict = Depends(CANDIDATE)):
    """What Apply Now will check, so the candidate sees every unmet requirement before applying."""
    with get_db() as db:
        r = _eligibility(db, user, open_post(db, post_id))
    return {k: r[k] for k in ("profile_complete", "missing_profile", "checks", "already_applied", "eligible")}


@router.post("/applications", status_code=201)
def apply(body: ApplicationIn, user: dict = Depends(CANDIDATE)):
    if not body.declaration:
        raise HTTPException(400, "Please confirm the declaration")
    with get_db() as db:
        post = open_post(db, body.post_id)
        r = _eligibility(db, user, post)
        if not r["profile_complete"]:
            raise HTTPException(400, "Complete your profile before applying. Missing: " + ", ".join(r["missing_profile"]))
        if r["already_applied"]:
            raise HTTPException(409, "You have already applied to this post")
        unmet = [c for c in r["checks"] if not c["ok"]]
        if unmet:
            raise HTTPException(400, "You are not eligible for this post: " + "; ".join(f"{c['label']} ({c['detail']})" for c in unmet))

        prof, form, docs = r["profile"], r["form"], r["docs"]
        cv = next((d for d in docs if d["doc_type"] == "cv"), None)
        cv_text = (profile_form.resume_text(form) + ("\n\n" + prof["cv_text"] if prof["cv_text"] else ""))[:60000]
        folder = storage.candidate_dir(post["advertisement_id"], post["id"], prof["id"])
        app_id = db.execute(
            """INSERT INTO applications (post_id, candidate_id, user_id, file_name, cv_text, form_data, referred_by, storage_dir)
               VALUES (?,?,?,?,?,?,?,?) RETURNING id""",
            (post["id"], prof["id"], user["id"], cv["file_name"] if cv else f"{form['name'] or 'Applicant'} - Application Form",
             cv_text, json.dumps(form), (body.referred_by or "").strip() or None, folder),
        ).fetchone()["id"]
        try:
            storage.ensure_dir(folder, with_candidate_folders=True)
            photo = next((d for d in docs if d["doc_type"] == "photo"), None)
            pdf = ndma_form.render(form, post["post_name"], post["ad_title"], storage.read(photo["file_path"]) if photo else None, f"#{app_id:05d}")
            _insert_doc(db, app_id, "ndma_form", "NDMA Application Form.pdf", storage.save(folder, "ndma_form", pdf, storage.MIME["pdf"], "ndma_form"),
                        storage.MIME["pdf"], len(pdf), "verified")
            for d in docs:  # snapshot of the profile documents as they are now
                kind = "cv" if d["doc_type"] == "cv" else "other"
                _insert_doc(db, app_id, d["doc_type"], d["file_name"], storage.copy(d["file_path"], d["mime"], folder, kind, d["doc_type"]), d["mime"], d["size"])
        except Exception:
            storage.delete_dir(folder)  # the database rolls back with the exception
            raise
    return {"id": app_id}


@router.get("/applications/mine")
def my_applications(user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        rows = db.execute(
            f"""SELECT a.id, a.post_id, a.file_name, a.status, a.created_at, a.updated_at, p.post_name AS title, ad.title AS ad_title,
                      (SELECT s.starts_at FROM interview_slots s WHERE s.application_id = a.id) AS interview_at
               {APP_JOIN} WHERE a.user_id = ? ORDER BY a.created_at DESC""",
            (user["id"],),
        ).fetchall()
    return [
        {**{k: r[k] for k in ("id", "post_id", "file_name", "created_at", "updated_at", "title", "ad_title", "interview_at")},
         "status": CANDIDATE_LABEL.get(r["status"], "Received"), "can_book": r["status"] == "interview",
         "closed": r["status"] in ("rejected", "hired")}
        for r in rows
    ]


@router.delete("/applications/mine/{app_id}")
def withdraw(app_id: int, user: dict = Depends(CANDIDATE)):
    with get_db() as db:
        row = db.execute("SELECT storage_dir FROM applications WHERE id = ? AND user_id = ?", (app_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "Application not found")
        db.execute("DELETE FROM applications WHERE id = ?", (app_id,))
    if row["storage_dir"]:
        storage.delete_dir(row["storage_dir"])
    return {"ok": True}


# ------------------------------------------------------------------ applications (HR / admin)
@router.get("/applications")
def list_applications(post_id: Optional[int] = None, advertisement_id: Optional[int] = None, with_text: bool = False,
                      user: dict = Depends(STAFF)):
    """All applications the user may see (oldest first). The CV text is large, so it is only included when with_text=true."""
    cols = """a.id, a.post_id, a.status, a.file_name, a.created_at, a.updated_at, a.referred_by, a.ai_score, a.screening_status,
              u.full_name, u.email, c.phone, c.cnic, p.post_name AS job_title, p.advertisement_id, ad.title AS ad_title,
              (SELECT COUNT(*) FROM application_documents d WHERE d.application_id = a.id AND d.doc_type NOT IN ('ndma_form','cv','photo')) AS doc_count,
              (SELECT COUNT(*) FROM application_documents d WHERE d.application_id = a.id AND d.status = 'pending' AND d.doc_type NOT IN ('ndma_form','cv','photo')) AS doc_pending,
              (SELECT s.starts_at FROM interview_slots s WHERE s.application_id = a.id) AS interview_at,
              a.eligibility, a.eligibility_note"""
    if with_text:
        cols += ", a.cv_text"
    cond, args = wing_condition(user)
    where, args = [cond], list(args)
    if post_id:
        where.append("a.post_id = ?")
        args.append(post_id)
    if advertisement_id:
        where.append("p.advertisement_id = ?")
        args.append(advertisement_id)
    sql = f"SELECT {cols} {APP_JOIN} WHERE {' AND '.join(where)} ORDER BY a.created_at, a.id"
    with get_db() as db:
        return [{**dict(r), "job_id": str(r["post_id"])} for r in db.execute(sql, tuple(args))]


@router.get("/applications/{app_id}")
def get_application(app_id: int, user: dict = Depends(STAFF)):
    with get_db() as db:
        check_application_access(db, user, app_id)
        row = db.execute(
            f"""SELECT a.id, a.post_id, a.file_name, a.cv_text, a.form_data, a.status, a.created_at, a.referred_by, a.ai_score,
                       a.screening_status, u.full_name, u.email, p.post_name AS job_title, ad.title AS ad_title {APP_JOIN} WHERE a.id = ?""",
            (app_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Application not found")
        photo, cv = _doc_of(db, app_id, "photo"), _doc_of(db, app_id, "cv")
    out = {**dict(row), "job_id": str(row["post_id"]), "has_cv_file": 1 if cv else 0, "cv_file_name": cv["file_name"] if cv else None}
    try:
        out["photo"] = storage.read_data_url(photo["file_path"], photo["mime"]) if photo else None
    except HTTPException:
        out["photo"] = None
    return out


@router.put("/applications/{app_id}/referrer")
def set_referrer(app_id: int, body: ReferrerIn, user: dict = Depends(STAFF)):
    """HR records or corrects who referred this applicant; stored on the application so every HR device sees it."""
    with get_db() as db:
        check_application_access(db, user, app_id)
        cur = db.execute("UPDATE applications SET referred_by = ? WHERE id = ?", (body.referred_by.strip() or None, app_id))
        if cur.rowcount == 0:
            raise HTTPException(404, "Application not found")
    return {"ok": True}


@router.get("/applications/{app_id}/cv-file")
def application_cv_file(app_id: int, user: dict = Depends(STAFF)):
    """The applicant's original CV file (large, so it is fetched only when HR opens the Original view)."""
    with get_db() as db:
        check_application_access(db, user, app_id)
        doc = _doc_of(db, app_id, "cv")
    if not doc:
        raise HTTPException(404, "The applicant did not attach a CV file")
    return {"file_name": doc["file_name"], "cv_file": storage.read_data_url(doc["file_path"], doc["mime"])}


@router.put("/applications/{app_id}/status")
def set_status(app_id: int, body: StatusIn, user: dict = Depends(STAFF)):
    if body.status not in STAGES:
        raise HTTPException(400, "Invalid status")
    with get_db() as db:
        check_application_access(db, user, app_id)
        row = db.execute("SELECT status FROM applications WHERE id = ?", (app_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Application not found")
        db.execute("UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?", (body.status, app_id))
    # notify only on a real change, after the update is committed
    sent = notifier.notify_stage(app_id, body.status) if row["status"] != body.status else None
    return {"ok": True, "notified": sent}


@router.put("/applications/{app_id}/score")
def set_score(app_id: int, body: ScoreIn, user: dict = Depends(STAFF)):
    """Save the CV screening result so every HR user sees the same score, export and statistics."""
    detail = json.dumps(body.detail) if body.detail is not None else None
    if detail and len(detail) > 60_000:
        raise HTTPException(413, "Score detail is too large")
    with get_db() as db:
        check_application_access(db, user, app_id)
        cur = db.execute(
            "UPDATE applications SET ai_score = ?, screening_status = ?, score_detail = COALESCE(?, score_detail) WHERE id = ?",
            (round(body.ai_score, 1), body.grade.strip() or "screened", detail, app_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(404, "Application not found")
    return {"ok": True}


class DegreeCheckIn(BaseModel):
    apply: bool = False
    jd: str = Field(default="", max_length=20000)  # a job description pasted in Check degrees, only to suggest subjects


@router.post("/posts/{post_id}/degree-check")
def degree_check(post_id: int, body: DegreeCheckIn, user: dict = Depends(STAFF)):
    """Compare every application of the post with the post's accepted degree subjects. apply=false only reports;
    apply=true marks the applications that do not match as not eligible (hidden from the lists; no message is sent) and
    clears the mark from those that match again. Applications HR marked eligible by hand are left as they are."""
    with get_db() as db:
        check_post_access(db, user, post_id)  # an Executive Director: only the posts of their own wing
        post = db.execute("SELECT criteria FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(404, "Post not found")
        crit = json.loads(post["criteria"] or "{}")
        subjects = crit.get("degreeSubjects") or []
        need = profile_form.EDU_LEVEL.get(crit.get("education") or "none", 0)
        rows = db.execute(
            f"SELECT a.id, a.status, a.form_data, a.eligibility, u.full_name, u.email {APP_JOIN} WHERE a.post_id = ? ORDER BY a.id",
            (post_id,),
        ).fetchall()
        forms = [profile_form.normalize(json.loads(r["form_data"] or "{}")) for r in rows]
        failing, cleared, kept = [], [], 0
        for r, form in zip(rows, forms):
            if r["eligibility"] == "override":
                kept += 1
                continue
            matching, degrees = profile_form.degree_subjects(form, subjects, need)
            if not subjects or matching:
                if r["eligibility"] == "not_eligible":
                    cleared.append(r["id"])
                continue
            note = "Degrees: " + "; ".join(degrees) if degrees else "No university degree in the application"
            failing.append({"id": r["id"], "full_name": r["full_name"], "email": r["email"], "status": r["status"], "note": note})
        if body.apply:
            for f in failing:
                db.execute("UPDATE applications SET eligibility = 'not_eligible', eligibility_note = ? WHERE id = ?", (f["note"], f["id"]))
            for app_id in cleared:
                db.execute("UPDATE applications SET eligibility = '', eligibility_note = '' WHERE id = ?", (app_id,))
    suggestions = {
        "jd": profile_form.jd_subjects(body.jd or crit.get("description") or ""),
        "applicants": [{"subject": s_, "count": n} for s_, n in profile_form.applicant_subjects(forms, need)],
        "common": profile_form.COMMON_SUBJECTS,
    }
    return {"subjects": subjects, "total": len(rows), "not_eligible": failing, "eligible": len(rows) - len(failing) - kept,
            "marked_eligible_by_hand": kept, "applied": body.apply, "suggestions": suggestions,
            "has_jd": bool(body.jd or crit.get("description"))}


@router.get("/posts/{post_id}/education-records")
def education_records(post_id: int, user: dict = Depends(STAFF)):
    """Return the submitted education fields and CV text for the post's education review tools."""
    with get_db() as db:
        check_post_access(db, user, post_id)
        rows = db.execute(
            f"SELECT a.id, a.form_data, u.full_name, u.email {APP_JOIN} WHERE a.post_id = ? ORDER BY a.id",
            (post_id,),
        ).fetchall()
    return [{"id": r["id"], "full_name": r["full_name"], "email": r["email"],
             "form_data": r["form_data"]} for r in rows]


class EligibilityIn(BaseModel):
    eligible: bool


@router.put("/applications/{app_id}/eligibility")
def set_eligibility(app_id: int, body: EligibilityIn, user: dict = Depends(STAFF)):
    """HR overrides the degree check for one application: eligible (kept on later checks) or not eligible."""
    with get_db() as db:
        check_application_access(db, user, app_id)
        cur = db.execute(
            "UPDATE applications SET eligibility = ?, eligibility_note = ? WHERE id = ?",
            ("override" if body.eligible else "not_eligible", f"Marked {'eligible' if body.eligible else 'not eligible'} by {user['full_name']}", app_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(404, "Application not found")
    return {"ok": True}


@router.get("/posts-all")
def all_posts(user: dict = Depends(STAFF)):
    """Every post the user may see with its scoring criteria and advertisement, so HR devices can score applications against it."""
    cond, args = wing_condition(user)
    with get_db() as db:
        rows = db.execute(
            f"""SELECT p.*, ad.title AS ad_title, ad.status AS ad_status, ad.announcement_date, ad.closing_date
               FROM posts p JOIN job_advertisements ad ON ad.id = p.advertisement_id WHERE {cond} ORDER BY ad.id, p.id""", args
        ).fetchall()
    out = []
    for r in rows:
        crit = json.loads(r["criteria"] or "{}")
        out.append({
            "id": str(r["id"]), "post_id": r["id"], "advertisement_id": r["advertisement_id"], "ad_title": r["ad_title"],
            "title": r["post_name"], "package_equivalent": r["package_equivalent"], "number_of_vacancies": r["number_of_vacancies"],
            "is_active": bool(r["is_active"]), "closing_date": r["closing_date"], "updated_at": r["updated_at"],
            "ad_status": effective_status({"status": r["ad_status"], "announcement_date": r["announcement_date"], "closing_date": r["closing_date"]}),
            "minExperience": crit.get("minExperience", 0), "required": crit.get("required", []), "nice": crit.get("nice", []),
            "education": crit.get("education", "none"), "keywords": crit.get("keywords", []), "description": crit.get("description", ""),
            "weights": crit.get("weights"), "universityCriteria": crit.get("universityCriteria"), "wing_id": r["wing_id"],
        })
    return out


# ------------------------------------------------------------------ statistics & export
@router.get("/stats")
def stats(user: dict = Depends(HR)):
    """Application counts per advertisement and post, by status, with average and best screening scores."""
    with get_db() as db:
        rows = db.execute(
            """SELECT ad.id AS ad_id, ad.title AS ad_title, p.id AS post_id, p.post_name, p.number_of_vacancies, a.status,
                      COUNT(a.id) AS n, AVG(a.ai_score) AS avg_score, MAX(a.ai_score) AS max_score,
                      SUM(CASE WHEN a.ai_score IS NULL AND a.id IS NOT NULL THEN 1 ELSE 0 END) AS unscored
               FROM posts p JOIN job_advertisements ad ON ad.id = p.advertisement_id
               LEFT JOIN applications a ON a.post_id = p.id
               GROUP BY ad.id, ad.title, p.id, p.post_name, p.number_of_vacancies, a.status ORDER BY ad.id, p.id"""
        ).fetchall()
    posts: dict[int, dict] = {}
    for r in rows:
        p = posts.setdefault(r["post_id"], {"advertisement_id": r["ad_id"], "ad_title": r["ad_title"], "post_id": r["post_id"],
                                            "post_name": r["post_name"], "vacancies": r["number_of_vacancies"], "total": 0,
                                            "by_status": {}, "unscored": 0, "_sum": 0.0, "_scored": 0, "max_score": None})
        if not r["status"]:
            continue
        p["total"] += r["n"]
        p["by_status"][r["status"]] = r["n"]
        p["unscored"] += r["unscored"] or 0
        scored = r["n"] - (r["unscored"] or 0)
        if scored and r["avg_score"] is not None:
            p["_sum"] += r["avg_score"] * scored
            p["_scored"] += scored
            p["max_score"] = max(p["max_score"] or 0, r["max_score"])
    out = []
    for p in posts.values():
        p["avg_score"] = round(p.pop("_sum") / p["_scored"], 1) if p["_scored"] else None
        p.pop("_scored")
        p["shortlisted"] = sum(p["by_status"].get(s, 0) for s in SHORTLIST_STAGES)
        out.append(p)
    return {"posts": out, "total": sum(p["total"] for p in out), "shortlisted": sum(p["shortlisted"] for p in out)}


@router.get("/export/shortlisted.xlsx")
def export_shortlisted(advertisement_id: Optional[int] = None, post_id: Optional[int] = None, all_stages: bool = False,
                       user: dict = Depends(STAFF)):
    """Excel workbook of shortlisted candidates (or every applicant with all_stages=true), best score first."""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    cond, args = wing_condition(user)
    where, args = [cond], list(args)
    if not all_stages:
        where.append(f"a.status IN ({','.join('?' * len(SHORTLIST_STAGES))})")
        args += SHORTLIST_STAGES
    if advertisement_id:
        where.append("p.advertisement_id = ?")
        args.append(advertisement_id)
    if post_id:
        where.append("a.post_id = ?")
        args.append(post_id)
    sql = f"""SELECT a.id, ad.title AS ad_title, p.post_name, c.name, u.email, c.phone, c.cnic, a.form_data, a.ai_score,
                     a.screening_status, a.status, a.referred_by, a.created_at {APP_JOIN}"""
    sql += f" WHERE {' AND '.join(where)} ORDER BY ad.id, p.id, a.ai_score DESC, a.id"
    with get_db() as db:
        rows = db.execute(sql, tuple(args)).fetchall()

    wb = Workbook()
    ws = wb.active
    ws.title = "Shortlisted" if not all_stages else "Applicants"
    head = ["Ref #", "Advertisement", "Post", "Candidate", "Father's name", "CNIC", "Email", "Phone", "Domicile",
            "Highest qualification", "AI score", "Screening", "Status", "Referred by", "Applied on"]
    ws.append(head)
    for r in rows:
        form = json.loads(r["form_data"] or "{}")
        quals = [q for q in form.get("qualifications") or [] if (q or {}).get("degree")]
        top = quals[0] if quals else {}
        ws.append([
            f"{r['id']:05d}", r["ad_title"], r["post_name"], r["name"], form.get("fatherName", ""), r["cnic"] or form.get("cnic", ""),
            r["email"], r["phone"], form.get("domicile", ""),
            " ".join(x for x in (top.get("degree", ""), top.get("specialization", "")) if x),
            r["ai_score"], r["screening_status"], CANDIDATE_LABEL.get(r["status"], r["status"]).replace("Received", "New"),
            r["referred_by"] or "", (r["created_at"] or "")[:10],
        ])
    bold = Font(bold=True, color="FFFFFF")
    fill = PatternFill("solid", fgColor="0F2A4A")
    for cell in ws[1]:
        cell.font, cell.fill, cell.alignment = bold, fill, Alignment(vertical="center")
    for i, h in enumerate(head, 1):
        width = max([len(str(h))] + [len(str(c.value or "")) for c in ws[get_column_letter(i)][1:200]])
        ws.column_dimensions[get_column_letter(i)].width = min(45, width + 2)
    ws.freeze_panes = "A2"
    buf = BytesIO()
    wb.save(buf)
    name = "shortlisted_candidates.xlsx" if not all_stages else "applicants.xlsx"
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})
