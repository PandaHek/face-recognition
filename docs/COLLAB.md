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

## RITHIKHA NEEDS TO DO THIS: Git workflow

She is already a collaborator. She should **not fork**.

1. Clone the same repo:

```powershell
git clone https://github.com/PandaHek/face-recognition.git
cd face-recognition
```

2. Create her branch from latest `main`:

```powershell
git checkout main
git pull origin main
git checkout -b ui-cctv-search
```

3. Do the UI work on that branch only.

4. Commit:

```powershell
git add .
git commit -m "Add CCTV search UI"
```

5. Push the branch, not `main`:

```powershell
git push -u origin ui-cctv-search
```

6. On GitHub, open a Pull Request:

- base: `main`
- compare: `ui-cctv-search`

7. Wait for the backend owner to review and merge.

If `main` changes while she is working:

```powershell
git checkout ui-cctv-search
git pull origin main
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
