import sqlite3

import pytest

import db


def test_add_and_get_person():
    pid = db.add_person("Asha", "21CS001", "CSE")
    assert db.get_person(pid) == {"id": pid, "name": "Asha", "roll_number": "21CS001", "branch": "CSE"}


def test_fields_are_trimmed():
    pid = db.add_person("  Asha  ", " 21CS001 ", " CSE ")
    person = db.get_person(pid)
    assert (person["name"], person["roll_number"], person["branch"]) == ("Asha", "21CS001", "CSE")
    assert db.get_by_roll("  21CS001  ")["id"] == pid


def test_duplicate_roll_number_is_rejected():
    db.add_person("Asha", "21CS001", "CSE")
    with pytest.raises(sqlite3.IntegrityError):
        db.add_person("Someone Else", "21CS001", "ECE")


def test_missing_lookups_return_none():
    assert db.get_person(999) is None
    assert db.get_by_roll("NOPE") is None


def test_list_people_sorted_case_insensitively():
    for name, roll in [("charlie", "3"), ("Bob", "2"), ("alice", "1")]:
        db.add_person(name, roll, "CSE")
    assert [p["name"] for p in db.list_people()] == ["alice", "Bob", "charlie"]


def test_delete_person():
    pid = db.add_person("Asha", "21CS001", "CSE")
    db.delete_person(pid)
    assert db.get_person(pid) is None
    assert db.list_people() == []


def test_database_file_created_in_data_folder(isolated_data):
    db.list_people()
    assert (isolated_data / "people.db").exists()
