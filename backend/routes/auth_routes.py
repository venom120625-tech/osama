import hashlib
import hmac
import os
import secrets
import time
from typing import Literal, Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field

from auth.db import get_db
from auth.security import (
    check_throttle, clear_fails, create_token, get_current_user, hash_password, public_user,
    record_fail, validate_password_strength, verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

CODE_TTL = 10 * 60  # seconds a sign-up code stays valid
CODE_RESEND = 60  # seconds before another code can be sent to the same address
CODE_MAX_ATTEMPTS = 5


Portal = Optional[Literal["candidate", "staff"]]  # which sign-in page was used; None accepts any account


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    portal: Portal = None


class SendCodeIn(BaseModel):
    email: EmailStr


class GoogleIn(BaseModel):
    credential: str = Field(min_length=20, max_length=4096)
    portal: Portal = None


def check_portal(role: str, portal: Portal) -> None:
    """Candidates sign in on the candidate page; HR and admins on the staff page. Refused before any token is issued."""
    if portal == "candidate" and role != "candidate":
        raise HTTPException(403, "This sign-in page is for candidates. NDMA staff: please use the staff sign-in page at /admin/login.")
    if portal == "staff" and role == "candidate":
        raise HTTPException(403, "This sign-in page is for NDMA staff only. Candidates: please use the candidate sign-in page.")


class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str
    code: str = Field(min_length=6, max_length=6)


class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str


class PasswordResetIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6)
    new_password: str


Purpose = Literal["signup", "reset"]


def _code_hash(email: str, code: str, purpose: Purpose = "signup") -> str:
    # sign-up and reset codes share a table row per address; the purpose keeps one from being accepted as the other
    key = f"{email}:{code}" if purpose == "signup" else f"{purpose}:{email}:{code}"
    return hashlib.sha256(key.encode()).hexdigest()


def _send_code_email(email: str, subject: str, body: str, footer: str) -> None:
    """Email a one-time code. Raises HTTPException when the email can't be sent."""
    from services import notifier

    if not notifier.email_configured():
        raise HTTPException(503, "Email verification is unavailable: the server's email (SMTP) settings are not configured.")
    try:
        notifier.send_email(email, subject, body, html_body=notifier.email_html(subject, body, footer=footer, portal_button=False))
    except Exception as e:
        raise HTTPException(400, f"Could not send the code to {email}: {notifier.email_error(e)}")


def _deliver_code(email: str, code: str) -> None:
    """Email the sign-up code."""
    from services import notifier

    # Plain, link-free message with an accurate footer: a portal button or "you applied for a position" text in a
    # one-time-code email reads as phishing to spam filters.
    org = notifier.org_name()
    _send_code_email(
        email,
        f"Your {org} verification code",
        f"Your verification code is {code}\n\n"
        f"Enter it on the sign-up page to finish creating your account. It expires in {CODE_TTL // 60} minutes.",
        f"You received this because this address was used to create an account on the {org} recruitment portal. "
        "If that wasn't you, you can ignore this email.",
    )


def _deliver_reset_code(email: str, code: str) -> None:
    """Email the password-reset code."""
    from services import notifier

    org = notifier.org_name()
    _send_code_email(
        email,
        f"Your {org} password reset code",
        f"Your password reset code is {code}\n\n"
        f"Enter it on the password reset page to choose a new password. It expires in {CODE_TTL // 60} minutes.",
        f"You received this because a password reset was requested for your account on the {org} recruitment portal. "
        "If that wasn't you, you can ignore this email; your password has not been changed.",
    )


