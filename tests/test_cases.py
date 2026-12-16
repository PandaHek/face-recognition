import io
from pathlib import Path

import cv2
import numpy as np
import pytest

import db
from web.app import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DATA", tmp_path)
    monkeypatch.setattr(db, "CASES_DIR", tmp_path / "cases")
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "cases.db")
    app.config["TESTING"] = True
    return app.test_client()


def _jpeg_bytes():
    image = np.full((80, 80, 3), 180, dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", image)
    assert ok
    return encoded.tobytes()


def _tiny_video(path: Path):
    writer = cv2.VideoWriter(
        str(path),
        cv2.VideoWriter_fourcc(*"mp4v"),
        10.0,
        (64, 64),
    )
    assert writer.isOpened()
    for _ in range(12):
        writer.write(np.full((64, 64, 3), 90, dtype=np.uint8))
    writer.release()


def test_create_case_and_scan_stub(client, tmp_path):
    created = client.post(
        "/api/cases",
        data={
            "name": "Ritikha",
            "case_id": "MP-001",
            "last_seen": "Library gate",
            "notes": "blue jacket",
            "photos": (io.BytesIO(_jpeg_bytes()), "ref.jpg"),
        },
        content_type="multipart/form-data",
    )
    assert created.status_code == 200
    body = created.get_json()
    assert body["ok"] is True
    assert body["case"]["case_id"] == "MP-001"
    assert body["case"]["photos"] == ["ref.jpg"]

    listed = client.get("/api/cases").get_json()
    assert listed["cases"][0]["name"] == "Ritikha"

    video_path = tmp_path / "clip.mp4"
    _tiny_video(video_path)
    with video_path.open("rb") as fh:
        scanned = client.post(
            "/api/cases/MP-001/scan",
            data={"video": (fh, "clip.mp4")},
            content_type="multipart/form-data",
        )
    assert scanned.status_code == 200
    result = scanned.get_json()
    assert result["ok"] is True
    assert result["engine"] == "stub"
    assert result["found"] is False
    assert result["sightings"] == []
    assert result["video"]["sampled_frames"] >= 1


def test_duplicate_case_id_rejected(client):
    payload = {
        "name": "A",
        "case_id": "MP-002",
        "photos": (io.BytesIO(_jpeg_bytes()), "a.jpg"),
    }
    first = client.post("/api/cases", data=payload, content_type="multipart/form-data")
    assert first.status_code == 200
    second = client.post(
        "/api/cases",
        data={
            "name": "B",
            "case_id": "MP-002",
            "photos": (io.BytesIO(_jpeg_bytes()), "b.jpg"),
        },
        content_type="multipart/form-data",
    )
    assert second.status_code == 400
