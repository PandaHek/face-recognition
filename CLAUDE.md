# Main prompt for Rithikha's Claude

Look at every file and heading that says **RITHIKHA NEEDS TO DO THIS**.

Start with:
1. `RITHIKHA_NEEDS_TO_DO_THIS.md`
2. Any README / COLLAB / HANDOVER section titled **RITHIKHA NEEDS TO DO THIS**
3. `docs/API.md` for the frozen API
4. The **Impeccable** skill already installed on this local repo

Do only the work listed under **RITHIKHA NEEDS TO DO THIS**.

Use Impeccable to overlook the whole project and redo the UI. The current first-pass UI is functional, but it looks AI-sloppy. Make it look like a real missing-person CCTV product: quiet, sharp, intentional. No generic AI dashboard chrome, no filler illustration, no decorative 3D camera, no glow-for-the-sake-of-glow.

Do not do backend matching, InsightFace, GPU setup, or API changes.

Repo: `https://github.com/PandaHek/face-recognition`
Branch: `ui-cctv-search`
Do not fork. Do not push to `main`. Push `ui-cctv-search` and open a PR.

## Paste this to Claude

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
