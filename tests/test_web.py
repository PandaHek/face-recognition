"""Flask API tests using the test client (no browser, no webcam)."""

import base64
import io

import cv2
import numpy as np
import pytest

import db
import faces
from conftest import augment

web_app = pytest.importorskip("web.app")


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(web_app, "_smoother", web_app.smoothing.LabelSmoother())
    monkeypatch.setattr(web_app, "_recognizer", None)
    monkeypatch.setattr(web_app, "_recognizer_mtime", None)
    web_app.app.config["TESTING"] = True
    return web_app.app.test_client()


def data_url(bgr):
    ok, buf = cv2.imencode(".jpg", bgr)
    assert ok
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def jpeg_file(bgr, name="p.jpg"):
    ok, buf = cv2.imencode(".jpg", bgr)
    return (io.BytesIO(buf.tobytes()), name)


@pytest.fixture
def camera_frames(astronaut_bgr):
    return [data_url(augment(astronaut_bgr, i)) for i in range(12)]


def enroll_camera(client, frames, roll="21CS001", name="Asha"):
    return client.post(
        "/api/enroll/camera",
        json={"name": name, "roll_number": roll, "branch": "CSE", "frames": frames},
    )


# ---------- pages and listing ----------

def test_index_page_loads(client):
    res = client.get("/")
    assert res.status_code == 200
    assert b"<html" in res.data.lower()


def test_people_empty(client):
    assert client.get("/api/people").get_json() == {"ok": True, "people": []}


# ---------- enrollment ----------

def test_camera_enroll_happy_path(client, camera_frames):
    res = enroll_camera(client, camera_frames)
    body = res.get_json()
    assert res.status_code == 200 and body["ok"]
    assert body["person"]["roll_number"] == "21CS001"
    assert faces.sample_count(body["person"]["id"]) == body["saved"]
    assert db.MODEL.exists()


def test_camera_enroll_requires_fields(client, camera_frames):
    res = client.post("/api/enroll/camera", json={"name": "Asha", "frames": camera_frames})
    assert res.status_code == 400
    assert "required" in res.get_json()["error"]


def test_camera_enroll_needs_enough_frames(client, camera_frames):
    res = enroll_camera(client, camera_frames[:3])
    assert res.status_code == 400
    assert db.list_people() == []


def test_camera_enroll_rejects_frames_without_faces(client):
    blank = data_url(np.full((480, 640, 3), 120, np.uint8))
    res = enroll_camera(client, [blank] * 12)
    assert res.status_code == 400
    assert "clear face" in res.get_json()["error"]
    assert db.list_people() == []


def test_duplicate_roll_number_rejected(client, camera_frames):
    enroll_camera(client, camera_frames)
    res = enroll_camera(client, camera_frames, name="Other")
    assert res.status_code == 400
    assert "already enrolled" in res.get_json()["error"]


def test_same_face_under_new_roll_number_rejected(client, camera_frames):
    enroll_camera(client, camera_frames)
    res = enroll_camera(client, camera_frames, roll="21CS999", name="Impostor")
    assert res.status_code == 400
    assert "already enrolled as Asha" in res.get_json()["error"]
    assert len(db.list_people()) == 1


def test_gallery_enroll_rejects_images_without_faces(client):
    blank = np.full((300, 300, 3), 200, np.uint8)
    res = client.post(
        "/api/enroll/gallery",
        data={"name": "Asha", "roll_number": "1", "branch": "CSE",
              "photos": [jpeg_file(blank, f"{i}.jpg") for i in range(3)]},
        content_type="multipart/form-data",
    )
    assert res.status_code == 400
    assert db.list_people() == []


def test_gallery_enroll_needs_three_photos_with_faces(client, astronaut_bgr):
    photos = [jpeg_file(augment(astronaut_bgr, i), f"{i}.jpg") for i in range(2)]
    res = client.post(
        "/api/enroll/gallery",
        data={"name": "Asha", "roll_number": "1", "branch": "CSE", "photos": photos},
        content_type="multipart/form-data",
    )
    assert res.status_code == 400
    assert "need at least 3" in res.get_json()["error"]


def test_gallery_enroll_pads_without_copies(client, astronaut_bgr):
    photos = [jpeg_file(augment(astronaut_bgr, i), f"{i}.jpg") for i in range(3)]
    body = client.post(
        "/api/enroll/gallery",
        data={"name": "Asha", "roll_number": "1", "branch": "CSE", "photos": photos},
        content_type="multipart/form-data",
    ).get_json()
    assert body["ok"] and body["unique"] == 3 and body["saved"] == faces.SAMPLES_PER_PERSON
    # all 25 sample files differ, so training keeps every one
    assert body["trained"] == faces.SAMPLES_PER_PERSON


def test_delete_person_removes_photos_and_model(client, camera_frames):
    pid = enroll_camera(client, camera_frames).get_json()["person"]["id"]
    res = client.delete(f"/api/people/{pid}")
    assert res.get_json()["removed"] == "Asha"
    assert db.list_people() == []
    assert not (db.FACES / str(pid)).exists()
    assert not db.MODEL.exists()


def test_delete_unknown_person_404(client):
    assert client.delete("/api/people/999").status_code == 404


# ---------- recognition ----------

def test_recognize_without_model(client, astronaut_bgr):
    res = client.post("/api/recognize/frame", json={"image": data_url(astronaut_bgr)})
    assert res.status_code == 400


