# Implementation Plan: Dynamic Job Advertisements and Posts

Source requirements: `cv db.txt`. This document lists what must change in the current TalentLens / NDMA CV
Screening System, and the decisions needed before work starts.

**Goal:** NDMA can publish any number of job advertisements, each with its own dates and any number of posts,
without code changes. Post names, post counts and advertisement dates are never hard-coded.

---

## 0. Prerequisites

- **Google client secret:** `client_secret.json` (repo root) contains the OAuth client secret. Google sign-in only
  needs the client ID (`GOOGLE_CLIENT_ID` in `backend/.env`); the secret is not used. Move the file out of the repo
  or add it to `.gitignore`, and reset the secret in Google Cloud Console because it has been shared.
- **Requirements file:** `cv db.txt` is also not git-ignored; decide whether it belongs in the repo.
- **Google origins:** the OAuth client allows `http://localhost:3000` only. Add the server's `https://` address
  before going live.

---

## 1. Data model (PostgreSQL)

- **`job_advertisements` (new):** `advertisement_id`, `title`, `announcement_date`, `closing_date`,
  `description`, `status` (draft / active / closed), `created_at`.
- **`posts` (new):**
  - Columns: `post_id`, `advertisement_id`, `post_name`, `package_equivalent`, `number_of_vacancies`,
    `is_active`, `created_at`.
  - The scoring criteria now on a "job" (required and nice-to-have skills, minimum experience, education,
    keywords, description) move onto the post, so AI screening keeps working.
- **`candidates` (new):** `candidate_id`, linked one-to-one to the login account (`users`), with `name`,
  `email`, `phone`, `profile_information`, `created_at`. One candidate can have many applications.
- **`applications` (rework):** links to `post_id` instead of a free-form job ID, and adds `ai_score`,
  `screening_status`, `application_status` and `submitted_at`.
- **`documents` (rework):** `document_id`, `application_id`, `document_type`, `file_name`, `file_path`,
  `uploaded_at` (plus size and review status). Stores a path to the file instead of the file itself. Today the CV,
  photo and documents are stored as base64 inside the database.
- **Migration:** move existing published jobs, applications and documents into the new tables, and write files
  currently stored in the database out to disk (see Decision 6).

## 2. Remove hard-coding

- **NDMA post list:** `NDMA_PRESETS` in `frontend/src/lib/jobData.ts` and the "import all NDMA posts" button on
  Job Setup are removed, or kept only as optional templates that pre-fill a post form. Post names, counts and
  dates come only from the database.
- **Shared data:** HR's jobs and candidates currently live in each browser's localStorage. They move to the
  server, so every HR user sees the same advertisements, posts and applications.

## 3. Secure file storage

- **Root folder:** a storage root outside the web root, set in `backend/.env`
  (e.g. `STORAGE_ROOT=D:\NDMA_CV_SCREENING`).
- **Folders are created automatically from database records:**

  ```
  NDMA_CV_SCREENING/
  └── Advertisement_<id>/
      └── Post_<id>/
          └── Candidate_<id>/
              ├── NDMA_Form/
              ├── CV/
              └── Other_Documents/
  ```

  - `Advertisement_<id>/Post_<id>/` is created when a post is created.
  - `Candidate_<id>/` and its subfolders are created when a candidate applies.
- **On submit:** the generated NDMA application form (PDF), the CV and all uploaded documents are saved into the
  candidate's folder, and their metadata and paths are saved in PostgreSQL.
- **Safe names:** files are saved under server-generated names. The original name is kept only as metadata.
- **Path checks:** every resolved path must stay inside `STORAGE_ROOT`, which prevents path traversal.
- **Upload checks:** file type is checked by content as well as extension, against an allow-list
  (PDF, DOCX, JPG, PNG), with size limits per file and per application.
- **No direct paths:** physical paths are never sent to the browser. Files are served only through
  authenticated API endpoints that check ownership and role.

## 4. Deployment (Windows VM + IIS)

```
Internet → HTTPS → IIS → Backend API (FastAPI) → PostgreSQL + Secure File Storage
                    ├── Public Candidate Portal
                    └── private Admin / HR Portal (optionally VPN / IP-restricted)
```

- **IIS:**
  - Serves the built frontend.
  - Sends `/api/*` to the FastAPI backend (URL Rewrite + Application Request Routing).
  - Terminates HTTPS/SSL.
- **Backend:** runs uvicorn as a Windows service (e.g. NSSM or WinSW), listening on localhost only.
- **PostgreSQL:** on the VM or a separate server, not reachable from the internet.
- **Windows Firewall:**
  - Open only 443, and 80 (which redirects to 443).
  - Keep the backend and PostgreSQL ports closed to outside traffic.
- **Storage folder:** NTFS permissions so only the backend service account can read and write the storage root.
- **Optional VPN** for private admin/HR access.
- **Backups:** scheduled backups of both the database and the storage folder.
- **Docs:** rewrite `DEPLOY.md` for this setup.

---

## Decisions needed before implementation

1. **Hierarchy:** the requirement lists *Advertisement → Post → Application → Candidate → Document*. The intended
   model is assumed to be *Advertisement → Post → Application ← Candidate*, with documents belonging to the
   application (one candidate, many applications). Is that correct? yes
2. **Multiple applications:** can a candidate apply to more than one post in the same advertisement? If yes, is
   there a limit?No limit
3. **HR permissions:** are HR users assigned per advertisement, per post, or both? Does an unassigned HR user see
   nothing or everything?everything
4. **Required documents:** does each post define its own required documents, or is there one fixed set
   (e.g. CNIC, degree, experience letters, photo)? all these
5. **AI screening location:** keep scoring in the browser as today, or move it to the server so scores are saved
   and shared between HR users? The requirement implies the server. yes
6. **Existing data:** migrate current jobs, applications and documents into the new structure, or start with an
   empty database?empty
7. **Advertisement status:** should an advertisement close automatically on its closing date, or only when HR
   closes it? Can HR reopen or extend it?yes auto close
8. **Deleting:** should deleting a post or advertisement that already has applications be blocked
   (deactivate only), or delete everything including files? no deactivate only
9. **Portal separation:** one domain with `/portal` and `/admin`, or two hostnames
   (e.g. `jobs.ndma.gov.pk` and `hr.ndma.gov.pk`)? Is a VPN required for admin/HR access?no vpn required
10. **Storage location:** which drive/path on the VM, and how much space is expected?
11. **Profile edits:** which candidate profile fields may be edited after an application is submitted?no
