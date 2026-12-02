# Row and Grid: clear-region fallback

Row and Grid were written for a zone that was a clear rectangle. The zone is now the whole usable wall, with doors, windows, switches, vents and locked pieces as obstacles inside it. Both modes now look for the clear space a person would use when their first choice does not work.

Code: `packages/layout/src/{regions,row,grid}.ts`. Tests: `packages/layout/test/{regions,realistic,fallback.property,row,grid}.test.ts`.

## Rules as built

**Clear regions** (`regions.ts`). The maximal empty rectangles of the zone after every obstacle is grown by its clearance. A piece of positive size is legal exactly when it lies inside one of them. Order: largest area, then leftmost, lowest, widest.

**Row.** The first choice is unchanged: one line at `anchorY`, flowing around obstacles. It is kept when it is unbroken or an acceptable split. Otherwise the row is tried unbroken:

1. at the same height, in the widest clear region the row's band passes through (ties: larger, then leftmost);
2. in the clear region where the row can sit nearest `anchorY`. Ties: above before below, then the region whose own center is nearest `anchorY`, then larger, then leftmost. Warning `off-centerline` with the distance.

If neither exists, a split row is still returned; if the first choice failed, the result is a failure.

**Grid.** The first choice is unchanged: the block centered on the zone at `anchorY`. It is kept unless it fails or more than a quarter of its block's cells are blocked. Then every rows × cols block is also tried inside each clear region (centered across it, as near `anchorY` as it allows), and the first choice and these are ranked by: no skipped cells; distance of the used cells' center from (zone center x, `anchorY`), each axis divided by the zone's size; the higher block on a tie; then the old aspect and fullness ranking.

**Failures.** `reason` is unchanged. A failure now means no clear region holds the arrangement unbroken either (checked by brute force in `fallback.property.test.ts`). `gapThatFits` counts a gap that works in some region.

| Threshold | Value | Meaning |
| --- | --- | --- |
| `MAX_RUNS` (row) | 2 | More runs than this: try an unbroken row |
| `MIN_RUN_PIECES` (row) | 2 | A run of one piece is a poor split |
| `MAX_RUN_SEPARATION_DIVISOR` (row) | 3 | Runs more than a third of the zone's width apart are a poor split |
| `MAX_BLOCKED_SHARE` (grid) | 1/4 | More blocked cells than this: compare with clear regions |

## Before and after on the "Realistic:" fixtures

2" gap, 58" centerline. Positions are left edge × bottom edge, in inches.

| Wall | Mode | Before | After |
| --- | --- | --- | --- |
| 14' × 9', six 8×10 | Row | Failed, `blocked` | Unbroken under the window: x 77.5 to 135.5, bottom 19.5 (33 1/2" below the centerline) |
| | Grid | One column at x 80, bottoms 23 to 83 | The same (the first choice fits) |
| 14' × 9', twelve mixed | Row | Failed, `blocked`, no gap suggested | Fails: needs 137" × 20", largest clear space 33 3/4" × 88". Suggests a 1/8" gap, which fits under the window |
| | Grid | Failed, `blocked` | Fails: needs 106" × 42", largest clear space 33 3/4" × 88" |
| 12' × 8', 65" TV, three 11×14 | Row | Split 1 + 2 across the TV (x 17.75, then 102.4 and 115.4) | Unbroken left of the TV: x 3.75, 16.75, 29.75, on the centerline |
| | Grid | Top row of a 3 × 5 block, against the top margin (bottom 79) | One row directly above the TV: bottom 76 (25" above the centerline) |
| Example room, eight mixed | Row | Three runs (1 + 3 + 4) from x 4.75 to 274 | Unbroken above the TV: x 186.75 to 272.75, bottoms from 58.75 (7 3/4" above) |
| | Grid | 5 scattered columns with 9 cells skipped | 2 cols × 4 rows between the folding doors and the switch: x 80 to 109, y 32.75 to 91.25 (2 1/4" above) |

```
Example room, Row, after              folding doors      switch thermostat  door      TV
 ceiling ─────────────────────────────────────────────────────────────────────────────────────
                                                                              ▯▯▯▯▯▯▯▯   <- row, above the TV
 58" ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┌─────┐ ─ ─ ─ ─ ─ ▫ ─ ─ ▫ ─ ─ ┌───┐ ─ ─ ─ ┌────────┐ ─ ─ ─ ─ ─
                              │     │      vent             │   │       │   TV   │
 floor ───────────────────────┴─────┴──────▒▒▒──────────────┴───┴───────└────────┘───────────
```

## What the app should change

The app cannot be edited from this work. In `apps/web/src/doc/layoutMessages.ts`:

- **Fit failure.** `LayoutFailure` has two new optional fields, `largestClear` and `needed` (`{ w, h }` in sixteenths). When both are present and the reason is `blocked`, say: "The largest clear space is 33 3/4" × 88"; these pieces need 137" × 20"." A `largestClear` of 0 × 0 means nothing is clear. Copy both fields into `LayoutFitFailure`.
- **Off the centerline.** `LayoutWarning` has a new optional `distance` (sixteenths, positive above). When it is set, say "Placed 7 3/4" above the 58" centerline, in the nearest clear space" in place of "Couldn't center on 58"; moved to fit." Format it in the wall's display unit; the engine's `detail` is in inches only.
- **Gap button.** `gapThatFits` can now be a gap that only fits in a clear region, so re-running with it may also move the pieces off the centerline. No change is needed, but the summary after the re-run will carry the warning.
