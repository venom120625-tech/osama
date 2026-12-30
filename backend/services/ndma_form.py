"""Server-side PDF of the NDMA application form, saved in the candidate's NDMA_Form folder on submission."""
import base64
from datetime import date
from io import BytesIO
from typing import Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

_styles = getSampleStyleSheet()
_body = ParagraphStyle("body", parent=_styles["Normal"], fontSize=9, leading=12)
_label = ParagraphStyle("label", parent=_body, fontName="Helvetica-Bold")
_head = ParagraphStyle("head", parent=_body, fontName="Helvetica-Bold", fontSize=10, spaceBefore=6, spaceAfter=3)
_title = ParagraphStyle("title", parent=_body, fontName="Helvetica-Bold", fontSize=12, alignment=1, leading=15)


def _p(text, style=_body) -> Paragraph:
    from xml.sax.saxutils import escape
    return Paragraph(escape(str(text or "")).replace("\n", "<br/>"), style)


def _fmt_date(iso: str) -> str:
    try:
        y, m, d = iso.split("-")
        return f"{d}/{m}/{y}"
    except ValueError:
        return iso or ""


def _age(iso: str) -> str:
    try:
        b = date.fromisoformat(iso)
    except ValueError:
        return ""
    t = date.today()
    return str(t.year - b.year - ((t.month, t.day) < (b.month, b.day)))


_GRID = TableStyle([
    ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("LEFTPADDING", (0, 0), (-1, -1), 4),
    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
])


def render(form: dict, post_name: str, ad_title: str, photo: Optional[bytes] = None, reference: str = "") -> bytes:
    from services.profile_form import date_range, normalize

    f = normalize(form or {})
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=12 * mm, bottomMargin=12 * mm,
                            title=f"NDMA Application - {f.get('name', '')}")
    width = A4[0] - 30 * mm
    story = []

    head = [_p("NATIONAL DISASTER MANAGEMENT AUTHORITY", _title), _p("APPLICATION FORM", _title),
            Spacer(1, 4), _p(f"Advertisement: {ad_title}", _body), _p(f"Post applied for: {post_name}", _label)]
    if reference:
        head.append(_p(f"Application reference: {reference}", _body))
    pic = ""
    if photo:
        try:
            pic = Image(BytesIO(photo), width=30 * mm, height=38 * mm)
        except Exception:
            pic = ""
    story.append(Table([[head, pic]], colWidths=[width - 34 * mm, 34 * mm], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")])))
    story.append(Spacer(1, 6))

    story.append(_p("Personal Information", _head))
    pairs = [
        ("Name", f.get("name")), ("Father's Name", f.get("fatherName")),
        ("Gender", f.get("gender")),
        ("Date of Birth", f"{_fmt_date(f.get('dob', ''))} (age {_age(f.get('dob', ''))})" if f.get("dob") else ""),
        ("Domicile", f.get("domicile")), ("CNIC No", f.get("cnic")),
        ("Contact No", f.get("contact")), ("E-mail", f.get("email")),
        ("Religion", f.get("religion")), ("Blood Group", f.get("bloodGroup")),
        ("Emergency Contact", f.get("emergencyContact")), ("Marital Status", f.get("maritalStatus")),
        ("Permanent Address", f.get("permanentAddress")), ("Present Address", f.get("presentAddress")),
    ]
    rows = [[_p(pairs[i][0], _label), _p(pairs[i][1]), _p(pairs[i + 1][0], _label), _p(pairs[i + 1][1])] for i in range(0, len(pairs), 2)]
    story.append(Table(rows, colWidths=[28 * mm, width / 2 - 28 * mm, 30 * mm, width / 2 - 30 * mm], style=_GRID))

    story.append(_p("Academic Qualification", _head))
    q_rows = [[_p(h, _label) for h in ("Degree / Certificate", "Specialization", "Board / University", "Passing Year")]]
    for q in f.get("qualifications") or []:
        if not isinstance(q, dict):
            continue
        if any((q or {}).get(k) for k in ("degree", "specialization", "board", "year")):
            q_rows.append([_p(q.get("degree")), _p(q.get("specialization")), _p(q.get("board")), _p(q.get("year"))])
    if len(q_rows) == 1:
        q_rows.append([_p("—")] * 4)
    story.append(Table(q_rows, colWidths=[width * 0.32, width * 0.24, width * 0.3, width * 0.14], style=_GRID))

    story.append(_p("Details of Relevant Experience", _head))
    e_rows = [[_p(h, _label) for h in ("Job Title", "Organization", "Duties", "Period")]]
    for e in f.get("experience") or []:
        if any(e.get(k) for k in ("jobTitle", "organization", "duties", "fromYear")):
            e_rows.append([_p(e.get("jobTitle")), _p(e.get("organization")), _p(e.get("duties")), _p(date_range(e))])
    if len(e_rows) == 1:
        e_rows.append([_p("—")] * 4)
    story.append(Table(e_rows, colWidths=[width * 0.22, width * 0.22, width * 0.34, width * 0.22], style=_GRID))

    story.append(_p("Communications / Technical Skills", _head))
    skills = f.get("skills") or []
    story.append(Table([[_p("\n".join(s for s in skills if s) or "—")]], colWidths=[width], style=_GRID))

    story.append(Spacer(1, 10))
    story.append(_p("I confirm that all information provided in this application is true, complete, and supported by my documents.", _body))
    story.append(Spacer(1, 8))
    story.append(Table([[_p("Signature of Applicant:", _label), _p(f.get("signature")), _p("Date:", _label), _p(date.today().strftime("%d/%m/%Y"))]],
                       colWidths=[35 * mm, width - 35 * mm - 45 * mm, 12 * mm, 33 * mm]))
    doc.build(story)
    return buf.getvalue()


def render_data_url(*args, **kwargs) -> str:
    return "data:application/pdf;base64," + base64.b64encode(render(*args, **kwargs)).decode()
