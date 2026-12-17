# DESIGN.md: Missing Person Search

The screens follow the attached references: a black field, a faint grid, a warm ember glow, pill navigation, large clean headlines, and orange actions. Product truth lives in `PRODUCT.md`.

## Tokens (`web/static/css/app.css`, `:root`)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#070707` | page ground |
| `--ink` | `#F6F4F1` | text |
| `--card` | `#121212` | panels |
| `--hot` | `#FF5A1F` | scan action, steps, connectors |
| `--red` | `#FF4D3A` | timeline sighting dots |

- Type: Outfit throughout. Headlines are large and tightly tracked.
- Primary actions are white pills. Start scan is the orange action.
- Motion follows the clip and the match: frames advance, a thin reading line tracks the playhead, the face travels to the comparison, and the report settles under the timeline.

## Screens

- Cases: centered headline, then photo cards with the name over the reference photo.
- New case: a centered two-step flow joined by a glowing connector.
- Scan: the person and footage controls sit above a wide stage. The timeline sits under the clip.
- Results: the person, clip figures, sighting marks, and snapshots.

## Scan and registration

While a scan runs, the clip plays fast, frames collect under the stage, and a thin line follows the playhead. On a match the face is marked, the cropped face moves to the comparison, the report settles under the timeline, and a red dot marks the sighting. After the replay the clip can be played and the timeline can be scrubbed.

Saving a case shows the reference photo, a drawn check, and the line that the face is registered and ready to search.
