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

**Target engine:** InsightFace `PersonAnalysis` with `cheetah_l`.  
**Current engine:** a stub that can create cases and open/sample a video, but does **not** identify the person yet.

## What is already done

- Old attendance / Face ID CLI, Haar-LBPH pipeline, and old lab PDF were removed.
- Flask app still starts at `http://127.0.0.1:5000`.
- Local SQLite case store in `data/cases.db` (created at runtime, not committed).
- `POST /api/cases` saves a case and reference photos.
- `POST /api/cases/<case_id>/scan` saves a CCTV video, reads it with OpenCV, samples frames, and returns the frozen result JSON.
- Starter UI shell so the APIs can be clicked without waiting for the final frontend.
- API contract in `docs/API.md`.
- Collaboration split in `docs/COLLAB.md`.
- Full instructions for the frontend Claude agent in `CLAUDE.md`.

## What is not done yet

- Real face/body matching on CCTV (InsightFace).
- Sighting timeline, snapshots, and evidence frames.
- Final search UI and lab report.
- Tuning on real CCTV clips.

Until matching is implemented, every scan returns `found: false` and `engine: "stub"`. That is expected.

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
| Frontend: Rithikha | `ui-cctv-search` | Case form, video upload, results timeline, report |

Do not both edit the API response shape. Follow `docs/API.md`.

## Next steps

### Backend owner

1. Install InsightFace + GPU runtime on the demo PC.
2. Replace `search_engine.scan_video` with PersonAnalysis matching.
3. Group nearby hits into sightings with `start_sec`, `end_sec`, `matched_by`, `similarity`, `snapshot`.
4. Keep the JSON keys in `docs/API.md` unchanged.
5. Test with a real CCTV clip and a reference photo of the same person, plus a clip where that person is absent.

### RITHIKHA NEEDS TO DO THIS

Rithikha owns the frontend.

1. Read `CLAUDE.md` and `RITHIKHA_NEEDS_TO_DO_THIS.md` first.
2. Rebuild the UI for case creation, CCTV upload, and results.
3. Keep calling the same endpoints in `docs/API.md`.
4. Write the lab/viva report from this README goal, not from the old attendance story.

Git workflow: she is already a collaborator, so she does **not** fork. Clone this repo, work on `ui-cctv-search`, push that branch, and open a PR into `main`. Full commands are in `RITHIKHA_NEEDS_TO_DO_THIS.md` and `docs/COLLAB.md`.

## Project layout

```
run_web.py           start the local webpage
web/                 Flask app, starter HTML/CSS/JS
db.py                SQLite cases
search_engine.py     CCTV scan entry point (stub today)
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
