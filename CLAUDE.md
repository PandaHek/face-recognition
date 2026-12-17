# Main prompt for Rithikha's Claude

Look at every file and heading that says **RITHIKHA NEEDS TO DO THIS**.

Start with:
1. `RITHIKHA_NEEDS_TO_DO_THIS.md`
2. Any README / COLLAB / HANDOVER section titled **RITHIKHA NEEDS TO DO THIS**
3. `docs/API.md` for the frozen API
4. The attached visual references for the UI. Do not use Impeccable or a frontend-design skill.

Do only the work listed under **RITHIKHA NEEDS TO DO THIS**.

Redo the UI from the references. The current screens should feel finished, with soft motion on scan, match, and registration. Do not use Impeccable or frontend-design.

Do not do backend matching, InsightFace, GPU setup, or API changes.

Repo: `https://github.com/PandaHek/face-recognition`
Branch: `ui-cctv-search`
Do not fork. Do not push to `main`. Push `ui-cctv-search` and open a PR.

## Paste this to Claude

```
Look at every file and heading that says RITHIKHA NEEDS TO DO THIS.
Start with RITHIKHA_NEEDS_TO_DO_THIS.md and CLAUDE.md.
Do not use Impeccable or a frontend-design skill. Redo the UI from the attached references.
Make it look good: soft, specific, and alive, with the scan and match motion described below.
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
