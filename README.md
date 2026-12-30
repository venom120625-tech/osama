# NDMA HR Screening Dashboard (TalentLens)

[![Python](https://img.shields.io/badge/Python_3.11-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React_18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

An AI-assisted applicant tracking system for hiring teams. HR staff publish jobs, applicants apply through a
self-service portal, and every CV is parsed, scored against the job, checked for red flags, and optionally audited
by an LLM that must back each claim with a verifiable quote from the CV.

---

## Contents
1. [Features](#features)
2. [AI Deep Evaluation](#ai-deep-evaluation)
3. [Candidate communication](#candidate-communication)
4. [How scoring works](#how-scoring-works)
5. [Architecture](#architecture)
6. [Getting started](#getting-started)
7. [Configuration](#configuration)
8. [API reference](#api-reference)
9. [Testing](#testing)
10. [Project structure](#project-structure)
11. [Roadmap](#roadmap)

---

## Features

### For HR and admins
- **Jobs and job setup:** Define required and nice-to-have skills, minimum experience, education level and keywords, or start from a preset template. Changing a job re-scores all of its candidates immediately.
- **CV upload:** Upload single or bulk PDF, DOCX or TXT files. They are parsed in the browser (pdf.js and mammoth) into name, contact details, CNIC, date of birth, dated work history, education, certifications, projects, skills and quantified achievements. Duplicates are detected by email or phone number.
- **Explainable scoring:** Each candidate gets a 0–100 score across six weighted criteria, with matched, related and missing skills, strengths and watch-outs. The weightage follows the post (Assistant Manager posts are not scored on experience), and HR can edit any criterion's weightage or score for one CV or for many selected CVs at once.
- **AI Deep Evaluation (new):** See [below](#ai-deep-evaluation).
- **Automatic red-flag checks (new):** Employment gaps, overlapping roles, job-hopping, stated years of experience that the dated roles don't support, and missing contact details. These checks run offline with no AI involved.
- **Pipeline:** Stages are New → Shortlisted → Interview → Offer → Hired, plus Hold and Rejected. Stage changes are sent back to the applicant portal, so candidates see their real status.
- **Automatic candidate messages (new):** Each stage change sends the matching message template to the candidate by portal inbox, email and SMS. HR can edit the templates.
- **Interview scheduling (new):** HR creates batches of interview slots, and candidates at the interview stage book, reschedule or cancel them.
- **Document verification (new):** Candidates upload CNIC, degree and experience letters. HR marks each one verified, or rejects it with a reason and asks for a re-upload.
- **Candidates, shortlist and ranking:** Filter, compare 2–3 candidates side by side, rate interviews (technical, communication, culture) and keep recruiter notes.
- **AI Assistant:** Chat about the current applicant pool ("rank the top 5", "who is missing critical skills?"). Answers link to candidate profiles, and you can attach files and use voice input.
- **Documents:** Formatted CV preview, the original uploaded file (PDF or DOCX), the NDMA application form, Performance Evaluation Reports, and Print/Word export.
- **Hiring overview and evaluation dashboards**, plus CSV export.
- **User management (admin):** Create HR accounts and manage users.

### For applicants
- Register and sign in, browse open jobs, apply with a CV, application form and photo, track application status, and withdraw an application.
- **Messages inbox** with an unread badge for every update from HR.
- **Book, reschedule or cancel an interview slot** once invited.
- **Upload supporting documents** and see whether each was verified or needs re-uploading.

### Platform
- JWT authentication with admin, HR and candidate roles, PBKDF2 password hashing and login throttling.
- PostgreSQL in production and SQLite for quick local development.
- Self-hosted on a VM: the built React frontend plus the FastAPI backend (`backend/app.py`).

---

## AI Deep Evaluation

Open any candidate and click **Run evaluation** in the *AI deep evaluation* panel. The backend sends the job and the
CV to the LLM and returns:

| Output | What it gives you |
| :--- | :--- |
| **Verdict + confidence** | `Strong hire signal`, `Advance`, `Borderline` or `Not a fit`, with the model's confidence |
| **Requirement evidence** | Each requirement marked met, partial or not met, with a quote from the CV |
| **Evidence grounding** | Each quote is checked against the CV on the server: **verified** (appears word for word), **paraphrased**, or **not in CV** (hallucinated, shown struck through). A "met" backed only by unverifiable evidence is automatically downgraded to "partial". |
| **Groundedness score** | Share of the AI's quotes that were found verbatim in the CV |
| **Strengths / concerns** | Up to five of each |
| **Tailored interview questions** | 4–6 questions that target this candidate's gaps and the detected red flags, each with *what it probes* and *what a strong answer contains*. They can be copied or saved to recruiter notes with one click. |

**Safeguards**
- CV text is treated as untrusted data. The prompt tells the model to ignore instructions embedded in a CV and to treat text that addresses the AI as a concern.
- The model is told to ignore protected characteristics such as name, gender, age, religion, origin and photo.
- Results are saved with the candidate and marked **stale** when the job requirements change afterwards.
- The verdict is shown as a badge on candidate cards and passed to the AI Assistant, so you can ask things like "which advanced candidates have concerns?".
- Evaluations are decision support; a person always makes the hiring decision.

Evaluation uses the same Groq configuration as the assistant (`GROQ_API_KEY`). It falls back to a second model when
rate-limited and retries without JSON mode if the model returns malformed JSON.

---

## Candidate communication

Open **Interviews & Messages** in the sidebar.

**Automatic messages.** When HR moves an application to a new stage (from the Applications or Candidates pages), the
server sends that stage's template. It sends only when the status actually changes, so re-selecting the same stage
doesn't create duplicates.

| Stage | Default | Message |
| :--- | :---: | :--- |
| Shortlisted | on | Shortlisting notice |
| Interview | on | Invitation asking the candidate to book a slot and upload documents |
| Offer | on | Offer notice |
| Hired | on | Welcome message |
| Hold | off | "Still under review" |
| Rejected | on | Polite regret letter |

- Templates support `{name}`, `{job}`, `{org}` and `{portal_url}`.
- Each template has an email subject, a body and optional SMS text, with a live preview.
- A template can be switched off, and "Restore default" brings back the original wording.
- HR can also send a one-off message from an application's **Messages** tab.

**Delivery.** Every message goes to the applicant's portal inbox. It is also:
- **emailed** when SMTP is configured (Gmail, SendGrid, Outlook or any other SMTP server)
- **sent on WhatsApp** (the full message) and/or **texted** (the short SMS text) when Twilio is configured (Pakistani numbers such as `0300 1234567` are converted to `+92…`)
- A **Send test** button on the Interviews & Messages page checks your email and WhatsApp settings

**Email.** Messages are sent as a branded HTML email (NDMA header, portal button, safety footer) with a plain-text
version for simple mail clients, plus `Date`/`Message-ID` headers and an optional `Reply-To`. Interview confirmations
carry a calendar invite (`interview.ics`); if HR deletes a booked slot, a cancellation invite removes it from the
candidate's calendar. SMTP errors are explained in plain words in the message log and the **Send test** result
(e.g. "Gmail needs an App Password"). The template editor shows a live preview of the exact email.

**WhatsApp via Twilio (official API).** Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_WHATSAPP_FROM`
(the sandbox number `+14155238886` for testing; your approved sender or a Messaging Service `MG…` in production).
WhatsApp only lets a business *start* a conversation with a Meta-approved template, so in production paste each
stage's approved template **Content SID** (`HX…`) into its message template; variables are `{{1}}` name, `{{2}}` job,
`{{3}}` organisation, `{{4}}` portal link. Without a Content SID the full message is sent as free text, which works in
the sandbox and within 24 hours of the candidate's last WhatsApp message. When HR opens an application's Messages tab,
delivery status is fetched from Twilio (sent → delivered → read, or failed with a readable reason such as "outside the
24-hour window").

**WhatsApp via open-wa.** [open-wa](https://openwa.dev) links an ordinary WhatsApp account (scan a QR code once)
and exposes a local REST API. Start it with
`npx @open-wa/wa-automate@5.1.0 --session-id ndma-hr --host 127.0.0.1 --port 8080 --api-key <key>` (Node.js 22.21+),
scan the QR from WhatsApp → Linked devices, then set `OPENWA_URL=http://127.0.0.1:8080` and `OPENWA_API_KEY`.
The page shows whether the session is connected. open-wa is unofficial: WhatsApp may restrict or ban numbers used
for automation, so use a dedicated number and send at a modest pace. It needs an always-on machine (such as the server
the app runs on); for large-scale or long-term use prefer the official API via Twilio.

The delivery result for each channel (sent, failed, not configured) and any error are logged on the application. A
delivery failure never blocks the status change.

**Interview slots**
- **Creating slots:** HR picks a job, a date, a time window, a slot length and a break, plus a venue or meeting link; the page previews the slots before creating them.
- **Booking:** once a candidate is at the *Interview* stage, they see the open future slots and book one.
- **Double booking:** booking is atomic, so two candidates can never take the same slot.
- **Changes by the candidate:** candidates can reschedule, which releases their old slot, or cancel.
- **Changes by HR:** deleting a booked slot automatically asks the candidate to rebook.
- **Confirmations:** every booking or reschedule sends a confirmation with the time in PKT and the venue.

**Documents**
- Candidates upload PDF or image files (up to 3 MB each, 12 per application).
- The portal shows a checklist: CNIC, degree, experience letter.
- HR views each file and marks it **verified**, or **rejected** with a required reason; the candidate is notified to re-upload.
- Verified documents are locked.
- The Applications table shows document counts, how many are awaiting review, and the booked interview time.

---

## How scoring works

The in-browser scorer (`frontend/src/lib/scorer.ts`) builds a 0–100 merit score from six weighted criteria. The
weightage is chosen from the job title:

| Criterion | Weight | Assistant Manager | Basis |
| :--- | :---: | :---: | :--- |
| Required skills | 40 | 50 | Exact match = full credit; related skill via the taxonomy (e.g. PostgreSQL for SQL) = half credit |
| Experience | 20 | 0 (not scored) | 70% years vs the minimum + 30% relevance of past roles to the job |
| Nice-to-have skills | 10 | 10 | Same matching as required skills |
| Education | 10 | 15 | Degree level vs requirement, adjusted for field relevance |
| Certifications & projects | 10 | 15 | Relevant certifications and projects |
| Keywords | 10 | 10 | Job keywords plus terms automatically extracted from the description |

Assistant Manager posts get no experience-based points or experience watch-outs. Every post above Assistant Manager
(Deputy Manager, Manager and up), and any title without a rank, uses the standard weights. Job Setup shows which
weightage a title will get.

University is a separate, modest preference bonus: international institutions score 100%, suggested top national
universities 80%, other recognized Pakistani universities 60%, and unlisted or undetected institutions 50% (no
bonus or penalty). The default cap is 10 points and HR can set it per post up to 15 points; the final total is capped
at 100. Suggested institution lists can be reviewed and edited under **Candidates → University**. **Settings**
summarizes the active post's weights and university scale. University score, tier, cap and education details are
saved with a candidate's database record when it is synced.

HR can change any criterion's weightage or score for one CV (candidate profile) or for several selected CVs at once
(**Candidates → select → ⚖ Edit scores**). The total, grade and summary are recalculated immediately. Manual edits
are kept when the job is re-scored (for example after a keyword is added) until **Reset to automatic** is used.

Grades: **Excellent** ≥ 80 · **Good** ≥ 60 · **Partial** ≥ 40 · **Weak** < 40.

A separate Python ML server (`backend/app.py`) also provides the original TF-IDF + Logistic Regression domain
classifier (24 domains, trained on 2,481 resumes; 65.8% accuracy, ROC AUC 0.914), the 8-category ATS scorer,
cosine similarity, and ReportLab PDF reports used by the Upload Resume and Evaluation pages.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["React 18 + TypeScript + Vite"]
        Parse[CV parser<br/>pdf.js / mammoth]
        Score[Scorer + red-flag checks]
        Store[(localStorage<br/>jobs and candidates)]
        UI[HR workspace / applicant portal]
    end
    subgraph API["FastAPI backend (backend/app.py)"]
        Auth["/api/auth, /api/users"]
        Portal["/api/portal"]
        Cands["/api/candidates"]
        AI["/api/assistant<br/>chat + evaluate"]
    end
    DB[(PostgreSQL)]
    Groq[Groq LLM]
    ML[ML server on Render<br/>backend/app.py]

    UI --> Parse --> Score --> Store
    UI --> Auth & Portal & Cands & AI
    Auth & Portal & Cands --> DB
    AI --> Groq
    UI -. Upload Resume / Evaluation pages .-> ML
```

- Job and candidate data entered by HR is stored in the browser's localStorage. **Save to DB** copies a candidate, including the original CV file, to Postgres.
- Users, published jobs and applications are stored in Postgres.
- The heavy ML endpoints don't fit serverless size limits, so they run on a separate server (see `render.yaml`).

---

## Getting started

**Prerequisites:** Node.js 18+, Python 3.11+, Git.

```bash
git clone https://github.com/4975Osama/cv-pro.git
cd cv-pro
```

**Backend** (API, and the ML endpoints when run locally)
```bash
cd backend
python -m venv venv
venv\Scripts\activate          # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env           # then fill in the values (see Configuration)
uvicorn app:app --reload --port 8000
```
OpenAPI docs: `http://localhost:8000/docs`

**Frontend**
```bash
cd frontend
npm install
npm run dev
```

**Docker:** `docker-compose up --build -d` starts the backend on `:8000` and the frontend on `:3000`.

**Deploying to a server (VM):** see [DEPLOY.md](DEPLOY.md).

---

## Configuration

Set these in `backend/.env` (locally and on the server):

| Variable | Purpose |
| :--- | :--- |
| `DATABASE_URL` | Postgres connection string. Leave empty to use local SQLite. |
| `JWT_SECRET` | Secret used to sign login tokens. Generated and stored automatically if unset. |
| `TOKEN_HOURS` | Login token lifetime (default 8) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First administrator, created on startup if no admin exists |
| `GROQ_API_KEY` | Enables the AI Assistant and AI Deep Evaluation |
| `GOOGLE_CLIENT_ID` | Enables "Sign in with Google" (OAuth 2.0 Web client ID; add your site to its Authorized JavaScript origins) |
| `GROQ_MODEL` / `GROQ_FALLBACK_MODEL` | Optional model overrides (default `openai/gpt-oss-120b` / `openai/gpt-oss-20b`) |
| `ORG_NAME` / `PORTAL_URL` | Organisation name and sign-in link used in candidate messages |
| `APP_UTC_OFFSET` / `APP_TZ_LABEL` | Timezone for interview times in messages (default `5` / `PKT`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_REPLY_TO` | Email delivery (Reply-To optional). Gmail: `smtp.gmail.com`, port `587`, an [App Password](https://myaccount.google.com/apppasswords) |
| `OPENWA_URL`, `OPENWA_API_KEY` | WhatsApp via a self-hosted [open-wa](https://openwa.dev) Easy API server (e.g. `http://127.0.0.1:8080`) |
| `WHATSAPP_PROVIDER` | `openwa` or `twilio` when both are configured (default: open-wa if `OPENWA_URL` is set) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` | WhatsApp delivery via Twilio (sandbox sender `+14155238886`) |
| `TWILIO_FROM` | SMS delivery via Twilio (optional) |

---

## API reference

Serverless API (`/api/*`, JWT bearer auth):

| Method | Endpoint | Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | public | Applicant registration |
| `POST` | `/api/auth/login` | public | Returns `{ token, user }` |
| `GET` | `/api/auth/me` | any | Current user |
| `POST` | `/api/auth/change-password` | any | Change own password |
| `GET` `POST` `DELETE` | `/api/users[/{id}]` | admin | User management |
| `GET` | `/api/portal/jobs` | any | Open jobs |
| `PUT` `DELETE` | `/api/portal/jobs/{id}` | HR | Publish / unpublish a job |
| `POST` | `/api/portal/applications` | candidate | Apply to a job |
| `GET` `DELETE` | `/api/portal/applications/mine[/{id}]` | candidate | Own applications / withdraw |
| `GET` | `/api/portal/applications[/{id}]` | HR | All applications |
| `PUT` | `/api/portal/applications/{id}/status` | HR | Update pipeline status |
| `POST` `PUT` `GET` | `/api/candidates[/{id}]` | HR | Save a scored candidate and original CV file |
| `POST` | `/api/assistant` | HR | Chat about the candidate pool |
| `POST` | `/api/assistant/evaluate` | HR | **AI Deep Evaluation** of one candidate (see below) |
| `GET` | `/api/portal/notify-config` | HR | Which delivery channels are configured |
| `GET` `PUT` `DELETE` | `/api/portal/templates[/{stage}]` | HR | List / edit / reset stage message templates |
| `GET` `POST` | `/api/portal/applications/{id}/notifications`, `/notify` | HR | Message log / send a one-off message |
| `GET` `POST` | `/api/portal/notifications/mine[/read]` | candidate | Inbox / mark all read |
| `GET` `POST` `DELETE` | `/api/portal/slots[/{id}]` | HR | List, bulk-create and delete interview slots |
| `GET` `POST` `DELETE` | `/api/portal/applications/mine/{id}/slots`, `/book` | candidate | Available slots / book or reschedule / cancel |
| `GET` `POST` `DELETE` | `/api/portal/applications/mine/{id}/documents[/{doc}]` | candidate | List, upload, view or remove own documents |
| `GET` | `/api/portal/applications/{id}/documents`, `/api/portal/documents/{doc}` | HR | List documents / fetch a file |
| `PUT` | `/api/portal/documents/{doc}/review` | HR | Mark verified / rejected (reason required) / pending |

`POST /api/assistant/evaluate` request body:
```json
{
  "job": { "title": "Data Analyst", "minExperience": 2, "required": ["SQL"], "nice": [], "education": "bachelor", "description": "..." },
  "name": "Jane Doe",
  "cv_text": "full CV text",
  "score": 72,
  "red_flags": ["8 months employment gap (Jan 2021 – Sep 2021)"]
}
```
The response contains `verdict`, `confidence`, `summary`, `requirements[]` (with `evidence` and `evidence_check`),
`strengths`, `concerns`, `questions[]`, `groundedness`, `model` and `generated_at`.

ML server (`backend/app.py`): `POST /upload-resume`, `POST /upload-resumes-bulk`, `POST /rank`, `GET /evaluation`,
`POST /reports/analysis-pdf`, `POST /reports/ranking-pdf`, `GET /settings/info` and related maintenance endpoints.
Full list at `/docs`.

---

## Testing

```bash
# backend (from backend/)
pip install pytest httpx
python -m pytest tests/ -q          # auth, portal, AI evaluation grounding, messaging, slots, documents (email/SMS/Groq mocked)

# frontend (from frontend/)
npm run test:redflags               # red-flag detection
npm run test:weights                # position-based weightage + manual score edits
npm run test:engine                 # parser + scorer against sample CVs
```

---

## Project structure

```text
├── backend/
│   ├── app.py                    # Full FastAPI app incl. ML endpoints
│   ├── auth/                     # DB access (Postgres/SQLite), JWT, password hashing
│   ├── routes/
│   │   ├── assistant_routes.py   # AI chat + deep evaluation with evidence grounding
│   │   ├── engagement_routes.py  # Message templates, notifications, interview slots, documents
│   │   ├── auth_routes.py, users_routes.py, portal_routes.py, candidates_routes.py
│   │   └── upload.py, analysis.py, ranking.py, evaluation.py, reports.py, settings.py   # ML server
│   ├── services/notifier.py      # In-app + SMTP email + Twilio SMS delivery
│   ├── utils/                    # ML server: parser, classifier, ATS score, similarity, reports
│   └── tests/
├── frontend/src/
│   ├── lib/
│   │   ├── parser.ts             # CV → structured profile
│   │   ├── scorer.ts             # 6-criterion weighted scoring
│   │   ├── redflags.ts           # Rule-based red flags + AI evaluation client
│   │   ├── skills.ts             # Skill taxonomy and related-skill matching
│   │   └── store.ts              # localStorage store for jobs and candidates
│   ├── components/               # CandidateModal, AiEvaluationPanel, ApplicationEngageModal, PortalApplicationTools, ...
│   └── pages/                    # HR workspace pages + candidate/ portal
├── dataset/dataset.csv           # Training data for the domain classifier
├── models/                       # Trained TF-IDF vectorizer and classifier
├── train_model.py                # Retrains the domain classifier
├── render.yaml, docker-compose.yml
└── DEPLOY.md
```

---

## Roadmap
- [ ] Batch AI evaluation for the top N candidates, respecting rate limits
- [ ] Per-job custom scoring weights with "what-if" re-ranking
- [ ] Blind screening mode and an audit log of stage changes
- [ ] Recruitment analytics: stage conversion, time-in-stage, skill-gap heatmap
- [ ] Move HR job and candidate data from localStorage to Postgres

---

## License
MIT. See [LICENSE](LICENSE).

## Credits
Originally built by **Harshal Nimje** ([GitHub](https://github.com/hnimje14)) and **Manish Punekar**
([GitHub](https://github.com/ManishPunekar)), and extended into the NDMA HR Screening Dashboard.
