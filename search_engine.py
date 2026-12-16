"""CCTV missing-person search using InsightFace PersonAnalysis.

Face matching is preferred. Body matching is used only after a clear face hit
has taught the engine what the person looks like in that video.
"""

from __future__ import annotations

import os
from pathlib import Path

import cv2

import db

ANALYSIS_FPS = 3
MODEL_NAME = os.environ.get("CCTV_MODEL", "cheetah_l")
MAX_GAP_SEC = 2.0

_app = None


def _providers():
    try:
        import onnxruntime as ort

        available = set(ort.get_available_providers())
    except Exception:
        available = set()
    if "CUDAExecutionProvider" in available:
        return ["CUDAExecutionProvider", "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


def get_app():
    global _app
    if _app is None:
        from insightface.app import PersonAnalysis

        _app = PersonAnalysis(name=MODEL_NAME, providers=_providers())
        _app.prepare()
    return _app


def _photo_paths(case_id):
    folder = db.CASES_DIR / case_id / "photos"
    return [str(folder / name) for name in db.list_photos(case_id)]


def _box_of(observation):
    if observation.body_bbox is not None:
        return observation.body_bbox
    if observation.face is not None:
        return observation.face.bbox
    return None


def _draw_hit(frame, observation, label):
    output = frame.copy()
    box = _box_of(observation)
    if box is None:
        return output
    x1, y1, x2, y2 = [int(round(float(v))) for v in box]
    cv2.rectangle(output, (x1, y1), (x2, y2), (40, 180, 70), 2)
    cv2.putText(
        output,
        label,
        (x1, max(20, y1 - 8)),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (40, 180, 70),
        2,
    )
    return output


def _group_hits(hits):
    if not hits:
        return []
    groups = [[hits[0]]]
    for hit in hits[1:]:
        if hit["sec"] - groups[-1][-1]["sec"] <= MAX_GAP_SEC:
            groups[-1].append(hit)
        else:
            groups.append([hit])

    sightings = []
    for group in groups:
        face_hits = [h for h in group if h["matched_by"] == "face"]
        # One isolated body frame is too weak for a missing-person report.
        if not face_hits and len(group) < 2:
            continue
        best = max(group, key=lambda h: (h["matched_by"] == "face", h["similarity"]))
        matched_by = "face" if face_hits else "body"
        sightings.append(
            {
                "start_sec": round(group[0]["sec"], 2),
                "end_sec": round(group[-1]["sec"], 2),
                "matched_by": matched_by,
                "similarity": round(float(best["similarity"] or 0), 3),
                "snapshot_frame": best["frame"],
                "snapshot_obs": best["observation"],
            }
        )
    return sightings


def scan_video(case_id, video_path):
    case = db.get_case(case_id)
    if case is None:
        raise ValueError("Case not found.")

    video_path = Path(video_path)
    if not video_path.exists():
        raise ValueError("Video file not found.")

    photos = _photo_paths(case_id)
    if not photos:
        raise ValueError("This case has no reference photos.")

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        cap.release()
        raise ValueError("Could not open the CCTV video. Use mp4/avi/mov.")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0) or 25.0
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration_sec = frame_count / fps if frame_count else 0.0
    step = max(1, int(round(fps / ANALYSIS_FPS)))

    app = get_app()
    app.clear_references()
    registration = app.register(case_id, photos)
    if registration.accepted == 0:
        cap.release()
        reasons = "; ".join(
            f"{item.get('kind')} {item.get('reason')}" for item in registration.rejected
        )
        raise ValueError(
            "No usable face in the reference photos. Use a clear photo with exactly one face."
            + (f" ({reasons})" if reasons else "")
        )

    snap_dir = db.case_folder(case_id) / "snapshots"
    for old in snap_dir.glob("*.jpg"):
        old.unlink()

    hits = []
    sampled = 0
    index = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if index % step == 0 and frame is not None:
            sampled += 1
            matches = app.match(app.get(frame))
            app.update(matches)
            sec = index / fps
            for result in matches:
                if result.person_id != case_id:
                    continue
                hits.append(
                    {
                        "sec": sec,
                        "matched_by": result.matched_by or "face",
                        "similarity": result.similarity or 0.0,
                        "frame": frame.copy(),
                        "observation": result.observation,
                    }
                )
        index += 1
    cap.release()

    grouped = _group_hits(hits)
    sightings = []
    for i, item in enumerate(grouped):
        filename = f"{i:02d}_{int(item['start_sec'])}.jpg"
        annotated = _draw_hit(
            item["snapshot_frame"],
            item["snapshot_obs"],
            f"{case.get('name') or case_id} {item['matched_by']}",
        )
        cv2.imwrite(str(snap_dir / filename), annotated)
        sightings.append(
            {
                "start_sec": item["start_sec"],
                "end_sec": item["end_sec"],
                "matched_by": item["matched_by"],
                "similarity": item["similarity"],
                "snapshot": f"/api/cases/{case_id}/snapshots/{filename}",
            }
        )

    found = bool(sightings)
    return {
        "ok": True,
        "case_id": case_id,
        "found": found,
        "engine": "insightface",
        "message": (
            "Missing person found in CCTV."
            if found
            else "Missing person was not found in this CCTV video."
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
        "sightings": sightings,
    }
