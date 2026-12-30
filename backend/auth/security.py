"""Password hashing (PBKDF2-SHA256), JWT issuing/validation, role dependencies and the wing scope of Executive Directors."""
import hashlib
import hmac
import logging
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Callable

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from auth.db import DB_DIR, get_db

log = logging.getLogger("auth")

ROLES = ("admin", "hr", "ed", "candidate")
STAFF_ROLES = ("admin", "hr", "ed")  # ed: Executive Director, limited to the posts of their own wing
TOKEN_HOURS = int(os.environ.get("TOKEN_HOURS", "8"))
PBKDF2_ITERATIONS = 310_000
ALGORITHM = "HS256"


def _load_secret() -> str:
    env = os.environ.get("JWT_SECRET")
    if env:
        return env
    path = os.path.join(DB_DIR, ".jwt_secret")
    os.makedirs(DB_DIR, exist_ok=True)
    if os.path.exists(path):
        return open(path, encoding="utf-8").read().strip()
    secret = secrets.token_urlsafe(48)
    with open(path, "w", encoding="utf-8") as f:
        f.write(secret)
    log.warning("JWT_SECRET not set; generated a persistent secret at %s", path)
    return secret


SECRET = _load_secret()


# ---------------------------------------------------------------- passwords
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), PBKDF2_ITERATIONS).hex()
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, iters, salt, digest = stored.split("$")
        test = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(iters)).hex()
        return hmac.compare_digest(test, digest)
    except Exception:
        return False


def validate_password_strength(password: str):
    if len(password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    if not any(c.isalpha() for c in password) or not any(c.isdigit() for c in password):
        raise HTTPException(400, "Password must contain letters and numbers")
    if len(password) > 128:
        raise HTTPException(400, "Password is too long")


# ---------------------------------------------------------------- tokens
def create_token(user: dict) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user["id"]), "role": user["role"], "iat": now, "exp": now + timedelta(hours=TOKEN_HOURS)}
    return jwt.encode(payload, SECRET, algorithm=ALGORITHM)


bearer = HTTPBearer(auto_error=False)


def public_user(row) -> dict:
    return {
        "id": row["id"],
        "email": row["email"],
        "full_name": row["full_name"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
        "created_at": row["created_at"],
        "last_login": row["last_login"],
        "wing_id": row["wing_id"],
        "designation": row["designation"],
    }


def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    unauthorized = HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    if not creds:
        raise unauthorized
    try:
        data = jwt.decode(creds.credentials, SECRET, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise unauthorized
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE id = ?", (int(data["sub"]),)).fetchone()
    # role and active flag are re-read from the DB on every request, so revocations apply immediately
    if not row or not row["is_active"]:
        raise unauthorized
    return public_user(row)


def require_roles(*roles: str) -> Callable:
    def dep(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission to do this")
        return user

    return dep


# ---------------------------------------------------------------- wing scope
def wing_condition(user: dict, column: str = "p.wing_id") -> tuple[str, tuple]:
    """SQL condition (and its argument) for the posts this user works with: every post for HR and administrators,
    only their own wing's posts for an Executive Director."""
    if user["role"] != "ed":
        return "1 = 1", ()
    return f"{column} = ?", (user["wing_id"] or -1,)  # an Executive Director without a wing sees nothing


def check_post_access(db, user: dict, post_id, missing: str = "Post not found") -> None:
    """404 when an Executive Director asks for a post outside their wing (HR and administrators reach every post)."""
    if user["role"] != "ed":
        return
    try:
        pid = int(post_id)
    except (TypeError, ValueError):
        raise HTTPException(404, missing)
    if not db.execute("SELECT 1 FROM posts WHERE id = ? AND wing_id = ?", (pid, user["wing_id"] or -1)).fetchone():
        raise HTTPException(404, missing)


def check_application_access(db, user: dict, app_id: int) -> None:
    if user["role"] != "ed":
        return
    row = db.execute("SELECT post_id FROM applications WHERE id = ?", (app_id,)).fetchone()
    check_post_access(db, user, row["post_id"] if row else None, "Application not found")


# ---------------------------------------------------------------- login throttling
_FAILS: dict[str, list[float]] = {}
MAX_FAILS, WINDOW = 5, 15 * 60


def check_throttle(key: str):
    now = time.time()
    recent = [t for t in _FAILS.get(key, []) if now - t < WINDOW]
    _FAILS[key] = recent
    if len(recent) >= MAX_FAILS:
        raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")


def record_fail(key: str):
    _FAILS.setdefault(key, []).append(time.time())


def clear_fails(key: str):
    _FAILS.pop(key, None)


# ---------------------------------------------------------------- seed admin
def seed_admin():
    email = os.environ.get("ADMIN_EMAIL", "admin@talentlens.local").lower()
    password = os.environ.get("ADMIN_PASSWORD", "Admin@12345")
    with get_db() as db:
        if db.execute("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").fetchone():
            return
        db.execute(
            "INSERT INTO users (email, full_name, password_hash, role) VALUES (?,?,?,'admin')",
            (email, "System Administrator", hash_password(password)),
        )
    log.warning("Seeded initial admin account %s — change its password after first login.", email)
    print(f"[Auth] Created initial admin: {email}  (change the password after first login)")
