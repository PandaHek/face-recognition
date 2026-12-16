import io
from pathlib import Path

import cv2
import numpy as np
import pytest
from skimage import data

import db
from web.app import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DATA", tmp_path)
    monkeypatch.setattr(db, "CASES_DIR", tmp_path / "cases")
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "cases.db")
    app.config["TESTING"] = True
    return app.test_client()


def _jpeg_bytes(image_bgr):
    ok, encoded = cv2.imencode(".jpg", image_bgr)
    assert ok
    return encoded.tobytes()


def _astronaut_bgr():
    rgb = data.astronaut()
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def _camera_bgr():
    gray = data.camera()
    return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)


def _video_from_image(path: Path, image_bgr, frames=18, fps=9.0):
    h, w = image_bgr.shape[:2]
    writer = cv2.VideoWriter(
        str(path),
        cv2.VideoWriter_fourcc(*"mp4v"),
        fps,
        (w, h),
    )
    assert writer.isOpened()
    for _ in range(frames):
        writer.write(image_bgr)
    writer.release()


def _create_case(client, case_id, image_bgr, name="Probe"):
    return client.post(
        "/api/cases",
        data={
            "name": name,
            "case_id": case_id,
            "last_seen": "lab",
            "notes": "",
            "photos": (io.BytesIO(_jpeg_bytes(image_bgr)), "ref.jpg"),
        },
        content_type="multipart/form-data",
    )


def test_create_case_and_find_same_person(client, tmp_path):
    face = _astronaut_bgr()
    created = _create_case(client, "MP-001", face, name="Astronaut")
    assert created.status_code == 200
    body = created.get_json()
    assert body["ok"] is True
    assert body["case"]["photos"] == ["ref.jpg"]

    video_path = tmp_path / "same.mp4"
    _video_from_image(video_path, face)
    with video_path.open("rb") as fh:
        scanned = client.post(
            "/api/cases/MP-001/scan",
            data={"video": (fh, "same.mp4")},
            content_type="multipart/form-data",
        )
    assert scanned.status_code == 200
    result = scanned.get_json()
    assert result["ok"] is True
    assert result["engine"] == "insightface"
    assert result["found"] is True
    assert result["sightings"]
    snap = result["sightings"][0]["snapshot"]
    image = client.get(snap)
    assert image.status_code == 200


def test_absent_person_is_not_found(client, tmp_path):
    created = _create_case(client, "MP-ABSENT", _astronaut_bgr(), name="Astronaut")
    assert created.status_code == 200

    video_path = tmp_path / "other.mp4"
    _video_from_image(video_path, _camera_bgr())
    with video_path.open("rb") as fh:
        scanned = client.post(
            "/api/cases/MP-ABSENT/scan",
            data={"video": (fh, "other.mp4")},
            content_type="multipart/form-data",
        )
    assert scanned.status_code == 200
    result = scanned.get_json()
    assert result["engine"] == "insightface"
    assert result["found"] is False
    assert result["sightings"] == []


def test_duplicate_case_id_rejected(client):
    first = _create_case(client, "MP-002", _astronaut_bgr(), name="A")
    assert first.status_code == 200
    second = _create_case(client, "MP-002", _camera_bgr(), name="B")
    assert second.status_code == 400
