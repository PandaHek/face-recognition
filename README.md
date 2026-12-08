# Face Recognition (Webcam Lab Demo)

A small local face recognition app. Enroll people from a **webcam** or **gallery photos** (multiple images per person) with their **name, roll number and branch**. Then recognize them live. Everything runs offline on your machine: no cloud services, no GPU, no deep-learning models.

## Features

- **Web UI** at `http://127.0.0.1:5000` — enroll by camera or gallery, recognize live, manage people and attendance
- **Enroll by camera:** captures about 25 face frames from the webcam and retrains the model
- **Enroll by gallery:** upload at least 3 clear face photos of one person; they are topped up to 25 samples with slightly varied (rotated / re-lit) versions, never exact copies
- **Recognize** live: every detected face gets a box with the person's details, or **Unknown**
- **Stable labels:** a majority vote over the last 7 frames stops names flickering
- **Attendance:** each recognised person is logged to a daily CSV, once per day
- **List / remove** enrolled people; photos and model stay local

## How it works

```
 webcam frame ──► grayscale ──► Haar cascade ──► crop + resize 200×200 ──► LBPH predict ──► distance ≤ 70 ?
                                (find faces)     + CLAHE                                      │
                                                                                 label (or None = unknown)
                                                                                              │
                                              majority vote over the last 7 frames of this face (smoothing.py)
                                                                                              │
                                          person shown on screen ── confirmed for 7 frames? ──► attendance CSV
```

| Stage | Technique | Where |
|-------|-----------|-------|
| Face detection | OpenCV Haar cascade (`haarcascade_frontalface_default.xml`), faces ≥ 80×80 px | `faces.detect_faces` |
| Preprocessing | Crop → resize to 200×200 → **CLAHE** (local contrast equalization over an 8×8 grid of tiles, about 25×25 px each, which corrects one-sided shadows) | `faces.crop_face`, `faces.normalize` |
| Recognition | **LBPH** (Local Binary Patterns Histograms) from `opencv-contrib` | `faces.train`, `faces.identify` |
| Decision | LBPH returns a *distance* (lower = closer). Above `MATCH_THRESHOLD = 70` the face is "Unknown" | `faces.identify` |
| Smoothing | Tracks each face by position across frames and shows a label only when it wins a strict majority of the last 7 frames | `smoothing.py` |
| Attendance | Marks a person once their label is confirmed (7 of 7 frames, with a majority); one CSV per day, at most one entry per person per day | `attendance.py` |
| Storage | SQLite table `people(id, name, roll_number UNIQUE, branch)`; photos in `data/faces/<id>/NN.jpg` | `db.py` |

The person's database `id` is also their LBPH **label** and the name of their photo folder. That shared id is what connects a prediction back to a name.

### Project layout

```
run_web.py      Starts the local webpage (recommended)
web/            Flask app, HTML, CSS, JS
main.py         Optional text menu (Enroll / Recognize / List / Remove / Attendance / Quit)
enroll.py       CLI camera enrollment
recognize.py    CLI live recognition
faces.py        Detection, preprocessing, training, prediction, gallery helpers
db.py           SQLite helpers and data paths
smoothing.py    Per-face majority vote across frames
attendance.py   Daily attendance CSV in data/attendance/YYYY-MM-DD.csv
tests/          pytest suite (runs without a webcam)
data/           Created at runtime: people.db, faces/, model.yml, attendance/  (git-ignored)
```

## Setup

You need Python 3.10+. A webcam is needed for live camera enroll/recognize; gallery enroll works from image files alone.

```bash
git clone https://github.com/PandaHek/face-recognition
cd face-recognition
python -m venv .venv
# Windows:   .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

> Use **`opencv-contrib-python`**, not `opencv-python`. The `cv2.face` module (LBPH) only ships in the contrib build. If both packages are installed they conflict, so uninstall `opencv-python`.

## Usage (web UI)

```bash
python run_web.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000).

| Screen | What it does |
|--------|--------------|
| **Overview** | Today's enrolled / present / not-seen counts and both lists |
| **Take attendance** | Live camera recognition; a person is marked present once a 7-frame vote confirms them |
| **Enroll** | Step 1 details, step 2 samples: **Camera** (25 frames, ~3 s) or **Upload photos** (3 or more) |
| **People** | Everyone enrolled, sample counts, **Add photos** to improve recognition, **Remove** (with confirmation) |
| **Attendance** | Any day's present and absent lists, **Download CSV** |

- Roll numbers must be unique, and the same face can't be enrolled twice under different roll numbers.
- The server only answers requests from this computer (`127.0.0.1` / `localhost`) and refuses requests sent by other websites.
- Light and dark themes; the layout adapts to narrow windows.

## Usage (optional CLI)

```bash
python main.py
```

