"""Storage for users, published jobs and candidate applications.

Uses PostgreSQL when DATABASE_URL is set (production), otherwise a local SQLite file (development).
Queries are written once with `?` placeholders and `datetime('now')`; this module adapts them per backend.
"""
import os
import sqlite3
from contextlib import contextmanager

DB_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "database"))
DB_PATH = os.environ.get("AUTH_DB_PATH", os.path.join(DB_DIR, "auth.db"))
DATABASE_URL = os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL")
USE_PG = bool(DATABASE_URL)

PG_NOW = "to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id {pk},
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN {roles}),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT ({now}),
    last_login TEXT
);
CREATE TABLE IF NOT EXISTS wings (
    id {pk},
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS email_codes (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    sent_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS job_advertisements (
    id {pk},
    title TEXT NOT NULL,
    reference_no TEXT NOT NULL DEFAULT '',
    announcement_date TEXT NOT NULL,
    closing_date TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','closed')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ({now}),
    updated_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS posts (
    id {pk},
    advertisement_id INTEGER NOT NULL REFERENCES job_advertisements(id),
    post_name TEXT NOT NULL,
    package_equivalent TEXT NOT NULL DEFAULT '',
    number_of_vacancies INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    criteria TEXT NOT NULL DEFAULT '{{}}',
    required_documents TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT ({now}),
    updated_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS candidate_profiles (
    id {pk},
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    cnic TEXT NOT NULL DEFAULT '',
    marital_status TEXT NOT NULL DEFAULT '',
    permanent_address TEXT NOT NULL DEFAULT '',
    present_address TEXT NOT NULL DEFAULT '',
    profile_information TEXT NOT NULL DEFAULT '{{}}',
    form_data TEXT NOT NULL DEFAULT '{{}}',
    cv_text TEXT NOT NULL DEFAULT '',
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ({now}),
    updated_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS profile_documents (
    id {pk},
    candidate_id INTEGER NOT NULL REFERENCES candidate_profiles(id) ON DELETE CASCADE,
    doc_type TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    uploaded_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS applications (
    id {pk},
    post_id INTEGER NOT NULL REFERENCES posts(id),
    candidate_id INTEGER NOT NULL REFERENCES candidate_profiles(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    cv_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    form_data TEXT,
    referred_by TEXT,
    ai_score REAL,
    screening_status TEXT NOT NULL DEFAULT 'pending',
    score_detail TEXT,
    storage_dir TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ({now}),
    updated_at TEXT NOT NULL DEFAULT ({now}),
    UNIQUE (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS candidates (
    id {pk},
    job_id TEXT,
    job_title TEXT,
    full_name TEXT,
    father_name TEXT,
    cnic TEXT,
    email TEXT,
    phone TEXT,
    date_of_birth TEXT,
    address TEXT,
    cv_file_name TEXT,
    cv_file TEXT,
    experience_score REAL,
    education_score REAL,
    university_score REAL,
    university_weight REAL,
    university_tier TEXT,
    skills_score REAL,
    overall_score REAL,
    screening_status TEXT,
    shortlist_status INTEGER,
    referred_by TEXT,
    education TEXT,
    experience TEXT,
    skills TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ({now}),
    updated_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS message_templates (
    stage TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    sms TEXT NOT NULL DEFAULT '',
    wa_content_sid TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS notifications (
    id {pk},
    application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    email_status TEXT NOT NULL DEFAULT 'off',
    sms_status TEXT NOT NULL DEFAULT 'off',
    error TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS interview_slots (
    id {pk},
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    starts_at TEXT NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 30,
    location TEXT NOT NULL DEFAULT '',
    application_id INTEGER UNIQUE REFERENCES applications(id) ON DELETE SET NULL,
    booked_at TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ({now})
);
CREATE TABLE IF NOT EXISTS application_documents (
    id {pk},
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    doc_type TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT,
    uploaded_at TEXT NOT NULL DEFAULT ({now})
)
"""


# every account role; 'ed' (Executive Director) works only with the posts of their own wing
ROLES_SQL = "('admin','hr','ed','candidate')"


def _schema() -> str:
    if USE_PG:
        return _SCHEMA.format(pk="SERIAL PRIMARY KEY", now=PG_NOW, roles=ROLES_SQL)
    return _SCHEMA.format(pk="INTEGER PRIMARY KEY AUTOINCREMENT", now="datetime('now')", roles=ROLES_SQL)


def _adapt(sql: str) -> str:
    if USE_PG:
        return sql.replace("datetime('now')", PG_NOW).replace("?", "%s")
    return sql


class _Conn:
    """Thin wrapper so callers use one API for both backends."""

    def __init__(self, raw):
        self.raw = raw

    def execute(self, sql: str, params=()):
        return self.raw.execute(_adapt(sql), params)


@contextmanager
def get_db():
    if USE_PG:
        import psycopg
        from psycopg.rows import dict_row

        raw = psycopg.connect(DATABASE_URL, row_factory=dict_row)
    else:
        os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
        raw = sqlite3.connect(DB_PATH)
        raw.row_factory = sqlite3.Row
        raw.execute("PRAGMA foreign_keys = ON")
    try:
        yield _Conn(raw)
        raw.commit()
    except Exception:
        raw.rollback()
        raise
    finally:
        raw.close()


_ADDED_COLUMNS = {
    "users": {"google_sub": "TEXT", "wing_id": "INTEGER REFERENCES wings(id)", "designation": "TEXT NOT NULL DEFAULT ''"},
    "posts": {"wing_id": "INTEGER REFERENCES wings(id)"},
    "candidates": {"university_score": "REAL", "university_weight": "REAL", "university_tier": "TEXT"},
    # '' = eligible / not checked, 'not_eligible' = fails the post's degree subjects, 'override' = HR marked it eligible
    "applications": {"eligibility": "TEXT NOT NULL DEFAULT ''", "eligibility_note": "TEXT NOT NULL DEFAULT ''"},
    "candidate_profiles": {
        "marital_status": "TEXT NOT NULL DEFAULT ''", "permanent_address": "TEXT NOT NULL DEFAULT ''",
        "present_address": "TEXT NOT NULL DEFAULT ''", "form_data": "TEXT NOT NULL DEFAULT '{}'",
        "cv_text": "TEXT NOT NULL DEFAULT ''", "completed": "INTEGER NOT NULL DEFAULT 0",
    },
    "notifications": {"whatsapp_status": "TEXT NOT NULL DEFAULT 'off'", "wa_sid": "TEXT"},
    "message_templates": {"wa_content_sid": "TEXT NOT NULL DEFAULT ''"},
}


def _ensure_columns(db):
    """Add columns introduced after the first release to existing databases."""
    for table, cols in _ADDED_COLUMNS.items():
        have = None if USE_PG else [r["name"] for r in db.execute(f"PRAGMA table_info({table})")]
        for col, kind in cols.items():
            if USE_PG:
                db.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {kind}")
            elif col not in have:
                db.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")


# lookups by parent row; without them every application in the HR list scans all documents
_INDEXES = (
    "CREATE INDEX IF NOT EXISTS idx_application_documents_application ON application_documents (application_id)",
    "CREATE INDEX IF NOT EXISTS idx_profile_documents_candidate ON profile_documents (candidate_id)",
    "CREATE INDEX IF NOT EXISTS idx_applications_user ON applications (user_id)",
    "CREATE INDEX IF NOT EXISTS idx_notifications_application ON notifications (application_id)",
)


def _old_schema(db) -> bool:
    """True for databases from before job advertisements/posts (applications linked to a free-form job_id)."""
    if USE_PG:
        return bool(db.execute(
            "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'applications' AND column_name = 'job_id'"
        ).fetchone())
    return any(r["name"] == "job_id" for r in db.execute("PRAGMA table_info(applications)"))


def init_db():
    with get_db() as db:
        if _old_schema(db):
            raise RuntimeError(
                "This database uses the old job structure. Advertisements and posts need an empty database: "
                "point DATABASE_URL at a new database (or drop the old tables) and restart."
            )
        for stmt in [s.strip() for s in _schema().split(";") if s.strip()]:
            db.execute(stmt)
        _ensure_columns(db)
        for stmt in _INDEXES:
            db.execute(stmt)
        if USE_PG:
            _pg_allow_roles(db)
    if not USE_PG:
        _sqlite_allow_roles()


def _pg_allow_roles(db):
    """Databases created before the Executive Director role only accept admin/hr/candidate: widen that check."""
    checks = [r for r in db.execute(
        "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'users'::regclass AND contype = 'c'"
    ).fetchall() if "role" in r["def"]]
    if not checks or any("'ed'" in r["def"] for r in checks):
        return
    for r in checks:
        db.execute(f'ALTER TABLE users DROP CONSTRAINT "{r["conname"]}"')
    db.execute(f"ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN {ROLES_SQL})")


def _sqlite_allow_roles():
    """SQLite cannot alter a CHECK constraint, so rebuild the users table with the wider role list
    (the documented create-copy-drop-rename procedure, with foreign keys off while it runs)."""
    raw = sqlite3.connect(DB_PATH, isolation_level=None)
    try:
        sql = raw.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").fetchone()[0]
        if "'ed'" in sql or "'hr','candidate'" not in sql:
            return
        raw.execute("PRAGMA foreign_keys = OFF")
        raw.execute("BEGIN")
        raw.execute(sql.replace("'hr','candidate'", "'hr','ed','candidate'").replace("CREATE TABLE users", "CREATE TABLE users_new", 1))
        raw.execute("INSERT INTO users_new SELECT * FROM users")
        raw.execute("DROP TABLE users")
        raw.execute("ALTER TABLE users_new RENAME TO users")
        raw.execute("COMMIT")
    finally:
        raw.close()
