# Missing Person Search in CCTV

Offline lab system: upload a missing person’s photo and details, then scan a CCTV video to find where that person appears.

This is a **fully digital** application. There is no door, gate, or physical access hardware. Everything runs locally in a browser on the demo PC.

## Goal

Build a missing-person search tool that:

1. Accepts a missing-person case: name, case ID, last seen, notes, and reference photo(s).
2. Accepts a CCTV video file for testing.
3. Searches that video for the missing person.
4. Reports **found / not found**, timestamps, snapshots, and whether a hit was matched by **face** or **body**.

The old webcam attendance / Haar + LBPH demo is retired. Real CCTV needs a stronger stack: face detection + ArcFace-style matching, plus body matching when the face is too small.

**Engine:** InsightFace `PersonAnalysis` with `cheetah_l`. Face matches are preferred. Body matches are used only after a clear face hit.

## What is already done

- Old attendance / Face ID CLI, Haar-LBPH pipeline, and old lab PDF were removed.
- Flask app still starts at `http://127.0.0.1:5000`.
- Local SQLite case store in `data/cases.db` (created at runtime, not committed).
- `POST /api/cases` saves a case and reference photos.
- `POST /api/cases/<case_id>/scan` saves a CCTV video, matches the missing person with InsightFace, and returns sightings plus snapshot URLs.
- First CCTV UI from Rithikha on `ui-cctv-search`: case form, video upload, results timeline.
- That first UI is integrated on the demo PC. Backend matching and API keys were left unchanged.
- API contract in `docs/API.md`.
- Collaboration split in `docs/COLLAB.md`.
- Full instructions for the frontend Claude agent in `CLAUDE.md`.

## What is not done yet

- A good-looking final UI. The current first pass looks AI-sloppy. Rithikha should redo it with the Impeccable skill already installed on her local repo.
- Scan screen that plays the CCTV video fast, shows the search in real time, pings on a match, shows the frame and face, zooms the face square, and pulls out a missing-person report card.
- Lab report (Rithikha).
- GPU runtime (`onnxruntime-gpu`) if CPU scan is too slow.
- Tuning thresholds on real CCTV clips from the lab.

## Setup

Python 3.10+.

```powershell
cd C:\Users\cocii\face-recognition
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

Do **not** commit `.venv/`, `data/`, or CCTV videos.

## Run

```powershell
cd C:\Users\cocii\face-recognition
.\.venv\Scripts\python.exe run_web.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000).

## How the two of us split the work

| Owner | Branch | Job |
|---|---|---|
| Backend / demo PC | `engine-cctv-search` | InsightFace scan engine, matching, snapshots, API |
| Frontend: Rithikha | `ui-cctv-search` | Case form, live scan view, match ping, report card, report |

Do not both edit the API response shape. Follow `docs/API.md`.

## Next steps

### Backend owner

1. Keep the InsightFace scan, snapshots, and API keys as they are while the UI is redone.
2. Keep the JSON keys in `docs/API.md` unchanged.
3. After the redesigned UI comes back, test the scan screen with a real CCTV clip.

### RITHIKHA NEEDS TO DO THIS

Rithikha owns the frontend.

The first UI is in. It is not the final look. We want the UI to be good-looking, not AI-sloppy.

1. Read `CLAUDE.md` and `RITHIKHA_NEEDS_TO_DO_THIS.md` first.
2. Use the **Impeccable** skill already installed on her local repo. Tell Claude to overlook the whole project with Impeccable and redo the UI.
3. Rebuild the UI for case creation, CCTV upload, scan, and results.
4. On Scan, play the uploaded video as fast as possible and show the search happening in real time. When a match is found, ping, show that frame and the face, slightly zoom in on the face square with a smooth animation, pull out a small missing-person report card, and show on the side that this is the person.
5. Keep calling the same endpoints in `docs/API.md`. Do not change the backend.
6. Write the lab/viva report from this README goal, not from the old attendance story.

Paste this to her Claude:

```
Look at every file and heading that says RITHIKHA NEEDS TO DO THIS.
Start with RITHIKHA_NEEDS_TO_DO_THIS.md and CLAUDE.md.
Use the Impeccable skill already installed in this local repo. Overlook the whole project and redo the UI with Impeccable.
The current UI works as a first pass, but it looks AI-sloppy. Make it look good: clean, specific, and believable for a missing-person CCTV search.
On Scan:
- play the uploaded CCTV video as fast as the browser can
- scrub / show frames moving while the search is happening
- the moment a match is found, ping
- show that frame and the face
- slightly zoom in on the face square with a smooth animation
- pull out a small missing-person report card
- show on the side that this is the person
Keep docs/API.md unchanged. Do not edit backend, search_engine.py, db.py, or web/app.py.
Do not fork. Work on ui-cctv-search, push that branch, and open a PR into main.
```

Git workflow: she is already a collaborator, so she does **not** fork. `ui-cctv-search` already exists. Pull that branch, redo the UI, push the same branch, and open a PR into `main`. Full commands are in `RITHIKHA_NEEDS_TO_DO_THIS.md` and `docs/COLLAB.md`.

## Project layout

```
run_web.py           start the local webpage
web/                 Flask app, first-pass CCTV HTML/CSS/JS
db.py                SQLite cases
search_engine.py     InsightFace CCTV scan and sighting grouping
docs/API.md          frozen API contract
docs/COLLAB.md       branch / merge rules
CLAUDE.md                         main prompt for Rithikha's Claude
RITHIKHA_NEEDS_TO_DO_THIS.md      frontend task list
tests/test_cases.py  case + stub scan tests
data/                runtime only: cases, photos, videos, snapshots
```

## Tests

```powershell
pip install -r requirements-dev.txt
python -m pytest -q
```

## Limitations to say in viva

- Distant, dark, masked, or fully back-facing people can still be missed.
- Body matching can confuse people in similar clothes. Face matches are stronger evidence.
- This is a lab prototype for offline CCTV search, not a police production system.
- InsightFace pretrained models are for non-commercial research use, which fits a college lab.
