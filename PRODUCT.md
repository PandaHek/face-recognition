# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: college professors evaluating the project at a lab viva. They watch a student operate the tool on the demo PC (a desktop browser at `http://127.0.0.1:5000`) and judge whether the system works and whether the students understand it. The screens must make the matching process legible to them: what the system is looking for, what it is doing during a scan, and why a sighting counts as evidence.

Secondary, as the framing of the product itself: an investigator or campus-security operator at a desk, reviewing CCTV footage for one missing person. The product should be believable as that tool (the team brief asks for "a real investigation desk"), while explaining itself to the viva audience.

## Product Purpose

Missing Person Search in CCTV. An operator registers a missing-person case (name, case ID, last seen, notes, one or more reference photos), uploads a CCTV video, watches the scan, and gets a verdict: found or not found, with each sighting's time range, an evidence snapshot, whether it was matched by face or body, and a similarity score.

Success at the viva: the scan visibly runs, a match lands with a clear moment (ping, the frame, the face, a report card naming the person), and a professor can read each sighting as evidence without the student explaining every element.

## Positioning

Fully offline, local search of a recorded CCTV clip for one specific registered person, using InsightFace `PersonAnalysis` (`cheetah_l`). Face matches are primary evidence; body matches are only accepted after a clear face hit has taught the engine what the person looks like in that video. Nothing leaves the computer.

## Operating Context

- Runs on one demo PC; Flask server started with `python run_web.py`.
- Scan is a single blocking request: `POST /api/cases/<case_id>/scan` returns once, at the end. No streaming, websocket, or progress API. CPU scan can take a while.
- The frontend plays the uploaded video locally while waiting, then replays the result sighting by sighting.
- Two-person team: backend owner (engine, API) and Rithikha (frontend, lab/viva report). API contract frozen in `docs/API.md`.

## Capabilities and Constraints

- Endpoints (frozen, see `docs/API.md`): `GET /api/health`, `GET/POST /api/cases`, `GET /api/cases/<id>`, case photos, `POST /api/cases/<id>/scan`, snapshots at `/api/cases/<id>/snapshots/<file>`.
- Sighting fields: `start_sec`, `end_sec`, `matched_by` (`face` | `body`), `similarity` (0 to 1), `snapshot` (URL).
- The API returns no bounding-box coordinates. The backend draws the match box in green (RGB 70,180,40) with a label onto each snapshot JPEG; the box is the body box when available, otherwise the face box.
- Analysis samples 3 frames per second. Sightings are hits grouped within 2 seconds; a lone body-only frame is discarded.
- Frontend may only edit `web/templates/index.html`, `web/static/css/app.css`, `web/static/js/*.js`, `docs/` report files, and README run wording. Never `search_engine.py`, `db.py`, `web/app.py`, or `docs/API.md` keys.
- Terminology: case, case ID, reference photo, CCTV video/footage, scan, sighting, snapshot, face match, body match, similarity.

## Brand Commitments

- Name in use: "Missing Person Search" / "Missing Person Search in CCTV".
- Team brief (binding): look like a real investigation desk; strong type, spacing and contrast; real photos and real video frames as the visual material; no generic AI landing-page look; no decorative 3D camera, fake HUD, or filler illustration; motion only where it explains the scan or the match.
- Scope: not attendance, door access, or webcam Face ID.

## Evidence on Hand

- Real CCTV lab clips and reference photos exist on the teammate's demo PC (not in the repo; `data/` and videos are never committed).
- On this machine, only synthetic stand-ins exist for testing. Do not present stand-ins or sample data as real results; any preview data must be labelled as a sample.
- Viva limitations to state honestly: distant, dark, masked or back-facing people can be missed; body matching can confuse similar clothing; lab prototype, not a police production system; InsightFace models are non-commercial research use.

## Product Principles

1. Evidence over decoration: every pixel on the scan and results screens is footage, a photo of the person, or information about a match.
2. Show the work: the scan must visibly progress, and each sighting must say how it was matched and how strongly, so a professor can judge it.
3. Face first: face matches are stronger evidence than body matches, and the interface must never present them as equal.
4. Honest states: not found is a clean, explicit outcome; errors say what went wrong and how to fix it; sample data is labelled.
5. Offline and local: nothing implies cloud, accounts, or sharing.

## Accessibility & Inclusion

Not formally specified. Projector and laptop-screen legibility at a viva matters: high contrast, readable sizes, no meaning carried by colour alone. Respect reduced motion.
