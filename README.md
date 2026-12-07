# Face Recognition (Webcam Lab Demo)

A small local face recognition app. You enroll people through your webcam with their **name, roll number and branch**. The app then recognizes them live and draws their details on screen. Everything runs offline on your machine: no cloud services, no GPU, no deep-learning models.

## Features

- **Enroll** a person: captures 25 face photos from the webcam and retrains the model
- **Recognize** live: every detected face gets a box with the person's details, or **Unknown**
- **List** enrolled people with how many photos each one has
- **Remove** a person by roll number: deletes their photos and retrains the model

## How it works

```
 webcam frame ──► grayscale ──► Haar cascade ──► crop + resize 200×200 ──► LBPH predict ──► distance ≤ 70 ?
                                (find faces)     + histogram equalize                         │
                                                                                     yes ─────┴───── no
                                                                              look up person      "Unknown"
                                                                              in SQLite by id
```

| Stage | Technique | Where |
|-------|-----------|-------|
| Face detection | OpenCV Haar cascade (`haarcascade_frontalface_default.xml`), faces ≥ 80×80 px | `faces.detect_faces` |
| Preprocessing | Crop → resize to 200×200 → histogram equalization (evens out lighting) | `faces.crop_face` |
| Recognition | **LBPH** (Local Binary Patterns Histograms) from `opencv-contrib` | `faces.train`, `faces.identify` |
| Decision | LBPH returns a *distance* (lower = closer). Above `MATCH_THRESHOLD = 70` the face is "Unknown" | `faces.identify` |
| Storage | SQLite table `people(id, name, roll_number UNIQUE, branch)`; photos in `data/faces/<id>/NN.jpg` | `db.py` |

The person's database `id` is also their LBPH **label** and the name of their photo folder. That shared id is what connects a prediction back to a name.

### Project layout

```
main.py         Text menu (Enroll / Recognize / List / Remove / Quit)
enroll.py       Asks for details, captures 25 samples (1 every 5 frames, only when exactly 1 face is visible)
recognize.py    Live recognition loop with on-screen labels
faces.py        Camera, detection, preprocessing, training and prediction
db.py           SQLite helpers and data paths
tests/          pytest suite (runs without a webcam)
data/           Created at runtime: people.db, faces/, model.yml  (git-ignored)
```

## Setup

You need Python 3.10+ and a webcam. On Windows the app opens the camera through DirectShow first, then falls back to the default backend.

```bash
git clone https://github.com/PandaHek/face-recognition
cd face-recognition
python -m venv .venv
# Windows:   .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

> Use **`opencv-contrib-python`**, not `opencv-python`. The `cv2.face` module (LBPH) only ships in the contrib build. If both packages are installed they conflict, so uninstall `opencv-python`.

## Usage

```bash
python main.py
```

```
1. Enroll a person
2. Recognize from the camera
3. List enrolled people
4. Remove a person
5. Quit
```

- **Enroll:** type the name, roll number and branch, then look at the camera and move your head slightly. It needs 25 photos. If you press **Esc** early, the enrollment is kept only when at least 10 photos were captured.
- **Recognize:** press **Q** to stop.
- Roll numbers must be unique. To re-enroll someone, remove them first.

### Tuning

All tuning values are constants at the top of `faces.py`:

| Constant | Default | Effect |
|----------|---------|--------|
| `MATCH_THRESHOLD` | `70` | Lower means stricter, with more "Unknown" results. Higher means more lenient, with more risk of mislabelling a stranger. |
| `SAMPLES_PER_PERSON` | `25` | More samples improve robustness to pose and lighting, but enrollment takes longer. |
| `FACE_SIZE` | `200×200` | Size of the normalized face crop. |

## Testing

The test suite needs **no webcam**. A fake camera replays frames built from scikit-image's public-domain sample photos (the NASA astronaut portrait), and OpenCV windows are stubbed out. Every test runs in its own temporary `data/` folder, so your real enrollments are never touched.

```bash
pip install -r requirements-dev.txt
python -m pytest -rx
```

Current result: **40 passed, 2 xfailed** (the 2 known bugs below).

| Area | What is covered |
|------|-----------------|
| `db.py` | add/get, whitespace trimming, duplicate roll number rejected, missing lookups, case-insensitive sorting, delete |
| Detection | single face, two faces, blank/white frames, random noise, faces below `minSize` ignored |
| Training | empty data, sample count, unreadable images skipped, stale model removed when all photos are gone |
| Identification | two enrolled people told apart, non-face rejected as Unknown, exact behaviour at the threshold |
| Enroll flow | happy path, empty field, duplicate roll number, no camera, no face visible, two faces in frame (ignored), partial capture of 10 or more photos accepted |
| Recognize flow | no model, no camera, known person labelled, strict threshold gives Unknown, multiple faces per frame, Q quits |
| Menu | invalid choice, error messages instead of crashes, list, remove (photos and model cleaned up), unknown roll number |

Distances observed in testing: the same face under new pose and lighting scored **12–19**, a mirrored face about **50**, and non-faces or other people **114–167**. The default threshold of 70 sits comfortably between them. The test images are idealized, though, so recalibrate `MATCH_THRESHOLD` with your real webcam and lighting.

## Known issues

1. **Ctrl+C during enrollment leaves a half-enrolled person.** `enroll()` cleans up in its `count < 10` branch, but a `KeyboardInterrupt` skips that branch: the `finally` only releases the camera. The database row and partial photos stay behind, that roll number is blocked, and the leftover photos get trained into the model. *Workaround:* cancel with **Esc**, or remove the person through menu option 4. *Test:* `test_enroll_cancelled_with_ctrl_c_leaves_no_trace`.
2. **Any non-numeric folder in `data/faces/` breaks training.** `train()` calls `int(folder.name)` on every subfolder, so a folder such as `backup/` raises `ValueError`. The menu prints this as `invalid literal for int()`, and enroll/remove can no longer retrain. *Test:* `test_train_ignores_non_numeric_folder`.
3. **The Haar cascade gives occasional false positives** on textured backgrounds. The threshold normally labels these "Unknown" (in testing, one such box scored about 122). Raising `minNeighbors` in `detect_faces` reduces them.
4. **Unpinned dependencies:** `opencv-contrib-python>=4.10` currently installs OpenCV 5.x, which works. Pin a version if you need reproducible lab machines.

## Limitations

LBPH is fast and needs very little training data, but it is a classical method. It is sensitive to large pose changes, heavy shadows and glasses or masks, and it cannot tell a live face from a printed photo. For production use, consider a deep face-embedding model (e.g. ArcFace or FaceNet) with liveness detection.
