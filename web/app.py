"""Local web UI for face enrollment and recognition."""

from __future__ import annotations

import base64
import csv
import io
import shutil
import sys
import threading
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

import cv2
import numpy as np
from flask import Flask, Response, jsonify, render_template, request

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import attendance
import db
import faces
import smoothing

# Distinct photos with a detectable face required for gallery enrollment.
# They are topped up to SAMPLES_PER_PERSON with jittered variants, but one
# photo is too little real variety for reliable matching.
MIN_GALLERY_PHOTOS = 3
MIN_CAMERA_PHOTOS = 10

WEB_DIR = Path(__file__).resolve().parent
app = Flask(
    __name__,
    static_folder=str(WEB_DIR / "static"),
    template_folder=str(WEB_DIR / "templates"),
)
app.config["TEMPLATES_AUTO_RELOAD"] = True
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
# Largest request accepted (a gallery upload of ~40 phone photos fits).
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024
app.jinja_env.auto_reload = True
_smoother = smoothing.LabelSmoother()
_recognizer = None
_recognizer_mtime = None
# Flask serves requests on several threads; the smoother and the cached
# recognizer are shared, so frame processing runs one request at a time.
_recognize_lock = threading.Lock()


LOCAL_HOSTNAMES = {"127.0.0.1", "localhost", "::1"}


def _is_local(hostname):
    return (hostname or "").lower() in LOCAL_HOSTNAMES


@app.before_request
def _only_local_requests():
    """Refuse requests that don't come from this machine's own pages.

    1. Host allowlist (every request, reads included): blocks DNS rebinding,
       where an attacker's domain is re-pointed at 127.0.0.1 so their page can
       read and write this server under their own hostname. Comparing against
       the Host header alone would not help, because the attacker controls it.
    2. Origin check (writes): any page open in the same browser can submit a
       form to 127.0.0.1 (e.g. silently enroll someone). Browsers attach an
       Origin header to such requests; it must be exactly this server
       (scheme + host + port), so even another local app on a different port
       is refused. Once step 1 passed, request.host is trustworthy to compare
       against. Requests with no Origin (curl, tests) are allowed.
    """
    if not _is_local(urlsplit(f"//{request.host}").hostname):
        return _json_error("Unknown host.", 403)
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    origin = request.headers.get("Origin")
    if origin is not None:
        parts = urlsplit(origin)
        if parts.scheme not in ("http", "https") or parts.netloc.lower() != request.host.lower():
            return _json_error("Cross-site request refused.", 403)
    return None


@app.errorhandler(413)
def _too_large(_error):
    limit_mb = app.config["MAX_CONTENT_LENGTH"] // (1024 * 1024)
    return _json_error(f"Upload too large (limit {limit_mb} MB). Use fewer or smaller photos.", 413)


def _get_recognizer():
    """Keep the LBPH model in memory so each frame does not reload model.yml."""
    global _recognizer, _recognizer_mtime
    if not faces.db.MODEL.exists():
        _recognizer = None
        _recognizer_mtime = None
        return None
    mtime = faces.db.MODEL.stat().st_mtime
    if _recognizer is None or _recognizer_mtime != mtime:
        _recognizer = faces.load_recognizer()
        _recognizer_mtime = mtime
    return _recognizer


def _reject_if_face_exists(cropped):
    existing = faces.find_existing_person(cropped)
    if existing is None:
        return None
    return _json_error(
        f"This face is already enrolled as {existing['name']} "
        f"({existing['roll_number']}). Use Strengthen in People instead."
    )


def _asset_version():
    """Change whenever CSS/JS files change so browsers fetch a new URL."""
    stamps = []
    for path in (
        WEB_DIR / "static" / "css" / "app.css",
        WEB_DIR / "static" / "js" / "app.js",
        WEB_DIR / "templates" / "index.html",
    ):
        if path.exists():
            stamps.append(str(int(path.stat().st_mtime)))
    return "-".join(stamps) or str(int(time.time()))


@app.after_request
def _disable_cache(response):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response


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
    return render_template("index.html", asset_v=_asset_version())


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


@app.post("/api/people/<int:person_id>/strengthen")
def api_strengthen_person(person_id):
    """Append another camera burst to an existing person's samples and retrain."""
    person = db.get_person(person_id)
    if person is None:
        return _json_error("Person not found.", 404)

    payload = request.get_json(silent=True) or {}
    frames = payload.get("frames") or []
    if len(frames) < 8:
        return _json_error("Capture at least 8 frames to strengthen this person.")

    cropped = []
    skipped = 0
    for data_url in frames:
        image = _decode_data_url(data_url)
        face = faces.face_from_bgr(image, loose=True)
        if face is None:
            skipped += 1
            continue
        cropped.append(face)

    if len(cropped) < 5:
        return _json_error(
            f"Only {len(cropped)} frame(s) had a clear face. Need at least 5."
        )

    # Extra samples help LBPH; light-pad if the burst was short.
    if len(cropped) < 15:
        cropped = faces.pad_faces(cropped, target=15)

    trained = faces.enroll_faces(person_id, cropped)
    return jsonify(
        {
            "ok": True,
            "person": _person_payload(db.get_person(person_id)),
            "added": len(cropped),
            "skipped": skipped,
            "trained": trained,
        }
    )


