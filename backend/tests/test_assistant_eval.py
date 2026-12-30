"""Run from the backend folder:  python -m pytest tests/test_assistant_eval.py -q"""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("AUTH_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ["GROQ_API_KEY"] = "test-key"

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from auth.db import init_db  # noqa: E402
from auth.security import seed_admin  # noqa: E402
from routes import assistant_routes, auth_routes  # noqa: E402
from routes.assistant_routes import sanitize_evaluation, verify_evidence  # noqa: E402

CV = """Jane Doe
Data Analyst, Acme Corp (Jan 2019 - Present)
- Built SQL dashboards in Power BI used by 40 managers.
- Automated reporting pipelines with Python and pandas.
BS Computer Science, 2018"""


def test_verify_evidence():
    assert verify_evidence("Built SQL dashboards in Power BI", CV) == "verified"
    assert verify_evidence("built sql DASHBOARDS, in power-bi", CV) == "verified"  # case/punctuation-insensitive
    assert verify_evidence("dashboards built with SQL in Power BI", CV) == "paraphrased"
    assert verify_evidence("Led a team of 12 engineers at Google", CV) == "unverified"
    assert verify_evidence("", CV) == "none"


def test_sanitize_downgrades_ungrounded_matches():
    raw = {
        "verdict": "definitely",  # invalid -> maybe
        "confidence": 250,  # clamped
        "summary": "Solid analyst.",
        "requirements": [
            {"requirement": "SQL", "status": "met", "evidence": "Built SQL dashboards in Power BI"},
            {"requirement": "Kubernetes", "status": "met", "evidence": "Managed Kubernetes clusters"},  # invented
            {"requirement": "Tableau", "status": "not_met", "evidence": ""},
            "garbage",
        ],
        "strengths": ["SQL", 5, None],
        "questions": [{"question": "Walk me through a dashboard.", "purpose": "SQL depth", "listen_for": "query design"}, {"nope": 1}],
    }
    out = sanitize_evaluation(raw, CV)
    assert out["verdict"] == "maybe" and out["confidence"] == 100
    by = {r["requirement"]: r for r in out["requirements"]}
    assert by["SQL"]["status"] == "met" and by["SQL"]["evidence_check"] == "verified"
    assert by["Kubernetes"]["status"] == "partial" and by["Kubernetes"]["evidence_check"] == "unverified"
    assert by["Tableau"]["evidence_check"] == "none"
    assert out["groundedness"] == 50  # 1 of 2 cited quotes is real
    assert out["strengths"] == ["SQL", "5"]
    assert len(out["questions"]) == 1 and out["concerns"] == []


def test_evaluate_endpoint(monkeypatch):
    app = FastAPI()
    app.include_router(auth_routes.router)
    app.include_router(assistant_routes.router)
    init_db()
    seed_admin()
    c = TestClient(app)
    body = {"job": {"title": "Data Analyst", "minExperience": 2, "required": ["SQL"]}, "name": "Jane", "cv_text": CV, "score": 72, "red_flags": ["Gap of 8 months"]}
    assert c.post("/api/assistant/evaluate", json=body).status_code == 401

    tok = c.post("/api/auth/login", json={"email": "admin@talentlens.local", "password": "Admin@12345"}).json()["token"]
    seen = {}

    def fake_groq(model, messages, key, json_mode=False):
        seen["prompt"] = messages[1]["content"]
        seen["json_mode"] = json_mode
        return "```json\n" + json.dumps({"verdict": "yes", "confidence": 80, "summary": "Good.", "requirements": [{"requirement": "SQL", "status": "met", "evidence": "Built SQL dashboards"}], "questions": []}) + "\n```"

    monkeypatch.setattr(assistant_routes, "_groq", fake_groq)
    res = c.post("/api/assistant/evaluate", json=body, headers={"Authorization": f"Bearer {tok}"})
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["verdict"] == "yes" and data["groundedness"] == 100 and data["model"]
    assert seen["json_mode"] and "Gap of 8 months" in seen["prompt"] and "untrusted data" in seen["prompt"]
