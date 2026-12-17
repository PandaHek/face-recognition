# Collaboration rules

Two people. One GitHub repo.

Repo: `https://github.com/PandaHek/face-recognition`

## Roles

- Backend owner, demo PC: branch `engine-cctv-search`
- Frontend owner, Rithikha: branch `ui-cctv-search`

## First handover

1. Backend owner pushes this starter on `main`.
2. Frontend owner clones the repo and creates `ui-cctv-search`.
3. Backend owner works on `engine-cctv-search`.
4. Each person pushes only their branch and opens a PR into `main`.
5. Merge engine first, then UI, then the backend owner does the final wiring on the demo PC.

## Current handover

Rithikha already pushed a first CCTV UI on `ui-cctv-search`. The demo PC has those three frontend files. The next UI pass must look good. Redo it from the visual references. Do not use Impeccable or a frontend-design skill. Scan must play the video fast, show the search, ping on a match, zoom the face, and pull out the missing-person report card. Details are in `RITHIKHA_NEEDS_TO_DO_THIS.md`.

## RITHIKHA NEEDS TO DO THIS: Git workflow

She is already a collaborator. She should **not fork**.

1. Clone the same repo:

```powershell
git clone https://github.com/PandaHek/face-recognition.git
cd face-recognition
```

2. The branch already exists. It now has the backend, first UI, and handoff notes. Update it:

```powershell
git fetch origin
git checkout ui-cctv-search
git pull origin ui-cctv-search
```

3. Do the UI work on that branch only. Redo the look from the visual references. Do not use Impeccable or a frontend-design skill. Leave the backend files alone.

4. Commit:

```powershell
git add .
git commit -m "Redo CCTV search UI"
```

5. Push the branch, not `main`:

```powershell
git push -u origin ui-cctv-search
```

6. On GitHub, open a Pull Request:

- base: `main`
- compare: `ui-cctv-search`

7. Wait for the backend owner to review and merge.

If `ui-cctv-search` changes while she is working:

```powershell
git checkout ui-cctv-search
git pull origin ui-cctv-search
```

Then fix any conflicts and push the same branch again.

## Do not

- Push unfinished work straight to `main`
- Commit `.venv/`, `data/`, or CCTV videos
- Change `docs/API.md` alone
- Rebuild the other person's files

## Send the frontend agent

Give her Claude:

- this repo
- `CLAUDE.md` — main prompt: look at things that say **RITHIKHA NEEDS TO DO THIS**
- `RITHIKHA_NEEDS_TO_DO_THIS.md`
- `docs/API.md`
- `docs/COLLAB.md`
- branch name `ui-cctv-search`
- the visual references for the UI
- the paste prompt in `CLAUDE.md` and `docs/HANDOVER.md`
