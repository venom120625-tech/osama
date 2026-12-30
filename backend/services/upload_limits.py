"""What a candidate may upload to their profile and to an application.

Each candidate keeps the limits in force when they signed up, and their saved documents are never changed:
  before NEW_LIMITS_FROM               PREVIOUS: 5 MB per file, 20 files per profile / 16 per application
  NEW_LIMITS_FROM to DOC_LIMITS_FROM   NEW:      2.2 MB per file, 5 supporting documents
  from DOC_LIMITS_FROM                 CURRENT:  supporting documents 300 KB each and 3 MB combined, 5 of them;
                                                 the CV keeps 2.2 MB
"""
from dataclasses import dataclass

from fastapi import HTTPException

KB = 1024
MB = 1024 * KB
NEW_LIMITS_FROM = "2026-10-08 05:33:35"  # UTC, as stored in users.created_at: when the 2.2 MB limits went live
DOC_LIMITS_FROM = "2026-10-08 10:04:47"  # UTC: when the 300 KB / 3 MB limits for supporting documents went live
PHOTO_MAX_BYTES = 2 * MB  # for everyone; the browser resizes the photograph to a few dozen KB anyway
UNCOUNTED_DOCS = ("photo", "cv", "ndma_form")  # have their own place; the new limit counts only supporting documents


@dataclass(frozen=True)
class Limits:
    max_bytes: int  # any one file other than the photograph (the CV)
    max_profile_docs: int
    max_app_docs: int
    supporting_only: bool  # new limits count supporting documents only; the previous ones counted every file
    replaces_rejected: bool  # an application's corrected copy of a rejected document replaces it, so it never hits the limit
    doc_max_bytes: int = 0  # one supporting document (0: same as max_bytes)
    max_total_bytes: int = 0  # all supporting documents together, per profile and per application (0: no limit)

    def max_bytes_for(self, doc_type: str) -> int:
        if doc_type == "photo":
            return PHOTO_MAX_BYTES
        return self.max_bytes if doc_type in UNCOUNTED_DOCS else (self.doc_max_bytes or self.max_bytes)

    def check_total(self, docs, adding: int, replacing=()) -> None:
        """Refuse a supporting document that would take the combined size over the limit."""
        if not self.max_total_bytes:
            return
        gone = {d["id"] for d in replacing}
        used = sum(d["size"] for d in docs if d["doc_type"] not in UNCOUNTED_DOCS and d["id"] not in gone)
        if used + adding > self.max_total_bytes:
            left = max(0, self.max_total_bytes - used)
            raise HTTPException(400, f"Supporting documents can take up to {fmt(self.max_total_bytes)} in total. "
                                     f"You have {fmt(left)} left and this file is {fmt(adding)}; remove a document or upload a smaller copy.")

    def counted(self, docs) -> list:
        """The documents that count towards the limit."""
        return [d for d in docs if not self.supporting_only or d["doc_type"] not in UNCOUNTED_DOCS]

    def exempt(self, doc_type: str) -> bool:
        """An upload that never counts towards the limit."""
        return self.supporting_only and doc_type in UNCOUNTED_DOCS

    def public(self) -> dict:
        """What the candidate portal shows (the previous limits never showed a document count)."""
        return {"max_bytes": self.max_bytes, "max_docs": self.max_profile_docs if self.supporting_only else None,
                "doc_max_bytes": self.doc_max_bytes or self.max_bytes, "max_total_bytes": self.max_total_bytes or None}


def fmt(n: int) -> str:
    """300 KB, 2.2 MB, 3 MB."""
    return f"{n / MB:g} MB" if n >= MB else f"{max(1, round(n / KB))} KB"


CURRENT = Limits(max_bytes=round(2.2 * MB), max_profile_docs=5, max_app_docs=5, supporting_only=True, replaces_rejected=True,
                 doc_max_bytes=300 * KB, max_total_bytes=3 * MB)
NEW = Limits(max_bytes=round(2.2 * MB), max_profile_docs=5, max_app_docs=5, supporting_only=True, replaces_rejected=True)
PREVIOUS = Limits(max_bytes=5 * MB, max_profile_docs=20, max_app_docs=16, supporting_only=False, replaces_rejected=False)
# request-size cap for a base64 file; each candidate's own limit is checked once it is decoded
DATA_URL_MAX_CHARS = max(NEW.max_bytes, PREVIOUS.max_bytes) * 4 // 3 + 200


def for_user(user: dict) -> Limits:
    signed_up = user.get("created_at") or ""
    return CURRENT if signed_up >= DOC_LIMITS_FROM else NEW if signed_up >= NEW_LIMITS_FROM else PREVIOUS
