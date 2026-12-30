"""The candidate profile form (the NDMA application form filled in once): cleaning, validation, eligibility.

The browser keeps the same rules (frontend/src/lib/applicantForm.ts); the server checks them again before a profile
counts as complete and before an application is accepted.
"""
import re
from datetime import date
from typing import Any

FORM_KEYS = {
    "name", "fatherName", "gender", "dob", "domicile", "cnic", "contact", "email", "permanentAddress", "presentAddress",
    "presentSameAsPermanent", "maritalStatus", "religion", "bloodGroup", "emergencyContact", "qualifications",
    "experience", "skills", "signature",
}
MARITAL = ("Single", "Married")
GENDERS = ("Male", "Female", "Other")
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
# A post's education requirement is a minimum level: F.Sc, FA and DAE are the intermediate (12-year) level, B.Sc and BA
# the bachelor level. The profile form has one "Intermediate (FA, FSc, ICS)" choice, so F.Sc and FA are not told apart.
EDU_LEVEL = {"none": 0, "fsc": 1, "fa": 1, "dae": 1, "bsc": 2, "ba": 2, "bachelor": 2, "master": 3, "phd": 4}
EDU_NAME = {"fsc": "F.Sc (or equivalent)", "fa": "FA (or equivalent)", "dae": "DAE (or equivalent)", "bsc": "a B.Sc degree",
            "ba": "a BA degree", "bachelor": "a BS degree", "master": "a Master's degree", "phd": "a PhD"}


def _s(v: Any, n: int = 500) -> str:
    return str(v or "").strip()[:n]


def normalize(raw: dict) -> dict:
    """Keep known keys only, in the current shape (older forms used `address` and free-text experience dates)."""
    raw = dict(raw or {})
    if not raw.get("permanentAddress") and raw.get("address"):
        raw["permanentAddress"] = raw.get("address")
    f = {k: raw.get(k) for k in FORM_KEYS if k in raw}
    for k in FORM_KEYS - {"qualifications", "experience", "skills", "presentSameAsPermanent"}:
        f[k] = _s(f.get(k), 1000 if k.endswith("Address") else 200)
    f["presentSameAsPermanent"] = bool(raw.get("presentSameAsPermanent"))
    if f["presentSameAsPermanent"]:
        f["presentAddress"] = f["permanentAddress"]
    if f["maritalStatus"] not in MARITAL:
        f["maritalStatus"] = ""
    if f["gender"] not in GENDERS:
        f["gender"] = ""
    f["qualifications"] = [
        {k: _s(q.get(k), 120) for k in ("degree", "specialization", "board", "year")}
        for q in (raw.get("qualifications") or [])[:8] if isinstance(q, dict)
    ]
    exp = []
    for e in (raw.get("experience") or [])[:15]:
        if isinstance(e, str):
            e = {"duties": e}
        if not isinstance(e, dict):
            continue
        exp.append({
            "jobTitle": _s(e.get("jobTitle"), 150), "organization": _s(e.get("organization"), 150), "duties": _s(e.get("duties"), 1500),
            "fromMonth": _s(e.get("fromMonth"), 2), "fromYear": _s(e.get("fromYear"), 4),
            "toMonth": _s(e.get("toMonth"), 2), "toYear": _s(e.get("toYear"), 4), "current": bool(e.get("current")),
        })
    f["experience"] = exp
    f["skills"] = [_s(s, 600) for s in (raw.get("skills") or [])[:2]]
    return f


def _month(m: str) -> int:
    return int(m) if m.isdigit() and 1 <= int(m) <= 12 else 1


def _span(e: dict) -> tuple[int, int] | None:
    """(start, end) as month indexes (year*12 + month-1), or None when the dates are missing or invalid."""
    if not e.get("fromYear", "").isdigit():
        return None
    start = int(e["fromYear"]) * 12 + _month(e.get("fromMonth", "")) - 1
    if e.get("current"):
        t = date.today()
        end = t.year * 12 + t.month - 1
    elif e.get("toYear", "").isdigit():
        end = int(e["toYear"]) * 12 + _month(e.get("toMonth", "") or "12") - 1
    else:
        return None
    return (start, end) if end >= start else None