def _requested_day():
    """The ?date=YYYY-MM-DD query value as a datetime, today if missing.
    Returns None for a malformed date."""
    value = request.args.get("date")
    if not value:
        return datetime.now()
    try:
        return datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        return None


@app.get("/api/attendance")
def api_attendance():
    day = _requested_day()
    if day is None:
        return _json_error("Use a date like 2026-12-08.")
    rows = attendance.read_day(day)
    absent = attendance.absent(db.list_people(), rows)
    return jsonify({
        "ok": True,
        "date": f"{day:%Y-%m-%d}",
        "rows": rows,
        "count": len(rows),
        "absent": absent,
        "days": [f"{d:%Y-%m-%d}" for d in attendance.days()],
    })


@app.get("/api/attendance.csv")
def api_attendance_csv():
    day = _requested_day()
    if day is None:
        return _json_error("Use a date like 2026-12-08.")
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=attendance.FIELDS)
    writer.writeheader()
    writer.writerows(attendance.read_day(day))
    return Response(
        out.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f'attachment; filename="attendance-{day:%Y-%m-%d}.csv"'},
    )


@app.get("/api/summary")
def api_summary():
    """Everything the Overview screen shows, in one request."""
    people = db.list_people()
    rows = attendance.read_day()
    return jsonify({
        "ok": True,
        "date": f"{datetime.now():%Y-%m-%d}",
        "enrolled": len(people),
        "present": rows,
        "absent": attendance.absent(people, rows),
        "model_ready": faces.db.MODEL.exists(),
        "threshold": faces.MATCH_THRESHOLD,
        "max_samples": faces.MAX_TRAIN_SAMPLES,
    })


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
    if not uploads:
        return _json_error("Upload at least one photo of the person.")

    cropped = []
    skipped = 0
    for upload in uploads:
        data = upload.read()
        image = faces.decode_image_bytes(data)
        face = faces.face_from_bgr(image, loose=True)
        if face is None:
            skipped += 1
            continue
        cropped.append(face)

    if len(cropped) < MIN_GALLERY_PHOTOS:
        return _json_error(
            f"Found a clear face in {len(cropped)} photo(s); need at least "
            f"{MIN_GALLERY_PHOTOS} different photos. Skipped {skipped} without a face."
        )

    unique = len(cropped)
    blocked = _reject_if_face_exists(cropped)
    if blocked is not None:
        return blocked

    padded = faces.pad_faces(cropped, target=faces.SAMPLES_PER_PERSON)

    person_id = db.add_person(name, roll_number, branch)
    try:
        trained = faces.enroll_faces(person_id, padded)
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
            "saved": len(padded),
            "unique": unique,
            "duplicated": len(padded) - unique,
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

    blocked = _reject_if_face_exists(cropped)
    if blocked is not None:
        return blocked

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

    recognizer = _get_recognizer()
    if recognizer is None:
        return _json_error("Nobody is enrolled yet.", 400)

    frame = _decode_data_url(data_url)
    if frame is None:
        return _json_error("Could not read the image.")

    # Web UI draws overlays itself — skip OpenCV drawing and JPEG encode.
    include_image = bool(payload.get("include_image"))
    with _recognize_lock:
        _, matches = faces.annotate_frame(
            frame, recognizer, _smoother, draw=include_image, max_side=420
        )
        marked = []
        for match in matches:
            if not match.get("confirmed") or not match.get("id"):
                continue
            person = db.get_person(match["id"])
            if person and attendance.mark(person):
                marked.append(person["name"])

    response = {"ok": True, "matches": matches, "marked": marked}
    if include_image:
        response["image"] = _encode_jpeg(frame)
    return jsonify(response)


@app.post("/api/recognize/reset")
def api_recognize_reset():
    """Forget face tracks from an earlier session; called when Start is pressed."""
    global _smoother
    with _recognize_lock:
        _smoother = smoothing.LabelSmoother()
    return jsonify({"ok": True})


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
    boxes = faces.detect_faces(gray)
    for (x, y, w, h) in boxes:
        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 180, 255), 2)
    return jsonify({"ok": True, "image": _encode_jpeg(frame), "faces": len(boxes)})


def main():
    app.run(host="127.0.0.1", port=5000, debug=False)


if __name__ == "__main__":
    main()
