"""SQLite helpers for missing-person cases."""

import sqlite3
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
CASES_DIR = DATA / "cases"
DB_PATH = DATA / "cases.db"


def connect():
    DATA.mkdir(parents=True, exist_ok=True)
    CASES_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS cases (
            id INTEGER PRIMARY KEY,
            case_id TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            last_seen TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )
    return conn


def add_case(case_id, name, last_seen="", notes=""):
    now = datetime.now().isoformat(timespec="seconds")
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO cases (case_id, name, last_seen, notes, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                case_id.strip(),
                name.strip(),
                (last_seen or "").strip(),
                (notes or "").strip(),
                now,
            ),
        )
        return cur.lastrowid


def get_case(case_id):
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM cases WHERE case_id = ?", (case_id.strip(),)
        ).fetchone()
    return dict(row) if row else None


def list_cases():
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM cases ORDER BY created_at DESC"
        ).fetchall()
    return [dict(row) for row in rows]


def case_folder(case_id):
    folder = CASES_DIR / case_id.strip()
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "photos").mkdir(exist_ok=True)
    (folder / "videos").mkdir(exist_ok=True)
    (folder / "snapshots").mkdir(exist_ok=True)
    return folder


def list_photos(case_id):
    folder = CASES_DIR / case_id.strip() / "photos"
    if not folder.exists():
        return []
    return sorted(p.name for p in folder.iterdir() if p.is_file())
