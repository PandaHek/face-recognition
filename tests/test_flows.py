"""End-to-end tests of the interactive flows with a fake webcam."""

import cv2
import numpy as np
import pytest

import attendance
import db
import enroll
import faces
import main
import recognize

BLANK = np.zeros((480, 640, 3), np.uint8)


def photo_count(person_id):
    return len(list((db.FACES / str(person_id)).glob("*.jpg")))


# ---------- enroll ----------

def test_enroll_happy_path(answers, fake_camera, face_frames, capsys):
    answers("Asha", "21CS001", "CSE")
    cam = fake_camera(face_frames)
    enroll.enroll()
    person = db.get_by_roll("21CS001")
    assert person["name"] == "Asha"
    assert photo_count(person["id"]) == faces.SAMPLES_PER_PERSON
    assert db.MODEL.exists()
    assert cam.released
    assert "Enrolled Asha" in capsys.readouterr().out


def test_enroll_empty_field_raises(answers):
    answers("Asha", "   ")
    with pytest.raises(ValueError, match="cannot be empty"):
        enroll.enroll()
    assert db.list_people() == []


def test_enroll_duplicate_roll_number(answers, fake_camera, face_frames, capsys):
    db.add_person("Asha", "21CS001", "CSE")
    answers("Other", "21CS001", "ECE")
    cam = fake_camera(face_frames)
    enroll.enroll()
    assert "already enrolled" in capsys.readouterr().out
    assert cam.reads == 0
    assert len(db.list_people()) == 1


def test_enroll_without_camera_rolls_back(answers, fake_camera, capsys):
    answers("Asha", "21CS001", "CSE")
    fake_camera([], opened=False)
    enroll.enroll()
    assert "No camera found" in capsys.readouterr().out
    assert db.list_people() == []


def test_enroll_with_no_face_visible_rolls_back(answers, fake_camera, capsys):
    answers("Asha", "21CS001", "CSE")
    fake_camera([BLANK] * 50)
    enroll.enroll()
    out = capsys.readouterr().out
    assert "Camera stopped" in out and "At least 10" in out
    assert db.list_people() == []
    assert not (db.FACES / "1").exists()


def test_enroll_ignores_frames_with_two_faces(answers, fake_camera, astronaut_bgr):
    answers("Asha", "21CS001", "CSE")
    two = np.hstack([astronaut_bgr, astronaut_bgr])
    fake_camera([two] * 100)
    enroll.enroll()
    assert db.list_people() == []  # never exactly one face -> no samples


def test_enroll_accepts_partial_capture_of_at_least_10(answers, fake_camera, face_frames):
    # Frame gap of 4 means one sample every 5 frames: 60 frames -> 12 samples.
    answers("Asha", "21CS001", "CSE")
    fake_camera(face_frames[:60])
    enroll.enroll()
    person = db.get_by_roll("21CS001")
    assert person is not None
    assert 10 <= photo_count(person["id"]) < faces.SAMPLES_PER_PERSON


def test_enroll_cancelled_with_ctrl_c_leaves_no_trace(answers, fake_camera, face_frames):
    """Ctrl+C halfway through capture should behave like Esc: nothing saved."""
    answers("Asha", "21CS001", "CSE")
    cam = fake_camera(face_frames, raise_after=20)
    with pytest.raises(KeyboardInterrupt):
        enroll.enroll()
    assert cam.released
    assert db.get_by_roll("21CS001") is None
    assert not (db.FACES / "1").exists()


# ---------- recognize ----------

@pytest.fixture
def drawn_text(monkeypatch):
    texts = []
    real = cv2.putText

    def spy(img, text, *args, **kwargs):
        texts.append(text)
        return real(img, text, *args, **kwargs)

    monkeypatch.setattr(cv2, "putText", spy)
    return texts


@pytest.fixture
def enrolled_asha(answers, fake_camera, face_frames):
    answers("Asha", "21CS001", "CSE")
    fake_camera(face_frames)
    enroll.enroll()
    return db.get_by_roll("21CS001")


def test_recognize_without_model(capsys):
    recognize.recognize()
    assert "Nobody is enrolled" in capsys.readouterr().out