def _issue_code(email: str, deliver, purpose: Purpose) -> dict:
    """Email a fresh 6-digit code to the address (at most one per CODE_RESEND seconds) and store its hash."""
    now = int(time.time())
    with get_db() as db:
        prev = db.execute("SELECT sent_at FROM email_codes WHERE email = ?", (email,)).fetchone()
    if prev and now - prev["sent_at"] < CODE_RESEND:
        raise HTTPException(429, f"Please wait {CODE_RESEND - (now - prev['sent_at'])} seconds before requesting another code.")
    code = f"{secrets.randbelow(10**6):06d}"
    deliver(email, code)
    with get_db() as db:
        db.execute("DELETE FROM email_codes WHERE email = ?", (email,))
        db.execute(
            "INSERT INTO email_codes (email, code_hash, sent_at, expires_at) VALUES (?,?,?,?)",
            (email, _code_hash(email, code, purpose), now, now + CODE_TTL),
        )
    from services import notifier

    name, address = notifier.sender()
    return {"ok": True, "expires_in": CODE_TTL, "resend_in": CODE_RESEND, "sender_name": name or notifier.org_name(), "sender": address}


@router.post("/register/send-code")
def send_register_code(body: SendCodeIn):
    """Step 1 of sign-up: email a 6-digit code that proves the applicant owns the address."""
    email = body.email.lower()
    with get_db() as db:
        if db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise HTTPException(409, "An account with this email already exists")
    return _issue_code(email, lambda e, c: _deliver_code(e, c), "signup")


def _check_code(email: str, code: str, purpose: Purpose = "signup") -> None:
    """Consume a valid emailed code, or raise. Wrong guesses are counted (committed before raising)."""
    with get_db() as db:
        pending = db.execute("SELECT * FROM email_codes WHERE email = ?", (email,)).fetchone()
        if not pending or pending["expires_at"] < time.time():
            raise HTTPException(400, "Your verification code has expired. Request a new one.")
        if pending["attempts"] >= CODE_MAX_ATTEMPTS:
            raise HTTPException(429, "Too many incorrect codes. Request a new one.")
        ok = hmac.compare_digest(pending["code_hash"], _code_hash(email, code.strip(), purpose))
        if ok:
            db.execute("DELETE FROM email_codes WHERE email = ?", (email,))
        else:
            db.execute("UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?", (email,))
    if not ok:
        raise HTTPException(400, "Incorrect verification code")


@router.post("/register", status_code=201)
def register(body: RegisterIn):
    """Step 2 of sign-up: check the emailed code, then create the account.
    Always creates a candidate; HR/admin accounts are created by an admin."""
    validate_password_strength(body.password)
    email = body.email.lower()
    with get_db() as db:
        if db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise HTTPException(409, "An account with this email already exists")
    _check_code(email, body.code)
    with get_db() as db:
        new_id = db.execute(
            "INSERT INTO users (email, full_name, password_hash, role) VALUES (?,?,?,'candidate') RETURNING id",
            (email, body.full_name.strip(), hash_password(body.password)),
        ).fetchone()["id"]
        row = db.execute("SELECT * FROM users WHERE id = ?", (new_id,)).fetchone()
    user = public_user(row)
    return {"token": create_token(user), "user": user}


def _reset_account(email: str):
    """The active candidate account a password reset may change. Staff passwords are reset by an administrator,
    so a staff address gets the same answer as an unknown one."""
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if not row or row["role"] != "candidate":
        raise HTTPException(404, "There is no candidate account with this email address.")
    if not row["is_active"]:
        raise HTTPException(403, "This account has been deactivated. Contact an administrator.")
    return row


@router.post("/password-reset/send-code")
def send_reset_code(body: SendCodeIn):
    """Forgotten password, step 1: email a 6-digit code to the candidate's address."""
    email = body.email.lower()
    _reset_account(email)
    return _issue_code(email, lambda e, c: _deliver_reset_code(e, c), "reset")


@router.post("/password-reset")
def reset_password(body: PasswordResetIn):
    """Forgotten password, step 2: check the emailed code, set the new password and sign the candidate in."""
    validate_password_strength(body.new_password)
    email = body.email.lower()
    row = _reset_account(email)
    _check_code(email, body.code, "reset")
    with get_db() as db:
        db.execute("UPDATE users SET password_hash = ?, last_login = datetime('now') WHERE id = ?",
                   (hash_password(body.new_password), row["id"]))
        row = db.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
    user = public_user(row)
    return {"token": create_token(user), "user": user}


GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
_google_keys = None


def google_client_id() -> str:
    return os.environ.get("GOOGLE_CLIENT_ID", "").strip()


def _verify_google_token(credential: str) -> dict:
    """Check a Google Identity Services ID token's signature, audience, issuer and expiry; return its claims."""
    global _google_keys
    if _google_keys is None:
        _google_keys = jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", cache_keys=True)
    key = _google_keys.get_signing_key_from_jwt(credential)
    claims = jwt.decode(credential, key.key, algorithms=["RS256"], audience=google_client_id())
    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise jwt.InvalidIssuerError("not issued by Google")
    return claims


@router.get("/google/config")
def google_config():
    """Public: lets the sign-in pages show the Google button only when it is configured."""
    return {"client_id": google_client_id() or None}


@router.post("/google")
def google_login(body: GoogleIn):
    """Sign in or sign up with Google. Google has already verified the address, so no email code is needed.
    An existing account with the same email signs in; otherwise a candidate account is created."""
    if not google_client_id():
        raise HTTPException(503, "Google sign-in is not configured on the server (GOOGLE_CLIENT_ID).")
    try:
        claims = _verify_google_token(body.credential)
    except Exception:
        raise HTTPException(401, "Google sign-in failed. Please try again.")
    email = (claims.get("email") or "").lower()
    if not email or claims.get("email_verified") not in (True, "true"):
        raise HTTPException(401, "Your Google account's email address is not verified.")
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if row is None and body.portal == "staff":
            raise HTTPException(403, "There is no NDMA staff account for this Google address.")
        if row is None:
            name = (claims.get("name") or email.split("@")[0]).strip()[:100]
            new_id = db.execute(
                "INSERT INTO users (email, full_name, password_hash, role, google_sub) VALUES (?,?,?,'candidate',?) RETURNING id",
                (email, name, hash_password(secrets.token_urlsafe(32)), claims["sub"]),
            ).fetchone()["id"]
            row = db.execute("SELECT * FROM users WHERE id = ?", (new_id,)).fetchone()
        elif row["google_sub"] and row["google_sub"] != claims["sub"]:
            raise HTTPException(401, "This email is linked to a different Google account.")
        if not row["is_active"]:
            raise HTTPException(403, "This account has been deactivated. Contact an administrator.")
        check_portal(row["role"], body.portal)
        db.execute("UPDATE users SET last_login = datetime('now'), google_sub = ? WHERE id = ?", (claims["sub"], row["id"]))
        row = db.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
    user = public_user(row)
    return {"token": create_token(user), "user": user}


@router.post("/login")
def login(body: LoginIn, request: Request):
    email = body.email.strip().lower()
    key = f"{email}|{request.client.host if request.client else ''}"
    check_throttle(key)
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(body.password, row["password_hash"]):
            record_fail(key)
            raise HTTPException(401, "Invalid email or password")
        if not row["is_active"]:
            raise HTTPException(403, "This account has been deactivated. Contact an administrator.")
        check_portal(row["role"], body.portal)
        db.execute("UPDATE users SET last_login = datetime('now') WHERE id = ?", (row["id"],))
        row = db.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
    clear_fails(key)
    user = public_user(row)
    return {"token": create_token(user), "user": user}


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return user


@router.post("/change-password")
def change_password(body: PasswordChangeIn, user: dict = Depends(get_current_user)):
    validate_password_strength(body.new_password)
    with get_db() as db:
        row = db.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not verify_password(body.current_password, row["password_hash"]):
            raise HTTPException(400, "Current password is incorrect")
        db.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(body.new_password), user["id"]))
    return {"ok": True}
