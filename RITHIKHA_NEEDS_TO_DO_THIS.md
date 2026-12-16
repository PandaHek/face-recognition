# RITHIKHA NEEDS TO DO THIS

This file is the frontend task list. If a heading or file says **RITHIKHA NEEDS TO DO THIS**, that work belongs to Rithikha.

Repo: `https://github.com/PandaHek/face-recognition`

The first CCTV UI is already on `ui-cctv-search` and has been pulled onto the demo PC. That pass is the starting point. The next pass must look good.

## RITHIKHA NEEDS TO DO THIS: product

Build the UI for **Missing Person Search in CCTV**.

A user should be able to:
1. Create a missing-person case: name, case ID, last seen, notes, photos
2. Upload a CCTV video for that case
3. Watch the scan
4. See results: found / not found, timestamps, snapshots, `matched_by`, similarity

Do not turn this into attendance, door access, or webcam Face ID.

## RITHIKHA NEEDS TO DO THIS: look and Impeccable

The current UI is too AI-sloppy. We want a good-looking product UI.

Impeccable is already installed as a skill on this local repo. Use that skill. Do not skip it.

Ask Claude to:
1. Read the Impeccable skill
2. Overlook the whole project with Impeccable
3. Redo the UI with Impeccable so the pages, scan view, match moment, and report card all look finished

Make it look like a real investigation desk:
- strong type, spacing, and contrast
- real photos and real video frames as the visual material
- no generic AI landing-page look
- no decorative 3D camera, fake HUD, or filler illustration
- motion only where it explains the scan or the match

## RITHIKHA NEEDS TO DO THIS: scan experience

This is the part that must feel alive.

On the search / scan screen:
1. Show the uploaded CCTV video playing as fast as possible
2. Show the scan happening in real time: frames moving, a scrub / playhead crossing the clip
3. The moment a match is found, ping
4. Show that frame
5. Show the face
6. Slightly zoom in on the face square with a smooth animation
7. Pull out a small missing-person report card
8. Show on the side that this is the person: reference photo, name, case ID, last seen, notes
9. Use Impeccable so this scan, ping, zoom, and card all look good

Keep using the frozen scan endpoint in `docs/API.md`. `POST /api/cases/<case_id>/scan` still returns once, at the end, with `sightings`, timestamps, and `snapshot` URLs. Do not add a new API, websocket, or backend route.

While that request is running:
- play and scrub the local video as fast as the browser allows
- show that the search is in progress

When the response arrives:
- if `found` is true, jump through each sighting in time order
- ping on each match
- show `snapshot` for that frame
- zoom the face / match square
- open the report card and the side identity panel
- if `found` is false, stop the scan cleanly and say the person was not found

Face matches are stronger evidence than body matches. Show `matched_by` and similarity on the card.

## RITHIKHA NEEDS TO DO THIS: files

You may edit:
- `web/templates/index.html`
- `web/static/css/app.css`
- `web/static/js/app.js` or a new `web/static/js/search.js`
- lab/viva report files under `docs/`
- README wording for UI/run instructions if needed

You must not edit:
- `search_engine.py`
- `db.py`
- `web/app.py` API contracts
- `docs/API.md` keys
- InsightFace / GPU matching code

## RITHIKHA NEEDS TO DO THIS: API

Use only these endpoints from `docs/API.md`:

- `GET /api/health`
- `GET /api/cases`
- `POST /api/cases`
- `GET /api/cases/<case_id>`
- `GET /api/cases/<case_id>/photos/<filename>`
- `POST /api/cases/<case_id>/scan`
- snapshot images already returned as `/api/cases/<case_id>/snapshots/<filename>`

Scan returns `engine: "insightface"`. `found` may be true or false. Sightings include `snapshot` URLs. Keep using the same field names.

## RITHIKHA NEEDS TO DO THIS: Git workflow

You are already a collaborator. Do **not** fork.

The branch `ui-cctv-search` already exists. It now also has the InsightFace backend, the first UI, and these handoff notes. Pull that branch:

```powershell
git fetch origin
git checkout ui-cctv-search
git pull origin ui-cctv-search
```

Then redo only the UI on `ui-cctv-search`. Use the backend as it is. Do not rewrite matching code.

After the UI is done:

```powershell
git add .
git commit -m "Redo CCTV search UI with Impeccable"
git push -u origin ui-cctv-search
```

Then open a Pull Request from `ui-cctv-search` into `main`. Do not push to `main`. Do not merge unless asked.

## RITHIKHA NEEDS TO DO THIS: run locally

```powershell
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python run_web.py
```

Open `http://127.0.0.1:5000`.

## RITHIKHA NEEDS TO DO THIS: done when

- Impeccable was used to overlook the whole project and redo the UI
- The UI looks like a finished product, not an AI-sloppy first pass
- Case form works with photo upload
- Scan screen plays the video fast and shows the search happening
- A match pings, shows the frame and face, zooms the face square, and pulls out the report card
- The side panel shows that this is the missing person
- Results still show found / not found, timestamps, snapshots, `matched_by`, and similarity
- API keys stay unchanged
- PR is open from `ui-cctv-search` into `main`