- **Enroll:** look at the camera and move your head slightly. It needs 25 photos (Esc keeps the enrollment only if at least 10 were captured).
- **Recognize:** press **Q** in the camera window to stop.

### Tuning

All tuning values are constants at the top of `faces.py`:

| Constant | Default | Effect |
|----------|---------|--------|
| `MATCH_THRESHOLD` | `70` | Lower means stricter, with more "Unknown" results. Higher means more lenient, with more risk of mislabelling a stranger. |
| `SAMPLES_PER_PERSON` | `25` | More samples improve robustness to pose and lighting, but enrollment takes longer. |
| `FACE_SIZE` | `200×200` | Size of the normalized face crop. |
| `MAX_TRAIN_SAMPLES` | `30` | Most recent distinct samples per person used for training, so one person with many photos can't dominate the nearest-neighbour vote. |
| `DUPLICATE_THRESHOLD` | `48` | Stricter distance used to block enrolling an already-enrolled face. |
| `smoothing.WINDOW` | `7` | Frames per vote. A larger value gives steadier labels but slower reactions and slower attendance marking. |
| `smoothing.MAX_MISSED` | `5` | Frames a face can disappear before its history is forgotten. |

## Testing

The test suite needs **no webcam**. A fake camera replays frames built from scikit-image's public-domain sample photos (the NASA astronaut portrait), and OpenCV windows are stubbed out. Every test runs in its own temporary `data/` folder, so your real enrollments are never touched.

```bash
pip install -r requirements-dev.txt
python -m pytest -rx
```

Current result: **110 passed** (including 35 web API tests in `tests/test_web.py` using Flask's test client).

| Area | What is covered |
|------|-----------------|
| `db.py` | add/get, whitespace trimming, duplicate roll number rejected, missing lookups, case-insensitive sorting, delete |
| Detection | single face, two faces, blank/white frames, random noise, faces below `minSize` ignored |
| Preprocessing | CLAHE output, and CLAHE reducing a one-sided shadow better than global equalization |
| Training | empty data, sample count, unreadable images skipped, stale model removed when all photos are gone, stray non-numeric folders ignored |
| Identification | two enrolled people told apart, non-face rejected as Unknown, exact behaviour at the threshold |
| Enroll flow | happy path, empty field, duplicate roll number, no camera, no face visible, two faces in frame (ignored), partial capture of 10 or more photos accepted, Ctrl+C rolls back |
| Recognize flow | no model, no camera, known person labelled, strict threshold gives Unknown, multiple faces per frame, Q quits |
| Smoothing | majority rules (ties are not a majority), one bad frame doesn't flicker, a stranger stays Unknown, confirmation only after a full window, two faces tracked separately, lost tracks dropped |
| Attendance | CSV format, one entry per person per day, new file each day, names with commas or Unicode; marked only after confirmation, never for Unknown |
| Menu | invalid choice, error messages instead of crashes, list, remove (photos and model cleaned up), unknown roll number |

Distances observed in testing: the same face under new pose and lighting scored **12–19**, a mirrored face about **50**, and non-faces or other people **114–167**. The default threshold of 70 sits comfortably between them. The test images are idealized, though, so recalibrate `MATCH_THRESHOLD` with your real webcam and lighting.

## Known issues

1. **The Haar cascade gives occasional false positives** on textured backgrounds. The threshold normally labels these "Unknown" (in testing, one such box scored about 122). Raising `minNeighbors` in `detect_faces` reduces them.
2. **Unpinned dependencies:** `opencv-contrib-python>=4.10` currently installs OpenCV 5.x, which works. Pin a version if you need reproducible lab machines.
3. **Upgrading from the original version:** preprocessing changed from `equalizeHist` to CLAHE, so photos saved by the old version don't match live faces exactly. Remove and re-enroll people who were enrolled before this change.

4. **Personal data stays local.** `data/` (face photos, names, attendance, model) is git-ignored. Earlier commits did include it, so it remains in the repository history until that history is rewritten or the repository is made private.
5. **Enrolled before the mirror fix?** The web UI used to send mirrored frames for recognition and for "Add photos". Recognition now uses the same orientation as enrollment; photos added with the old "Strengthen" button are stored mirrored, so re-enroll anyone who relied on it heavily.

Fixed: the web UI matched mirrored frames against unmirrored samples (median distance about 52 instead of 34 on real samples). Ctrl+C during enrollment used to leave a half-enrolled person, and a non-numeric folder in `data/faces/` used to break training. Both are now covered by tests.

## Limitations

LBPH is fast and needs very little training data, but it is a classical method. It is sensitive to large pose changes, heavy shadows and glasses or masks, and it cannot tell a live face from a printed photo. For production use, consider a deep face-embedding model (e.g. ArcFace or FaceNet) with liveness detection.
