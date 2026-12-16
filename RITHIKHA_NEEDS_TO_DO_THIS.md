# RITHIKHA NEEDS TO DO THIS

This file is the frontend task list. If a heading or file says **RITHIKHA NEEDS TO DO THIS**, that work belongs to Rithikha.

Repo: `https://github.com/PandaHek/face-recognition`

## RITHIKHA NEEDS TO DO THIS: product

Build the UI for **Missing Person Search in CCTV**.

A user should be able to:
1. Create a missing-person case: name, case ID, last seen, notes, photos
2. Upload a CCTV video for that case
3. See results: found / not found, timestamps, snapshots, `matched_by`, similarity

Do not turn this into attendance, door access, or webcam Face ID.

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

Until matching is finished, scan returns `engine: "stub"` and `found: false`. Design the results page so later sightings can appear with the same field names.

## RITHIKHA NEEDS TO DO THIS: Git workflow

You are already a collaborator. Do **not** fork.

```powershell
git clone https://github.com/PandaHek/face-recognition.git
cd face-recognition
git checkout main
git pull origin main
git checkout -b ui-cctv-search
```

After the UI is done:

```powershell
git add .
git commit -m "Add CCTV search UI"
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

- Case form works with photo upload
- CCTV video can be uploaded and scanned
- Results page shows the scan JSON clearly
- UI already has slots for later sightings/snapshots
- PR is open from `ui-cctv-search` into `main`
