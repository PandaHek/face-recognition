"""CCTV missing-person search using InsightFace PersonAnalysis.

Face matching is preferred. Body matching is used only after a clear face hit
has taught the engine what the person looks like in that video.
"""

from __future__ import annotations

import os
import queue
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

import db

ANALYSIS_FPS = 3
MODEL_NAME = os.environ.get("CCTV_MODEL", "cheetah_l")
MAX_GAP_SEC = 2.0

_app = None
_scan_lock = threading.Lock()


def _prepare_gpu_dlls():
    """Make pip-installed CUDA/cuDNN DLLs visible to ONNX Runtime on Windows."""
    import os
    from pathlib import Path

    try:
        import onnxruntime as ort
    except Exception:
        return

    site = Path(ort.__file__).resolve().parent.parent
    nvidia = site / "nvidia"
    bins = []
    if nvidia.is_dir():
        bins.extend(sorted(path for path in nvidia.glob("*/bin") if path.is_dir()))
    for folder in bins:
        folder_str = str(folder)
        if hasattr(os, "add_dll_directory"):
            os.add_dll_directory(folder_str)
        os.environ["PATH"] = folder_str + os.pathsep + os.environ.get("PATH", "")

    preload = getattr(ort, "preload_dlls", None)
    if callable(preload):
        preload(directory="")


def _providers():
    try:
        import onnxruntime as ort

        _prepare_gpu_dlls()
        available = set(ort.get_available_providers())
    except Exception:
        available = set()
    if "CUDAExecutionProvider" in available:
        return ["CUDAExecutionProvider", "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


def runtime_providers():
    app = get_app()
    return list(getattr(app, "providers", _providers()))


def get_app():
    global _app
    if _app is None:
        from insightface.app import PersonAnalysis

        providers = _providers()
        print(f"Loading InsightFace {MODEL_NAME} with {providers}", flush=True)
        _app = PersonAnalysis(name=MODEL_NAME, providers=providers)
        _app.prepare()
        print(f"InsightFace ready on {_app.providers}", flush=True)
    return _app


def _photo_paths(case_id):
    folder = db.CASES_DIR / case_id / "photos"
    return [str(folder / name) for name in db.list_photos(case_id)]


def _face_observations(app, frame):
    """Face-only observations. Body search is unused until a face hit teaches it."""
    from insightface.app.person import Person

    observations = []
    for face in app._faces(frame, app.config.face_min_size):
        person = Person(face=face)
        person._face_model_id = app.face_model_id
        person._reid_model_id = app.reid_model_id
        observations.append(person)
    return observations


def _body_observations(app, frame, executor):
    """Same observations as PersonAnalysis.get, with face and body detection overlapped."""
    from insightface.app.person import Person
    from insightface.app.person_analysis import _associate_faces

    body_future = executor.submit(app.detector.detect, frame)
    try:
        faces = app._faces(frame, app.config.face_min_size)
        rows = np.asarray(body_future.result(), dtype=np.float32)
    except Exception:
        try:
            body_future.result()
        except Exception:
            pass
        raise

    if not rows.size:
        rows = np.empty((0, 5), np.float32)
    if rows.ndim != 2 or rows.shape[1] != 5 or not np.isfinite(rows).all():
        raise RuntimeError("person detector must return finite Nx5 boxes")

    height, width = frame.shape[:2]
    persons = []
    for row in rows:
        if not 0 <= row[4] <= 1 or np.any(row[2:4] <= row[:2]):
            raise RuntimeError("person detector returned an invalid box")
        bbox = np.clip(row[:4], [0, 0, 0, 0], [width, height, width, height]).astype(np.float32)
        if np.any(bbox[2:] <= bbox[:2]):
            continue
        person = Person(body_bbox=bbox, det_score=float(row[4]))
        if min(bbox[2:] - bbox[:2]) >= app.config.body_min_size and row[4] >= app.config.body_min_score:
            x1, y1 = np.floor(bbox[:2]).astype(int)
            x2, y2 = np.ceil(bbox[2:]).astype(int)
            person.reid_feature = app.get_reid(frame[y1:y2, x1:x2])
        persons.append(person)

    unbound = _associate_faces(persons, faces, app.config.face_body_margin)
    persons.extend(Person(face=face) for face in unbound)
    for person in persons:
        person._face_model_id = app.face_model_id
        person._reid_model_id = app.reid_model_id
    return persons


class _SampledFrames:
    """Decode the next analysed frame while the GPU is still working."""

    def __init__(self, cap, step):
        self._cap = cap
        self._step = step
        self._queue = queue.Queue(maxsize=2)
        self._stop = threading.Event()
        self._error = None
        self._thread = threading.Thread(target=self._read, daemon=True)
        self._thread.start()

    def _put(self, item):
        while not self._stop.is_set():
            try:
                self._queue.put(item, timeout=0.1)
                return
            except queue.Full:
                continue

    def _read(self):
        index = 0
        try:
            while not self._stop.is_set():
                if index % self._step == 0:
                    ok, frame = self._cap.read()
                    if not ok:
                        self._put(None)
                        return
                    self._put((index, frame))
                elif not self._cap.grab():
                    self._put(None)
                    return
                index += 1
        except Exception as exc:
            self._error = exc
            self._put(None)

    def __iter__(self):
        return self

    def __next__(self):
        item = self._queue.get()
        if item is None:
            if self._error is not None:
                raise self._error
            raise StopIteration
        return item

    def close(self):
        self._stop.set()
        self._thread.join(timeout=2)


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
    if not _scan_lock.acquire(blocking=False):
        raise ValueError("A scan is already running. Wait for it to finish, then try again.")
    try:
        return _scan_video(case_id, video_path)
    finally:
        _scan_lock.release()


def _scan_video(case_id, video_path):
    started = time.perf_counter()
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
    learned_body = False
    frames = _SampledFrames(cap, step)
    executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="cctv-body")
    try:
        for index, frame in frames:
            sampled += 1
            if learned_body:
                observations = _body_observations(app, frame, executor)
            else:
                # Body matching cannot succeed until a face hit has taught the
                # engine this person's clothing in the clip.
                observations = _face_observations(app, frame)
            matches = app.match(observations)
            if not learned_body:
                face_hit = any(
                    result.person_id == case_id and result.matched_by == "face"
                    for result in matches
                )
                if face_hit:
                    # Re-run the full person pass on the first face hit so the
                    # body reference is learned from the same associated crop
                    # the original engine would have used.
                    observations = _body_observations(app, frame, executor)
                    matches = app.match(observations)
                    updated = app.update(matches)
                    if updated.added or updated.replaced:
                        learned_body = True
            else:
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
    finally:
        frames.close()
        executor.shutdown(wait=True)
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
    result = {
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
    elapsed = time.perf_counter() - started
    print(
        f"scan {case_id}: {sampled} frames in {elapsed:.1f}s, found={found}, providers={runtime_providers()}",
        flush=True,
    )
    return result
