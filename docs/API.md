# API contract

Do not change these routes or JSON keys without both owners agreeing.

Base URL: `http://127.0.0.1:5000`

Errors always look like:

```json
{ "ok": false, "error": "message" }
```

## GET /api/health

```json
{
  "ok": true,
  "app": "missing-person-cctv-search",
  "engine": "stub"
}
```

When matching is implemented, `engine` becomes `"insightface"`.

## GET /api/cases

```json
{
  "ok": true,
  "cases": [
    {
      "id": 1,
      "case_id": "MP-001",
      "name": "Ritikha",
      "last_seen": "Library gate",
      "notes": "blue jacket",
      "created_at": "2026-12-16T19:00:00",
      "photos": ["ref.jpg"],
      "photo_urls": ["/api/cases/MP-001/photos/ref.jpg"]
    }
  ]
}
```

## POST /api/cases

`multipart/form-data`

| Field | Required | Notes |
|---|---|---|
| `name` | yes | missing person name |
| `case_id` | yes | letters, numbers, `_`, `-` |
| `last_seen` | no | place/time text |
| `notes` | no | clothes, height, etc. |
| `photos` | yes | one or more image files |

Success:

```json
{
  "ok": true,
  "case": { "...same fields as list item..." }
}
```

## GET /api/cases/<case_id>

```json
{ "ok": true, "case": { "...": "..." } }
```

## GET /api/cases/<case_id>/photos/<filename>

Returns the image file.

## POST /api/cases/<case_id>/scan

`multipart/form-data` with field `video`.

Current stub success:

```json
{
  "ok": true,
  "case_id": "MP-001",
  "found": false,
  "engine": "stub",
  "message": "Video scanned, but face-body matching is not implemented yet. InsightFace PersonAnalysis will replace this stub.",
  "video": {
    "filename": "clip.mp4",
    "fps": 25.0,
    "frames": 300,
    "duration_sec": 12.0,
    "sampled_frames": 36,
    "analysis_fps": 3
  },
  "reference_photos": 2,
  "sightings": []
}
```

Final success, after InsightFace is wired:

```json
{
  "ok": true,
  "case_id": "MP-001",
  "found": true,
  "engine": "insightface",
  "message": "Missing person found in CCTV.",
  "video": {
    "filename": "clip.mp4",
    "fps": 25.0,
    "frames": 300,
    "duration_sec": 12.0,
    "sampled_frames": 36,
    "analysis_fps": 3
  },
  "reference_photos": 2,
  "sightings": [
    {
      "start_sec": 12.4,
      "end_sec": 18.1,
      "matched_by": "face",
      "similarity": 0.72,
      "snapshot": "/api/cases/MP-001/snapshots/12.jpg"
    }
  ]
}
```

`matched_by` is `face` or `body`. Face hits are stronger evidence.

## Future route

`GET /api/cases/<case_id>/snapshots/<filename>` will return evidence images. Frontend can reserve space for this now.
