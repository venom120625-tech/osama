"""Reset a user's password from the command line.

Usage (from the backend folder):
    python reset_password.py admin@talentlens.local NewPass123
"""
import sys

from auth.db import get_db, init_db
from auth.security import hash_password, validate_password_strength

if len(sys.argv) != 3:
    sys.exit("Usage: python reset_password.py <email> <new-password>")

email, password = sys.argv[1].lower(), sys.argv[2]
validate_password_strength(password)
init_db()
with get_db() as db:
    cur = db.execute("UPDATE users SET password_hash = ?, is_active = 1 WHERE email = ?", (hash_password(password), email))
    if cur.rowcount == 0:
        sys.exit(f"No user found with email {email}")
print(f"Password updated for {email}. You can sign in now.")
