"""Shared test helpers: a complete candidate profile, and applying from it."""
PDF = "data:application/pdf;base64," + "JVBERi0xLjQK" * 10  # "%PDF-1.4\n" repeated
JPEG = "data:image/jpeg;base64," + "/9j/4AAQSkZJRgABAQ" * 20  # starts with the JPEG magic bytes


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def full_form(**over) -> dict:
    """A profile form that passes every check: MS degree, about 8 years of experience (Jan 2018 to now)."""
    form = {
        "name": "Test Applicant", "fatherName": "Father Name", "gender": "Male", "dob": "1994-03-10", "domicile": "Punjab", "cnic": "35202-1234567-1",
        "contact": "0300-1234567", "email": "applicant@x.com", "permanentAddress": "House 1, Street 2, Lahore",
        "presentSameAsPermanent": True, "presentAddress": "", "maritalStatus": "Single", "religion": "Islam", "bloodGroup": "B+",
        "emergencyContact": "0312-7654321",
        "qualifications": [{"degree": "MS", "specialization": "GIS", "board": "NUST", "year": "2017"}],
        "experience": [{"jobTitle": "GIS Analyst", "organization": "SUPARCO", "duties": "Flood mapping", "fromMonth": "01", "fromYear": "2018",
                        "toMonth": "", "toYear": "", "current": True}],
        "skills": ["GIS, ArcGIS, Python", ""], "signature": "Test Applicant",
    }
    form.update(over)
    return form


def complete_profile(c, tok, form=None, docs=("cnic", "degree", "experience"), cv=None, photo=True):
    """Fill in the profile and upload the photo / documents; returns the profile payload."""
    res = c.put("/api/profile", headers=h(tok), json={"form": form or full_form()})
    assert res.status_code == 200, res.text
    if photo:
        assert c.post("/api/profile/documents", headers=h(tok), json={"doc_type": "photo", "file_name": "photo.jpg", "data": JPEG}).status_code == 201
    for d in docs:
        assert c.post("/api/profile/documents", headers=h(tok), json={"doc_type": d, "file_name": f"{d}.pdf", "data": PDF}).status_code == 201
    if cv:
        r = c.post("/api/profile/documents", headers=h(tok), json={"doc_type": "cv", "file_name": cv, "data": PDF,
                                                                   "cv_text": "GIS analyst with remote sensing, ArcGIS and Python experience."})
        assert r.status_code == 201, r.text
    return c.get("/api/profile", headers=h(tok)).json()


def apply(c, tok, post_id, **kw):
    return c.post("/api/portal/applications", headers=h(tok), json={"post_id": post_id, "declaration": True, **kw})
