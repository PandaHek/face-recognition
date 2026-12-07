from datetime import datetime

import attendance
import db

ASHA = {"id": 1, "name": "Asha", "roll_number": "21CS001", "branch": "CSE"}
BOB = {"id": 2, "name": "Bob", "roll_number": "21CS002", "branch": "ECE"}
MON = datetime(2026, 12, 7, 9, 15, 0)


def test_empty_day():
    assert attendance.read_day(MON) == []


def test_mark_writes_csv_with_header():
    assert attendance.mark(ASHA, MON) is True
    path = db.DATA / "attendance" / "2026-12-07.csv"
    lines = path.read_text(encoding="utf-8").splitlines()
    assert lines == ["roll_number,name,branch,time", "21CS001,Asha,CSE,09:15:00"]


def test_same_person_marked_once_per_day():
    assert attendance.mark(ASHA, MON) is True
    assert attendance.mark(ASHA, MON.replace(hour=14)) is False
    assert len(attendance.read_day(MON)) == 1


def test_multiple_people_same_day():
    attendance.mark(ASHA, MON)
    attendance.mark(BOB, MON.replace(minute=20))
    assert [r["name"] for r in attendance.read_day(MON)] == ["Asha", "Bob"]


def test_new_day_gets_new_file():
    attendance.mark(ASHA, MON)
    tue = MON.replace(day=8)
    assert attendance.mark(ASHA, tue) is True
    assert len(attendance.read_day(tue)) == 1


def test_names_with_commas_and_unicode_round_trip():
    person = {**ASHA, "name": "Rao, Anjali – ராஜ்"}
    attendance.mark(person, MON)
    assert attendance.read_day(MON)[0]["name"] == "Rao, Anjali – ராஜ்"
