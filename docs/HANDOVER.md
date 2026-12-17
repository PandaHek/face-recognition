# Handover note

The old webcam attendance Face ID project has been retired.

This repo is now a starter for **Missing Person Search in CCTV**.

Send Rithikha:

1. Repo URL
2. `CLAUDE.md` — main prompt
3. `RITHIKHA_NEEDS_TO_DO_THIS.md` — her full task list
4. `README.md`
5. `docs/API.md`
6. `docs/COLLAB.md`

The first UI from `ui-cctv-search` is already on the demo PC. Redo the look from the visual references. Do not use Impeccable or a frontend-design skill.

Ask her to tell Claude:

```
Look at every file and heading that says RITHIKHA NEEDS TO DO THIS.
Start with RITHIKHA_NEEDS_TO_DO_THIS.md and CLAUDE.md.
Do not use Impeccable or a frontend-design skill. Redo the UI from the attached references.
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