def test_recognize_without_camera(enrolled_asha, fake_camera, capsys):
    fake_camera([], opened=False)
    recognize.recognize()
    assert "No camera found" in capsys.readouterr().out


def test_recognize_known_person(enrolled_asha, fake_camera, face_frames, drawn_text):
    fake_camera(face_frames[150:160])  # frames not used for enrollment samples
    recognize.recognize()
    assert {"Asha", "21CS001", "CSE"} <= set(drawn_text)
    # Real face recognized in all 10 frames. The Haar cascade also fires a
    # false positive on the spacesuit in one frame; LBPH scores it ~122
    # (> threshold), so it is correctly drawn as "Unknown" rather than "Asha".
    assert drawn_text.count("Asha") == 10


def test_recognize_strict_threshold_gives_unknown(enrolled_asha, fake_camera, face_frames, drawn_text, monkeypatch):
    monkeypatch.setattr(faces, "MATCH_THRESHOLD", 0)
    fake_camera(face_frames[150:155])
    recognize.recognize()
    assert "Unknown" in drawn_text and "Asha" not in drawn_text


def test_recognize_labels_every_face_in_frame(enrolled_asha, fake_camera, astronaut_bgr, drawn_text):
    fake_camera([np.hstack([astronaut_bgr, astronaut_bgr])])
    recognize.recognize()
    assert drawn_text.count("Asha") == 2


def test_recognize_quits_on_q(enrolled_asha, fake_camera, face_frames, monkeypatch):
    cam = fake_camera(face_frames)
    monkeypatch.setattr(cv2, "waitKey", lambda *a: ord("q"))
    recognize.recognize()
    assert cam.reads == 1 and cam.released


# ---------- main menu ----------

def test_menu_invalid_choice_then_quit(answers, capsys):
    answers("9", "6")
    main.main()
    assert "Choose 1 to 6." in capsys.readouterr().out


def test_menu_reports_value_errors_instead_of_crashing(answers, capsys):
    answers("1", "", "6")  # empty name
    main.main()
    assert "cannot be empty" in capsys.readouterr().out


def test_list_people_empty_and_populated(enrolled_asha, capsys):
    capsys.readouterr()
    main._list_people()
    assert f"Asha  |  21CS001  |  CSE  |  {faces.SAMPLES_PER_PERSON} photos" in capsys.readouterr().out


def test_remove_person_retrains_and_deletes_photos(enrolled_asha, answers, capsys):
    answers("21CS001")
    main._remove_person()
    assert "Removed Asha. Model now uses 0 photos." in capsys.readouterr().out
    assert db.list_people() == []
    assert not (db.FACES / str(enrolled_asha["id"])).exists()
    assert not db.MODEL.exists()


def test_remove_unknown_roll_number(answers, capsys):
    answers("NOPE")
    main._remove_person()
    assert "No one with that roll number." in capsys.readouterr().out


# ---------- attendance via recognition ----------

def test_recognize_marks_attendance_once(enrolled_asha, fake_camera, face_frames, capsys):
    fake_camera(face_frames[150:170])
    recognize.recognize()
    fake_camera(face_frames[170:190])  # second session the same day
    recognize.recognize()
    rows = attendance.read_day()
    assert [r["roll_number"] for r in rows] == ["21CS001"]
    assert capsys.readouterr().out.count("Marked present: Asha") == 1


def test_no_attendance_before_label_is_confirmed(enrolled_asha, fake_camera, face_frames):
    import smoothing
    fake_camera(face_frames[150:150 + smoothing.WINDOW - 1])  # one frame short
    recognize.recognize()
    assert attendance.read_day() == []


def test_unknown_faces_never_marked(enrolled_asha, fake_camera, face_frames, monkeypatch):
    monkeypatch.setattr(faces, "MATCH_THRESHOLD", 0)
    fake_camera(face_frames[150:170])
    recognize.recognize()
    assert attendance.read_day() == []


def test_show_attendance_menu(enrolled_asha, fake_camera, face_frames, capsys):
    main._show_attendance()
    assert "No one has been marked present today." in capsys.readouterr().out
    fake_camera(face_frames[150:160])
    recognize.recognize()
    capsys.readouterr()
    main._show_attendance()
    out = capsys.readouterr().out
    assert "Present today: 1" in out and "21CS001  |  Asha  |  CSE" in out
