from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from auth.db import get_db
from auth.security import ROLES, hash_password, public_user, require_roles, validate_password_strength
from routes.wings_routes import check_wing
from services import storage

router = APIRouter(prefix="/api/users", tags=["users"], dependencies=[Depends(require_roles("admin"))])


# designations of staff accounts (the User Management page offers the same list)
DESIGNATIONS = ("Executive Director", "Senior Manager", "Manager", "Deputy Manager", "Assistant Manager")


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str
    role: str
    wing_id: Optional[int] = None
    designation: str = ""


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    role: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None
    wing_id: Optional[int] = None  # sent as null to clear the wing
    designation: Optional[str] = None


def _staff_fields(db, role: str, wing_id: Optional[int], designation: str) -> tuple[Optional[int], str]:
    """Validated wing and designation for an account with this role (candidates have neither)."""
    if role == "candidate":
        return None, ""
    if designation and designation not in DESIGNATIONS:
        raise HTTPException(400, "Invalid designation")
    check_wing(db, wing_id)
    if role == "ed" and wing_id is None:
        raise HTTPException(400, "Choose the wing of this Executive Director")
    return wing_id, designation


def _admin_count(db, excluding: int = 0) -> int:
    return db.execute("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND is_active=1 AND id != ?", (excluding,)).fetchone()["n"]


@router.get("")
def list_users():
    with get_db() as db:
        return [public_user(r) for r in db.execute("SELECT * FROM users ORDER BY created_at DESC, id DESC")]


@router.post("", status_code=201)
def create_user(body: UserCreate):
    if body.role not in ROLES:
        raise HTTPException(400, "Invalid role")
    validate_password_strength(body.password)
    with get_db() as db:
        if db.execute("SELECT 1 FROM users WHERE email = ?", (body.email.lower(),)).fetchone():
            raise HTTPException(409, "An account with this email already exists")
        wing_id, designation = _staff_fields(db, body.role, body.wing_id, body.designation)
        new_id = db.execute(
            "INSERT INTO users (email, full_name, password_hash, role, wing_id, designation) VALUES (?,?,?,?,?,?) RETURNING id",
            (body.email.lower(), body.full_name.strip(), hash_password(body.password), body.role, wing_id, designation),
        ).fetchone()["id"]
        return public_user(db.execute("SELECT * FROM users WHERE id = ?", (new_id,)).fetchone())


@router.patch("/{user_id}")
def update_user(user_id: int, body: UserUpdate, me: dict = Depends(require_roles("admin"))):
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(404, "User not found")
        if body.role is not None and body.role not in ROLES:
            raise HTTPException(400, "Invalid role")
        loses_admin = row["role"] == "admin" and ((body.role is not None and body.role != "admin") or body.is_active is False)
        if loses_admin and _admin_count(db, excluding=user_id) == 0:
            raise HTTPException(400, "At least one active administrator is required")
        if user_id == me["id"] and body.is_active is False:
            raise HTTPException(400, "You cannot deactivate your own account")
        role = body.role if body.role is not None else row["role"]
        wing_id, designation = _staff_fields(
            db, role, body.wing_id if "wing_id" in body.model_fields_set else row["wing_id"],
            body.designation if body.designation is not None else row["designation"],
        )
        if body.password:
            validate_password_strength(body.password)
            db.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(body.password), user_id))
        if body.full_name is not None:
            db.execute("UPDATE users SET full_name = ? WHERE id = ?", (body.full_name.strip(), user_id))
        if body.role is not None:
            db.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
        db.execute("UPDATE users SET wing_id = ?, designation = ? WHERE id = ?", (wing_id, designation, user_id))
        if body.is_active is not None:
            db.execute("UPDATE users SET is_active = ? WHERE id = ?", (int(body.is_active), user_id))
        return public_user(db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


@router.delete("/{user_id}")
def delete_user(user_id: int, me: dict = Depends(require_roles("admin"))):
    if user_id == me["id"]:
        raise HTTPException(400, "You cannot delete your own account")
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(404, "User not found")
        if row["role"] == "admin" and _admin_count(db, excluding=user_id) == 0:
            raise HTTPException(400, "At least one active administrator is required")
        folders = [r["storage_dir"] for r in db.execute("SELECT storage_dir FROM applications WHERE user_id = ?", (user_id,))]
        folders += [storage.profile_dir(r["id"]) for r in db.execute("SELECT id FROM candidate_profiles WHERE user_id = ?", (user_id,))]
        db.execute("DELETE FROM users WHERE id = ?", (user_id,))
    for folder in folders:  # applications and profile are removed with the user; remove their stored files too
        if folder:
            storage.delete_dir(folder)
    return {"ok": True}
