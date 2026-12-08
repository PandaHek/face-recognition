"""Attendance log: one CSV per day in data/attendance/YYYY-MM-DD.csv."""

import csv
from datetime import datetime

import db

FIELDS = ["roll_number", "name", "branch", "time"]


def _path(day):
    return db.DATA / "attendance" / f"{day:%Y-%m-%d}.csv"


def read_day(day=None):
    path = _path(day or datetime.now())
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def days():
    """Dates (newest first) that have an attendance file."""
    folder = db.DATA / "attendance"
    if not folder.exists():
        return []
    found = []
    for path in folder.glob("*.csv"):
        try:
            found.append(datetime.strptime(path.stem, "%Y-%m-%d").date())
        except ValueError:
            continue
    return sorted(found, reverse=True)


def absent(people, rows):
    """Enrolled people who have no row in `rows` (matched by roll number)."""
    present = {row["roll_number"] for row in rows}
    return [p for p in people if p["roll_number"] not in present]


def mark(person, now=None):
    """Record the person as present today. Returns True if newly marked,
    False if they were already marked earlier today."""
    now = now or datetime.now()
    if any(row["roll_number"] == person["roll_number"] for row in read_day(now)):
        return False
    path = _path(now)
    path.parent.mkdir(parents=True, exist_ok=True)
    new_file = not path.exists()
    with path.open("a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        if new_file:
            writer.writeheader()
        writer.writerow({
            "roll_number": person["roll_number"],
            "name": person["name"],
            "branch": person["branch"],
            "time": f"{now:%H:%M:%S}",
        })
    return True