def test_recognize_missing_or_bad_image(client, camera_frames):
    enroll_camera(client, camera_frames)
    assert client.post("/api/recognize/frame", json={}).status_code == 400
    bad = "data:image/jpeg;base64," + base64.b64encode(b"not a jpeg").decode()
    assert client.post("/api/recognize/frame", json={"image": bad}).status_code == 400


def test_recognize_marks_attendance_once(client, camera_frames, astronaut_bgr):
    enroll_camera(client, camera_frames)
    marked = []
    for i in range(10):
        body = client.post(
            "/api/recognize/frame", json={"image": data_url(augment(astronaut_bgr, 500 + i))}
        ).get_json()
        assert body["matches"] and body["matches"][0]["name"] == "Asha"
        marked += body["marked"]
    assert marked == ["Asha"]
    rows = client.get("/api/attendance").get_json()["rows"]
    assert [r["roll_number"] for r in rows] == ["21CS001"]


def test_reset_clears_vote_history(client, camera_frames, astronaut_bgr):
    enroll_camera(client, camera_frames)
    for i in range(3):
        client.post("/api/recognize/frame", json={"image": data_url(augment(astronaut_bgr, i))})
    assert web_app._smoother.tracks
    assert client.post("/api/recognize/reset").get_json()["ok"]
    assert web_app._smoother.tracks == []


# ---------- overview and attendance screens ----------

def test_summary_counts_present_and_absent(client, camera_frames, astronaut_bgr):
    enroll_camera(client, camera_frames)
    db.add_person("Bob", "21CS002", "ECE")  # enrolled, never seen
    for i in range(8):
        client.post("/api/recognize/frame", json={"image": data_url(augment(astronaut_bgr, 700 + i))})
    s = client.get("/api/summary").get_json()
    assert s["enrolled"] == 2
    assert [r["name"] for r in s["present"]] == ["Asha"]
    assert [p["name"] for p in s["absent"]] == ["Bob"]
    assert s["model_ready"] and s["threshold"] == faces.MATCH_THRESHOLD


def test_attendance_for_a_past_date(client):
    from datetime import datetime
    import attendance
    asha = {"id": 1, "name": "Asha", "roll_number": "21CS001", "branch": "CSE"}
    db.add_person("Asha", "21CS001", "CSE")
    db.add_person("Bob", "21CS002", "ECE")
    attendance.mark(asha, datetime(2026, 12, 1, 9, 5))
    body = client.get("/api/attendance?date=2026-12-01").get_json()
    assert body["date"] == "2026-12-01"
    assert [r["name"] for r in body["rows"]] == ["Asha"]
    assert [p["name"] for p in body["absent"]] == ["Bob"]
    assert "2026-12-01" in body["days"]
    empty = client.get("/api/attendance?date=2026-11-30").get_json()
    assert empty["rows"] == [] and len(empty["absent"]) == 2


def test_attendance_bad_date(client):
    assert client.get("/api/attendance?date=12/01/2026").status_code == 400
    assert client.get("/api/attendance.csv?date=nope").status_code == 400


def test_attendance_csv_download(client):
    from datetime import datetime
    import attendance
    attendance.mark({"name": "Rao, Anjali", "roll_number": "7", "branch": "ECE"}, datetime(2026, 12, 1, 9, 0))
    res = client.get("/api/attendance.csv?date=2026-12-01")
    assert res.status_code == 200
    assert res.mimetype == "text/csv"
    assert 'filename="attendance-2026-12-01.csv"' in res.headers["Content-Disposition"]
    lines = res.get_data(as_text=True).splitlines()
    assert lines == ["roll_number,name,branch,time", '7,"Rao, Anjali",ECE,09:00:00']


# ---------- safety ----------

def test_cross_site_write_is_refused(client, camera_frames):
    res = client.post(
        "/api/enroll/camera",
        json={"name": "X", "roll_number": "1", "branch": "CSE", "frames": camera_frames},
        headers={"Origin": "https://evil.example"},
    )
    assert res.status_code == 403
    assert db.list_people() == []


@pytest.mark.parametrize("origin", [
    "null",
    "http://localhost.evil.example",
    "http://127.0.0.1.evil.example:5000",
    "http://localhost:8080",        # another local app on a different port
    "file://",
])
def test_lookalike_or_null_origins_refused(client, origin):
    res = client.delete("/api/people/1", headers={"Origin": origin})
    assert res.status_code == 403


def test_dns_rebinding_host_refused_even_for_reads(client):
    # Attacker domain re-pointed at 127.0.0.1: Host and Origin both say evil.
    res = client.get("/api/people", headers={"Host": "evil.example:5000"})
    assert res.status_code == 403
    res = client.delete(
        "/api/people/1",
        headers={"Host": "evil.example:5000", "Origin": "http://evil.example:5000"},
    )
    assert res.status_code == 403


@pytest.mark.parametrize("host", ["127.0.0.1:5000", "localhost:5000", "[::1]:5000"])
def test_local_hosts_allowed(client, host):
    assert client.get("/api/people", headers={"Host": host}).status_code == 200


def test_same_origin_write_is_allowed(client, camera_frames):
    res = client.post(
        "/api/enroll/camera",
        json={"name": "Asha", "roll_number": "1", "branch": "CSE", "frames": camera_frames},
        headers={"Origin": "http://localhost"},
    )
    assert res.status_code == 200


def test_upload_size_limit(client, monkeypatch):
    monkeypatch.setitem(web_app.app.config, "MAX_CONTENT_LENGTH", 1024)
    res = client.post("/api/recognize/frame", data=b"x" * 5000, content_type="application/json")
    assert res.status_code == 413
    assert "too large" in res.get_json()["error"]
