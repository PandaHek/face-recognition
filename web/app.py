"""Local web UI for face enrollment and recognition."""

from __future__ import annotations

import base64
import shutil
import sys
from pathlib import Path

import cv2
import numpy as np
from flask import Flask, jsonify, render_template, request

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import attendance
import db
import faces
import smoothing

MIN_GALLERY_PHOTOS = 5
MIN_CAMERA_PHOTOS = 10

app = Flask(__name__)
_smoother = smoothing.LabelSmoother()


def _json_error(message, status=400):
    return jsonify({"ok": False, "error": message}), status


def _decode_data_url(data_url: str):
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    return faces.decode_image_bytes(base64.b64decode(data_url))


def _encode_jpeg(image):
    ok, buffer = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not ok:
        return None
    return "data:image/jpeg;base64," + base64.b64encode(buffer).decode("ascii")


def _person_payload(person):
    return {
        **person,
        "samples": faces.sample_count(person["id"]),
    }


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/people")
def api_people():
    return jsonify({"ok": True, "people": [_person_payload(p) for p in db.list_people()]})


@app.delete("/api/people/<int:person_id>")
def api_delete_person(person_id):
    person = db.get_person(person_id)
    if person is None:
        return _json_error("Person not found.", 404)
    db.delete_person(person_id)
    folder = db.FACES / str(person_id)
    if folder.exists():
        shutil.rmtree(folder)
    trained = faces.train()
    return jsonify({"ok": True, "trained": trained, "removed": person["name"]})


@app.get("/api/attendance")
def api_attendance():
    rows = attendance.read_day()
    return jsonify({"ok": True, "rows": rows, "count": len(rows)})


@app.post("/api/enroll/gallery")
def api_enroll_gallery():
    name = (request.form.get("name") or "").strip()
    roll_number = (request.form.get("roll_number") or "").strip()
    branch = (request.form.get("branch") or "").strip()
    uploads = request.files.getlist("photos")

    if not name or not roll_number or not branch:
        return _json_error("Name, roll number and branch are required.")
    if db.get_by_roll(roll_number):
        return _json_error("That roll number is already enrolled.")
    if len(uploads) < MIN_GALLERY_PHOTOS:
        return _json_error(f"Upload at least {MIN_GALLERY_PHOTOS} photos of the same person.")

    cropped = []
    skipped = 0
    for upload in uploads:
        data = upload.read()
        image = faces.decode_image_bytes(data)
        face = faces.face_from_bgr(image)
        if face is None:
            skipped += 1
            continue
        cropped.append(face)

    if len(cropped) < MIN_GALLERY_PHOTOS:
        return _json_error(
            f"Only {len(cropped)} photo(s) had a clear face. "
            f"Need at least {MIN_GALLERY_PHOTOS}. Skipped {skipped}."
        )

    person_id = db.add_person(name, roll_number, branch)
    try:
        trained = faces.enroll_faces(person_id, cropped)
    except Exception:
        db.delete_person(person_id)
        folder = db.FACES / str(person_id)
        if folder.exists():
            shutil.rmtree(folder)
        raise

    return jsonify(
        {
            "ok": True,
            "person": _person_payload(db.get_person(person_id)),
            "saved": len(cropped),
            "skipped": skipped,
            "trained": trained,
        }
    )


@app.post("/api/enroll/camera")
def api_enroll_camera():
    payload = request.get_json(silent=True) or {}
    name = (payload.get("name") or "").strip()
    roll_number = (payload.get("roll_number") or "").strip()
    branch = (payload.get("branch") or "").strip()
    frames = payload.get("frames") or []

    if not name or not roll_number or not branch:
        return _json_error("Name, roll number and branch are required.")
    if db.get_by_roll(roll_number):
        return _json_error("That roll number is already enrolled.")
    if len(frames) < MIN_CAMERA_PHOTOS:
        return _json_error(f"Capture at least {MIN_CAMERA_PHOTOS} frames.")

    cropped = []
    skipped = 0
    for data_url in frames:
        image = _decode_data_url(data_url)
        face = faces.face_from_bgr(image)
        if face is None:
            skipped += 1
            continue
        cropped.append(face)

    if len(cropped) < MIN_CAMERA_PHOTOS:
        return _json_error(
            f"Only {len(cropped)} frame(s) had a clear face. "
            f"Need at least {MIN_CAMERA_PHOTOS}."
        )

    person_id = db.add_person(name, roll_number, branch)
    try:
        trained = faces.enroll_faces(person_id, cropped)
    except Exception:
        db.delete_person(person_id)
        folder = db.FACES / str(person_id)
        if folder.exists():
            shutil.rmtree(folder)
        raise

    return jsonify(
        {
            "ok": True,
            "person": _person_payload(db.get_person(person_id)),
            "saved": len(cropped),
            "skipped": skipped,
            "trained": trained,
        }
    )


@app.post("/api/recognize/frame")
def api_recognize_frame():
    payload = request.get_json(silent=True) or {}
    data_url = payload.get("image")
    if not data_url:
        return _json_error("Missing image.")

    recognizer = faces.load_recognizer()
    if recognizer is None:
        return _json_error("Nobody is enrolled yet.", 400)

    frame = _decode_data_url(data_url)
    if frame is None:
        return _json_error("Could not read the image.")

    annotated, matches = faces.annotate_frame(frame, recognizer, _smoother)
    marked = []
    for match in matches:
        if not match.get("confirmed") or not match.get("id"):
            continue
        person = db.get_person(match["id"])
        if person and attendance.mark(person):
            marked.append(person["name"])

    return jsonify(
        {
            "ok": True,
            "image": _encode_jpeg(annotated),
            "matches": matches,
            "marked": marked,
        }
    )


@app.post("/api/detect/preview")
def api_detect_preview():
    """Quick face-box preview for the camera enroll UI."""
    payload = request.get_json(silent=True) or {}
    data_url = payload.get("image")
    if not data_url:
        return _json_error("Missing image.")
    frame = _decode_data_url(data_url)
    if frame is None:
        return _json_error("Could not read the image.")
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    for (x, y, w, h) in faces.detect_faces(gray):
        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 180, 255), 2)
    return jsonify({"ok": True, "image": _encode_jpeg(frame), "faces": len(faces.detect_faces(gray))})


def main():
    app.run(host="127.0.0.1", port=5000, debug=False)


if __name__ == "__main__":
    main()
