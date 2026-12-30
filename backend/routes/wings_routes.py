"""Wings of the organisation. Every Executive Director account and every post belongs to a wing; an Executive
Director sees only the posts (and their applications) of their own wing. Administrators keep the list of wings."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth.db import get_db
from auth.security import STAFF_ROLES, require_roles

router = APIRouter(prefix="/api/wings", tags=["wings"])
ADMIN = require_roles("admin")


class WingIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


def _check_name(db, name: str, excluding: int = 0) -> str:
    name = " ".join(name.split())
    if len(name) < 2:
        raise HTTPException(400, "Enter the wing's name")
    if db.execute("SELECT 1 FROM wings WHERE LOWER(name) = LOWER(?) AND id != ?", (name, excluding)).fetchone():
        raise HTTPException(409, "A wing with this name already exists")
    return name


def _get(db, wing_id: int):
    row = db.execute("SELECT * FROM wings WHERE id = ?", (wing_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Wing not found")
    return row


@router.get("")
def list_wings(user: dict = Depends(require_roles(*STAFF_ROLES))):
    """Every wing, alphabetically, with how many staff accounts and posts belong to it."""
    with get_db() as db:
        return [dict(r) for r in db.execute(
            """SELECT w.id, w.name,
                      (SELECT COUNT(*) FROM users u WHERE u.wing_id = w.id) AS user_count,
                      (SELECT COUNT(*) FROM posts p WHERE p.wing_id = w.id) AS post_count
               FROM wings w ORDER BY LOWER(w.name), w.id"""
        )]


@router.post("", status_code=201)
def create_wing(body: WingIn, user: dict = Depends(ADMIN)):
    with get_db() as db:
        name = _check_name(db, body.name)
        new_id = db.execute("INSERT INTO wings (name) VALUES (?) RETURNING id", (name,)).fetchone()["id"]
    return {"id": new_id, "name": name, "user_count": 0, "post_count": 0}


@router.put("/{wing_id}")
def rename_wing(wing_id: int, body: WingIn, user: dict = Depends(ADMIN)):
    with get_db() as db:
        _get(db, wing_id)
        name = _check_name(db, body.name, excluding=wing_id)
        db.execute("UPDATE wings SET name = ? WHERE id = ?", (name, wing_id))
    return {"ok": True, "name": name}


@router.delete("/{wing_id}")
def delete_wing(wing_id: int, user: dict = Depends(ADMIN)):
    """Only a wing with no accounts and no posts can be deleted, so no Executive Director silently loses access."""
    with get_db() as db:
        _get(db, wing_id)
        users = db.execute("SELECT COUNT(*) AS n FROM users WHERE wing_id = ?", (wing_id,)).fetchone()["n"]
        posts = db.execute("SELECT COUNT(*) AS n FROM posts WHERE wing_id = ?", (wing_id,)).fetchone()["n"]
        if users or posts:
            raise HTTPException(409, f"This wing still has {users} account(s) and {posts} post(s). Move them to another wing first.")
        db.execute("DELETE FROM wings WHERE id = ?", (wing_id,))
    return {"ok": True}


def check_wing(db, wing_id) -> None:
    """400 unless wing_id is empty or an existing wing (used when saving accounts and posts)."""
    if wing_id is not None and not db.execute("SELECT 1 FROM wings WHERE id = ?", (wing_id,)).fetchone():
        raise HTTPException(400, "Unknown wing")
