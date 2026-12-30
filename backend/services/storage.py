"""Secure file storage for application documents.

Layout (created from database records, never hard-coded):
    <STORAGE_ROOT>/Advertisement_<id>/Post_<id>/Candidate_<id>/{NDMA_Form,CV,Other_Documents}/<random name>.<ext>

Only paths relative to STORAGE_ROOT are stored in the database, and they are never sent to the browser: files are
served through authenticated API endpoints. Every path is resolved and checked to stay inside STORAGE_ROOT.
"""
import base64
import os
import re
import secrets
import shutil
import zipfile
from io import BytesIO
from typing import Optional

from fastapi import HTTPException

STORAGE_ROOT = os.path.abspath(os.environ.get("STORAGE_ROOT") or os.path.join(os.path.dirname(__file__), "..", "..", "data", "NDMA_CV_SCREENING"))

FOLDERS = {"ndma_form": "NDMA_Form", "cv": "CV", "other": "Other_Documents"}

# extension -> MIME type; the content of every upload is checked against its claimed type
MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
}
EXT_FOR_MIME = {v: k for k, v in MIME.items()}
DATA_URL_RE = re.compile(r"^data:([\w.+/-]+);base64,([A-Za-z0-9+/=\s]+)$")


def _sniff(data: bytes) -> Optional[str]:
    """MIME type from the file's magic bytes (not its name)."""
    if data.startswith(b"%PDF-"):
        return MIME["pdf"]
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return MIME["png"]
    if data.startswith(b"\xff\xd8\xff"):
        return MIME["jpg"]
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return MIME["webp"]
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(BytesIO(data)) as z:
                if "word/document.xml" in z.namelist():
                    return MIME["docx"]
        except zipfile.BadZipFile:
            return None
    return None


def decode_data_url(data_url: str, allowed: tuple[str, ...], max_bytes: int, what: str = "file") -> tuple[bytes, str]:
    """Decode a base64 data URL and verify size and real content type. Returns (bytes, mime)."""
    m = DATA_URL_RE.match(data_url or "")
    if not m:
        raise HTTPException(400, f"The {what} could not be read")
    try:
        data = base64.b64decode(m.group(2), validate=False)
    except ValueError:
        raise HTTPException(400, f"The {what} could not be read")
    if not data:
        raise HTTPException(400, f"The {what} is empty")
    if len(data) > max_bytes:
        limit = f"{max_bytes / (1024 * 1024):g} MB" if max_bytes >= 1024 * 1024 else f"{round(max_bytes / 1024)} KB"
        raise HTTPException(413, f"The {what} is larger than {limit}")
    mime = _sniff(data)
    if mime is None or mime not in allowed:
        names = ", ".join(sorted({EXT_FOR_MIME[a].upper() for a in allowed}))
        raise HTTPException(400, f"The {what} must be a {names} file")
    return data, mime


def _resolve(rel_path: str) -> str:
    """Absolute path for a stored relative path, refusing anything outside STORAGE_ROOT."""
    full = os.path.realpath(os.path.join(STORAGE_ROOT, rel_path))
    root = os.path.realpath(STORAGE_ROOT)
    if os.path.commonpath([full, root]) != root:
        raise HTTPException(400, "Invalid file path")
    return full


def post_dir(ad_id: int, post_id: int) -> str:
    return os.path.join(f"Advertisement_{int(ad_id):03d}", f"Post_{int(post_id):03d}")


def candidate_dir(ad_id: int, post_id: int, candidate_id: int) -> str:
    return os.path.join(post_dir(ad_id, post_id), f"Candidate_{int(candidate_id):03d}")


def profile_dir(candidate_id: int) -> str:
    """A candidate's own documents (kept with their profile; copied into each application they submit)."""
    return os.path.join("Candidate_Profiles", f"Candidate_{int(candidate_id):03d}")


def copy(rel_path: str, mime: str, rel_dir: str, kind: str, stem: str = "") -> str:
    """Copy a stored file into another folder (e.g. a profile document into an application); returns the new path."""
    return save(rel_dir, kind, read(rel_path), mime, stem)


def ensure_dir(rel_dir: str, with_candidate_folders: bool = False) -> None:
    full = _resolve(rel_dir)
    os.makedirs(full, exist_ok=True)
    if with_candidate_folders:
        for name in FOLDERS.values():
            os.makedirs(os.path.join(full, name), exist_ok=True)


def save(rel_dir: str, kind: str, data: bytes, mime: str, stem: str = "") -> str:
    """Write bytes under <rel_dir>/<folder for kind>/ with a server-generated name; returns the relative path."""
    folder = FOLDERS.get(kind, FOLDERS["other"])
    safe_stem = re.sub(r"[^a-z0-9]+", "_", stem.lower()).strip("_")[:30]
    name = f"{safe_stem + '_' if safe_stem else ''}{secrets.token_hex(8)}.{EXT_FOR_MIME[mime]}"
    rel = os.path.join(rel_dir, folder, name)
    full = _resolve(rel)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "wb") as f:
        f.write(data)
    return rel.replace("\\", "/")


def read(rel_path: str) -> bytes:
    full = _resolve(rel_path)
    if not os.path.isfile(full):
        raise HTTPException(404, "The file is no longer available")
    with open(full, "rb") as f:
        return f.read()


def read_data_url(rel_path: str, mime: str) -> str:
    return f"data:{mime};base64,{base64.b64encode(read(rel_path)).decode()}"


def delete(rel_path: str) -> None:
    try:
        os.remove(_resolve(rel_path))
    except (FileNotFoundError, HTTPException):
        pass


def delete_dir(rel_dir: str) -> None:
    full = _resolve(rel_dir)
    if full != os.path.realpath(STORAGE_ROOT):
        shutil.rmtree(full, ignore_errors=True)