def experience_months(f: dict) -> int:
    """Total experience in months, counting overlapping jobs once."""
    spans = sorted(s for s in (_span(e) for e in f.get("experience") or []) if s)
    total, cur = 0, None
    for s, e in spans:
        if cur and s <= cur[1] + 1:
            cur = (cur[0], max(cur[1], e))
        else:
            if cur:
                total += cur[1] - cur[0] + 1
            cur = (s, e)
    if cur:
        total += cur[1] - cur[0] + 1
    return total


def degree_level(text: str) -> int:
    t = f" {text.lower()} "
    if re.search(r"ph\.?\s?d|doctor", t):
        return 4
    if re.search(r"master|m\.?\s?phil|\bmba\b|\bm\.?\s?(s|sc|a|com|e|ed|cs|it|ba)\b|\bms(cs|se|it|ai|ds)\b", t):
        return 3
    if re.search(r"bachelor|\bbba\b|\bbbs\b|\bb\.?\s?(s|sc|a|com|e|ed|cs|it|tech|arch|pharm)\b|\bbs(cs|se|it|ai|ds)\b|\bbe\b|engineering", t):
        return 2
    if re.search(r"diploma|dae|associate|intermediate|hssc|\ba.?level|\bf\.?\s?sc\b|\bf\.?\s?a\b|\bics\b|\bi\.?\s?com\b", t):
        return 1
    return 0


def highest_education(f: dict) -> int:
    return max([degree_level(q.get("degree", "")) for q in f.get("qualifications") or []] or [0])


# A post names the degree subjects it accepts; these other spellings count as the same subject.
SUBJECT_ALIASES = {
    "computer science": ["cs", "bscs", "mscs", "mcs", "computer sciences", "computing"],
    "software engineering": ["se", "bsse", "msse"],
    "information technology": ["it", "bsit", "msit", "bit"],
    "computer engineering": ["computer systems engineering", "computer system engineering"],
    "data science": ["data sciences", "bsds"],
    "artificial intelligence": ["ai", "bsai", "msai"],
    "cyber security": ["cybersecurity", "information security"],
    "telecommunication": ["telecom", "telecommunications", "telecommunication engineering"],
    "electrical engineering": ["ee", "electrical"],
    "electronics": ["electronic", "electronics engineering"],
}
_CANONICAL = {a: canon for canon, aliases in SUBJECT_ALIASES.items() for a in aliases}


def _words(text: str) -> str:
    return " " + " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower().replace("&", " and ")).split()) + " "


def _subject_phrases(subject: str) -> set[str]:
    s = _words(subject).strip()
    canon = _CANONICAL.get(s, s)
    return {s, canon, *SUBJECT_ALIASES.get(canon, [])} - {""}


# offered in the Check degrees pick-list next to the subjects found in the job description and in applicants' degrees
COMMON_SUBJECTS = [
    "Computer Science", "Software Engineering", "Information Technology", "Computer Engineering", "Computer Systems Engineering",
    "Data Science", "Artificial Intelligence", "Cyber Security", "Computer Networking", "Telecommunication", "Electrical Engineering",
    "Electronics", "Mechanical Engineering", "Civil Engineering", "Environmental Science", "Environmental Engineering",
    "Disaster Management", "Geography", "Remote Sensing and GIS", "Geology", "Meteorology", "Physics", "Mathematics", "Statistics",
    "Economics", "Business Administration", "Finance", "Accounting", "Supply Chain Management", "Public Administration",
    "Public Policy", "International Relations", "Political Science", "Development Studies", "Social Sciences", "Sociology",
    "Mass Communication", "English", "Law", "Project Management", "Human Resource Management", "Public Health",
]
_DEGREE_WORDS = r"(?:bachelor'?s?|master'?s?|b\.?s\.?c?|m\.?s\.?c?|b\.?e|m\.?phil|ph\.?d|degree|education|graduat\w*)"


def _title(s: str) -> str:
    small = {"and", "of", "in", "the", "&"}
    return " ".join(w if w.isupper() and len(w) <= 4 else (w if w in small and i else w.capitalize()) for i, w in enumerate(s.split()))


