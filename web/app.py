"""Local web UI for missing-person CCTV search."""

from __future__ import annotations

import re
import sys
import time
from pathlib import Path

from flask import Flask, jsonify, render_template, request, send_from_directory
from werkzeug.utils import secure_filename

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import db
import search_engine

WEB_DIR = Path(__file__).resolve().parent
ALLOWED_PHOTOS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
ALLOWED_VIDEOS = {".mp4", ".avi", ".mov", ".mkv", ".webm"}

app = Flask(
    __name__,
    static_folder=str(WEB_DIR / "static"),
    template_folder=str(WEB_DIR / "templates"),
)
app.config["TEMPLATES_AUTO_RELOAD"] = True
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024 * 1024
app.jinja_env.auto_reload = True


def _json_error(message, status=400):
    return jsonify({"ok": False, "error": message}), status


def _asset_version():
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


def _safe_case_id(raw):
    value = re.sub(r"[^A-Za-z0-9_-]+", "-", (raw or "").strip()).strip("-")
    return value[:64]


def _case_payload(case):
    photos = db.list_photos(case["case_id"])
    return {
        **case,
        "photos": photos,
        "photo_urls": [
            f"/api/cases/{case['case_id']}/photos/{name}" for name in photos
        ],
    }


@app.get("/")
def index():
    return render_template("index.html", asset_v=_asset_version())


@app.get("/api/health")
def api_health():
    return jsonify(
        {
            "ok": True,
            "app": "missing-person-cctv-search",
            "engine": "insightface",
        }
    )


@app.get("/api/cases")
def api_list_cases():
    return jsonify({"ok": True, "cases": [_case_payload(c) for c in db.list_cases()]})


@app.post("/api/cases")
def api_create_case():
    name = (request.form.get("name") or "").strip()
    case_id = _safe_case_id(request.form.get("case_id") or name)
    last_seen = request.form.get("last_seen") or ""
    notes = request.form.get("notes") or ""
    photos = request.files.getlist("photos")

    if not name:
        return _json_error("Name is required.")
    if not case_id:
        return _json_error("Case ID is required.")
    if db.get_case(case_id):
        return _json_error("That case ID already exists.")
    if not photos:
        return _json_error("Upload at least one photo of the missing person.")

    saved = []
    folder = db.case_folder(case_id)
    for upload in photos:
        filename = secure_filename(upload.filename or "")
        suffix = Path(filename).suffix.lower()
        if suffix not in ALLOWED_PHOTOS:
            continue
        dest = folder / "photos" / filename
        upload.save(dest)
        saved.append(filename)

    if not saved:
        return _json_error("No usable photo files. Use jpg/png/webp.")

    db.add_case(case_id, name, last_seen, notes)
    return jsonify({"ok": True, "case": _case_payload(db.get_case(case_id))})


@app.get("/api/cases/<case_id>")
def api_get_case(case_id):
    case = db.get_case(case_id)
    if case is None:
        return _json_error("Case not found.", 404)
    return jsonify({"ok": True, "case": _case_payload(case)})


@app.get("/api/cases/<case_id>/photos/<path:filename>")
def api_case_photo(case_id, filename):
    case = db.get_case(case_id)
    if case is None:
        return _json_error("Case not found.", 404)
    folder = db.CASES_DIR / case_id / "photos"
    return send_from_directory(folder, filename)


@app.get("/api/cases/<case_id>/snapshots/<path:filename>")
def api_case_snapshot(case_id, filename):
    case = db.get_case(case_id)
    if case is None:
        return _json_error("Case not found.", 404)
    folder = db.CASES_DIR / case_id / "snapshots"
    return send_from_directory(folder, filename)


@app.post("/api/cases/<case_id>/scan")
def api_scan_case(case_id):
    case = db.get_case(case_id)
    if case is None:
        return _json_error("Case not found.", 404)

    upload = request.files.get("video")
    if upload is None or not upload.filename:
        return _json_error("Upload a CCTV video file.")

    filename = secure_filename(upload.filename)
    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_VIDEOS:
        return _json_error("Use a video file: mp4, avi, mov, mkv, or webm.")

    folder = db.case_folder(case_id)
    dest = folder / "videos" / filename
    upload.save(dest)

    try:
        result = search_engine.scan_video(case_id, dest)
    except ValueError as exc:
        return _json_error(str(exc))
    return jsonify(result)


def main():
    app.run(host="0.0.0.0", port=5000, debug=False)


if __name__ == "__main__":
    main()
