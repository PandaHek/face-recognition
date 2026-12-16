"""Initial CCTV search stub.

This is NOT the final matcher. It only:
- stores the uploaded video
- opens it with OpenCV
- samples a few frames
- returns a frozen JSON shape the UI can build against

Replace `scan_video` with InsightFace PersonAnalysis later.
Do not change the returned keys without updating docs/API.md.
"""

from pathlib import Path

import cv2

import db

ANALYSIS_FPS = 3


def scan_video(case_id, video_path):
    """Scan a CCTV file for one missing-person case.

    Returns the API result dict. The current engine is a stub: it proves the
    video can be read, but it does not identify the person yet.
    """
    case = db.get_case(case_id)
    if case is None:
        raise ValueError("Case not found.")

    video_path = Path(video_path)
    if not video_path.exists():
        raise ValueError("Video file not found.")

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        cap.release()
        raise ValueError("Could not open the CCTV video. Use mp4/avi/mov.")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0) or 25.0
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration_sec = frame_count / fps if frame_count else 0.0
    step = max(1, int(round(fps / ANALYSIS_FPS)))

    sampled = 0
    index = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if index % step == 0 and frame is not None:
            sampled += 1
        index += 1
    cap.release()

    photos = db.list_photos(case_id)
    return {
        "ok": True,
        "case_id": case_id,
        "found": False,
        "engine": "stub",
        "message": (
            "Video scanned, but face-body matching is not implemented yet. "
            "InsightFace PersonAnalysis will replace this stub."
        ),
        "video": {
            "filename": video_path.name,
            "fps": round(fps, 2),
            "frames": frame_count,
            "duration_sec": round(duration_sec, 2),
            "sampled_frames": sampled,
            "analysis_fps": ANALYSIS_FPS,
        },
        "reference_photos": len(photos),
        "sightings": [],
    }