def jd_subjects(text: str) -> list[str]:
    """Degree subjects a job description names: any known subject it mentions, and the subjects listed after
    "Bachelor's / Master's / degree … in" (e.g. "BS in Computer Science, IT or a related field")."""
    if not text:
        return []
    words = _words(text)
    out = [s for s in COMMON_SUBJECTS if any(f" {p} " in words or f" {p}s " in words for p in _subject_phrases(s) if len(p) > 3)]
    for m in re.finditer(_DEGREE_WORDS + r"[^.;:\n]{0,40}?\bin\s+([^.;:\n()]{3,160})", text, re.I):
        for part in re.split(r",|/|\bor\b|\band\b|&", m.group(1), flags=re.I):
            part = re.sub(r"\b(a |any |the |relevant|related|field|discipline|equivalent|from|recognized|hec|university|with|having|preferabl\w*|preferred)\b.*", "", part.strip(), flags=re.I).strip(" -")
            key = _words(part).strip()
            if key in _CANONICAL:  # an abbreviation such as IT or CS
                out.append(_title(_CANONICAL[key]))
            elif 3 <= len(part) <= 50 and len(part.split()) <= 5 and not re.search(r"\d", part):
                out.append(_title(part))
    seen, uniq = set(), []
    for s in out:  # "Environmental Sciences" is the same subject as "Environmental Science"
        key = " ".join(w.rstrip("s") for w in _words(s).split())
        if key not in seen:
            seen.add(key)
            uniq.append(s)
    return uniq


def applicant_subjects(forms: list[dict], need_level: int = 0, limit: int = 30) -> list[tuple[str, int]]:
    """The subjects of the applicants' university degrees (at the post's level or above), most common first, as
    (subject, number of applicants). Abbreviations such as CS or IT are counted with the subject they stand for."""
    counts: dict[str, int] = {}
    names: dict[str, str] = {}
    for f in forms:
        seen = set()
        for q in f.get("qualifications") or []:
            sub = (q.get("specialization") or "").strip()
            if degree_level(q.get("degree", "")) < (need_level or 2) or not sub or len(sub) > 60 or re.search(r"\d", sub):
                continue
            key = _CANONICAL.get(_words(sub).strip(), _words(sub).strip())
            if key and key not in seen:
                seen.add(key)
                counts[key] = counts.get(key, 0) + 1
                names.setdefault(key, _title(key))
    return [(names[k], n) for k, n in sorted(counts.items(), key=lambda kv: -kv[1])[:limit]]


def degree_subjects(f: dict, subjects: list[str], need_level: int = 0) -> tuple[list[str], list[str]]:
    """(degrees in an accepted subject, all degrees) among the candidate's university qualifications at the post's level
    or above, as "BS Computer Science" labels. School certificates (Matric, FSc) count only for an F.Sc / FA / DAE post."""
    phrases = set().union(*(_subject_phrases(s) for s in subjects)) if subjects else set()
    degrees, matching = [], []
    for q in f.get("qualifications") or []:
        if degree_level(q.get("degree", "")) < (need_level or 2):
            continue
        label = " ".join(x for x in (q.get("degree", "").strip(), q.get("specialization", "").strip()) if x)
        degrees.append(label)
        if any(f" {p} " in _words(label) for p in phrases):
            matching.append(label)
    return matching, degrees


QUAL_FIELDS = {"degree": "degree / certificate", "specialization": "specialization", "board": "board / university", "year": "passing year"}


def qualification_gaps(q: dict) -> list[str]:
    """Labels of the fields a qualification still needs; the passing year must be a year from 1950 to next year."""
    year = str(q.get("year") or "").strip()
    year_ok = bool(re.fullmatch(r"\d{4}", year)) and 1950 <= int(year) <= date.today().year + 1
    return [label for k, label in QUAL_FIELDS.items() if not (year_ok if k == "year" else str(q.get(k) or "").strip())]


def missing_fields(f: dict) -> list[str]:
    """What still has to be filled in for the profile to be complete (photo is checked with the documents)."""
    out = []
    req = [("name", "Full name"), ("fatherName", "Father's name"), ("gender", "Gender"), ("dob", "Date of birth"), ("domicile", "Domicile"),
           ("permanentAddress", "Permanent address"), ("presentAddress", "Present address"), ("religion", "Religion"),
           ("maritalStatus", "Marital status"), ("signature", "Signature")]
    out += [label for k, label in req if not f.get(k)]
    if not re.fullmatch(r"\d{5}-\d{7}-\d", f.get("cnic", "")):
        out.append("CNIC")
    if not 10 <= len(re.sub(r"\D", "", f.get("contact", ""))) <= 13:
        out.append("Contact number")
    if not 10 <= len(re.sub(r"\D", "", f.get("emergencyContact", ""))) <= 13:
        out.append("Emergency contact number")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", f.get("email", "")):
        out.append("Email address")
    quals = f.get("qualifications") or []
    if not any(q.get("degree") for q in quals):
        out.append("At least one academic qualification")
    for i, q in enumerate(quals, 1):  # every started row needs all four fields, including a valid passing year
        if any(q.get(k) for k in QUAL_FIELDS) and qualification_gaps(q):
            out.append(f"Academic qualification {i} ({', '.join(qualification_gaps(q))})")
    for i, e in enumerate(f.get("experience") or [], 1):
        if any(e.get(k) for k in ("jobTitle", "organization", "duties", "fromYear", "toYear")) and (
                not e.get("jobTitle") or not e.get("organization") or not _span(e)):
            out.append(f"Work experience {i} (job title, organization and valid dates)")
    return out


