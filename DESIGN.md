# DESIGN.md: Missing Person Search

Direction: **civic information sheet**. The missing person is the subject of every screen, and the CCTV footage is evidence shown beside them. This deliberately avoids the dark "surveillance dashboard" look. It is built with the Impeccable skill (Operate mode). Product truth lives in `PRODUCT.md`.

## Tokens (`web/static/css/app.css`, `:root`)

| Token | Value | Use |
|---|---|---|
| `--ground` | `#F2F1EC` | page background |
| `--panel` | `#FAF9F6` | hover rows, drop zones, raw JSON |
| `--ink` | `#121417` | text, 1–2px rules, stage frame |
| `--muted` | `#5E6268` | labels, meta |
| `--line` | `#D9D8D1` | 1px hairlines |
| `--blue` | `#1F3F8F` | top bar, primary buttons, face-match marks |
| `--red` | `#D52B1E` | **only** the match: box, ping, report title, "Seen in this footage" |
| `--screen` | `#0E0F10` | video stage |

- Type: Schibsted Grotesk, one family. Scale: 56 (person name) / 40 (page titles) / 28 (clip name) / 22 / 18 / 15 body / 13–12 labels. Weights 400/500/600/700/800.
- Zero radius everywhere. 1px hairlines, with 2px ink rules under page titles and around the report card.
- Photos are never tinted or filtered.
- Face match = solid blue bar. Body match = hatched blue bar. The same code is used in the timeline, the legend and the similarity meters.

## Layout

- 56px blue bar holding the name, four tabs (Cases, New case, Scan, Results) and the engine status.
- Scan: a 340px person column (case picker, photo, ID, name at 56px, facts list, red confirmation) beside the work area (clip header with actions, a 16:9 stage with a 220px evidence column showing "Face in footage" over "Reference photo", the live frame strip, the timeline, the status line and the report card).
- Below 1100px the person column stacks above the work area. Below 760px everything goes to a single column.

## Motion (all of it explains the scan or the match)

| Moment | Motion |
|---|---|
| Searching | Clip loops muted at 16×. Real frames are grabbed from it into the strip (slide-in 250ms). The playhead follows `currentTime`. |
| Match | A two-tone WebAudio ping, a seek to `start_sec`, and the snapshot shown. The red box rings once (`ping`, 1s ×2). |
| Face | After 450ms, the stage zooms 1.7× toward the face (`transform` 900ms, `cubic-bezier(.16,1,.3,1)`). The face crop fades in next to the reference photo. |
| Report | The card is pulled out with a `clip-path` reveal (420ms). The side confirmation uses the same reveal. |
| Views | 180ms opacity fade only. |

`prefers-reduced-motion` turns off all animations and transitions. The flow and sound stay the same.

## How the face is found without coordinates

The API returns no bounding box. The backend draws its match box in RGB(70,180,40) on each snapshot. `findBox()` in `app.js` scans a downscaled canvas for those green pixels and takes the rows and columns that are ≥55% of the peak as the box edges. A tall box (h > 1.3w) is a body box, so the face is taken as the top square. If no green box is found, the frame is shown without zoom.

## Don'ts

No eyebrow labels, gradients, glass, glows, 3D props, fake HUD, rounded cards or emoji. Red never decorates: it appears only when the person is found.
