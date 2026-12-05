import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
FACES = DATA / "faces"
MODEL = DATA / "model.yml"
DB_PATH = DATA / "people.db"


def connect():
    DATA.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS people (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            roll_number TEXT NOT NULL UNIQUE,
            branch TEXT NOT NULL
        )
        """
    )
    return conn


def add_person(name, roll_number, branch):
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO people (name, roll_number, branch) VALUES (?, ?, ?)",
            (name.strip(), roll_number.strip(), branch.strip()),
        )
        return cur.lastrowid


def get_person(person_id):
    with connect() as conn:
        row = conn.execute("SELECT * FROM people WHERE id = ?", (person_id,)).fetchone()
    return dict(row) if row else None


def get_by_roll(roll_number):
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM people WHERE roll_number = ?", (roll_number.strip(),)
        ).fetchone()
    return dict(row) if row else None


def list_people():
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM people ORDER BY name COLLATE NOCASE"
        ).fetchall()
    return [dict(row) for row in rows]


def delete_person(person_id):
    with connect() as conn:
        conn.execute("DELETE FROM people WHERE id = ?", (person_id,))