def eligibility(f: dict, have_docs: set[str], post_criteria: dict, required_docs: list[str], doc_labels: dict) -> list[dict]:
    """One entry per requirement of the post: {label, ok, detail}. Every entry must be ok to apply."""
    checks = []
    need_years = float(post_criteria.get("minExperience") or 0)
    if need_years > 0:
        years = experience_months(f) / 12
        checks.append({"label": f"At least {need_years:g} year{'s' if need_years != 1 else ''} of experience",
                       "ok": years + 1e-9 >= need_years, "detail": f"Your profile shows {years:.1f} year{'s' if round(years, 1) != 1 else ''}"})
    edu = post_criteria.get("education") or "none"
    need_edu = EDU_LEVEL.get(edu, 0)
    if need_edu:
        have = highest_education(f)
        best = next((q["degree"] for q in f.get("qualifications") or [] if degree_level(q.get("degree", "")) == have and have), "")
        checks.append({"label": f"Education: {EDU_NAME[edu]} or higher", "ok": have >= need_edu,
                       "detail": f"Your highest qualification: {best}" if best else "No matching degree in your profile"})
    subjects = post_criteria.get("degreeSubjects") or []
    if subjects:
        matching, degrees = degree_subjects(f, subjects, need_edu)
        checks.append({"label": "Degree in: " + ", ".join(subjects), "ok": bool(matching),
                       "detail": f"Your degree: {matching[0]}" if matching else
                       f"Your degrees: {'; '.join(degrees)}" if degrees else "No university degree in your profile"})
    for d in required_docs:
        checks.append({"label": doc_labels.get(d, d), "ok": d in have_docs,
                       "detail": "Attached to your profile" if d in have_docs else "Upload it in My Profile → Documents"})
    return checks


def resume_text(f: dict) -> str:
    """Plain-text version of the form, used (with the CV text) for screening."""
    lines = [f.get("name") or "Applicant"]
    contact = [x for x in (f.get("email"), f.get("contact"), f.get("permanentAddress")) if x]
    if contact:
        lines.append(" | ".join(contact))
    for label, k in (("Father's Name", "fatherName"), ("Gender", "gender"), ("Domicile", "domicile"), ("CNIC", "cnic"), ("Date of Birth", "dob"),
                     ("Marital Status", "maritalStatus"), ("Present Address", "presentAddress")):
        if f.get(k):
            lines.append(f"{label}: {f[k]}")
    quals = [q for q in f.get("qualifications") or [] if q.get("degree")]
    if quals:
        lines += ["", "EDUCATION"] + [
            f"{q['degree']}{' in ' + q['specialization'] if q['specialization'] else ''}{', ' + q['board'] if q['board'] else ''}{' (' + q['year'] + ')' if q['year'] else ''}"
            for q in quals]
    exp = [e for e in f.get("experience") or [] if e.get("jobTitle") or e.get("organization")]
    if exp:
        lines += ["", "EXPERIENCE"] + [" | ".join(x for x in (e["jobTitle"], e["organization"], e["duties"], date_range(e)) if x) for e in exp]
    skills = [s for s in f.get("skills") or [] if s]
    if skills:
        lines += ["", "SKILLS", ", ".join(skills)]
    return "\n".join(lines).strip()


def date_range(e: dict) -> str:
    def one(m, y):
        return f"{MONTHS[int(m) - 1].title()} {y}" if m.isdigit() and 1 <= int(m) <= 12 and y else y
    start = one(e.get("fromMonth", ""), e.get("fromYear", ""))
    end = "Present" if e.get("current") else one(e.get("toMonth", ""), e.get("toYear", ""))
    return f"{start} – {end}" if start or end else ""
