# Salon: composing with a staying piece

Round 3 (`docs/spikes/salon-r3.md`) left one thing on its "still weak" list that the default room shows on first run: a piece the user keeps on the wall (a locked TV, art, a mirror) reached Salon only as a keep-out, and the cluster went wherever the clear wall was best, taking no notice of it. In the default room's "Right of the door" area the TV stands hard against the left end; 8 frames made a small block at the far right end of the area and 14 made a two-column tower the area's full height.

**Result: beside a piece, every one of the top five layouts on every such wall now stands against the piece at its clearance, and seed 0 shares a line with it. Hangable layouts in seeds 0–4, judged as a composition with the piece: 0 → 4 (TV and 8 frames), 0 → 3 (TV and 14), 0 → 2 (locked 30×40, wall 12), 0 → 4 (locked 24×36 near the end).** The eleven original walls without a piece, and the TV wall whose TV is now a piece, lay out exactly as before, to the pixel. The centered-piece case uses r3's centerpiece machinery unchanged and is still weak: 0 of 5. Most passes are marginal; see "Still weak".

Pictures: `docs/spikes/salon-locked/<wall>-before.png` and `<wall>-after.png` (seeds 0–4, best first; the staying piece is drawn dark), and `app-16-*.png`, `app-30-*.png` from the real app.

## Would I hang it?

Same rules as round 3 (a frame alone on the rim, a small frame floating with nothing level beside it, an unexplained hole or a lopsided cluster fails), plus one for these walls: **the piece and the frames must read as one composition.** A tidy cluster 20" away from a locked frame, or floating beside a TV with none of its lines, fails. "(m)" is marginal. Judged from the sheets, not the score.

| Wall | Before | After | Seeds 0–4 after | What is wrong with the rejects |
| --- | --- | --- | --- | --- |
| 13 Default room, TV, 8 frames | 0 | **4** | ✓(m) ✓(m) ✓ ✓(m) ✗ | 4: the two 16×20s above the TV and the 8×10s beside it do not meet: two groups. 0 is an L (16×20s over the TV, a column of five 8×10s beside it rising to their top): clean, but the column is a ladder. 1: three columns on the TV's bottom line, the middle one 8" taller. 3: one row over the TV and the column. |
| 14 Default room, TV, 14 frames | 0 | **3** | ✓(m) ✓(m) ✓(m) ✗ ✗ | 3, 4: round 3's 70" towers, now against the TV, still towers. 0: a row of five 8×10s over the TV, a gap short of three columns whose tops step down. 1, 2: the 16×20s in a row over the TV and a 3×3 block of 8×10s; the row's ends do not reach the TV's edge or the block's. |
| 12 Locked 30×40 off-center | 0 (r3: 3 as a cluster alone) | **2** | ✓(m) ✗ ✗ ✗ ✓(m) | 1, 2: blocks on the piece's bottom line that rise 10" over its top, small frames on top. 3: round 3's rejected shape, two small frames alone on the top corners. 0 is round 3's seed 0 against the piece; 4 is four columns exactly the piece's height. |
| 16 Locked 24×36 near the left end, 9 frames | 0 | **4** | ✓ ✓ ✓ ✓(m) ✗(m) | 4: a row of four small frames on top, the 7×5 alone at the bottom left. 0–2 are the same three columns, the piece's height, in different orders: one look, three seeds. |
| 15 Locked 24×36 centered, 10 frames | 0 | 0 | ✗(m) ✗(m) ✗ ✗ ✗ | Unchanged (r3's centerpiece). The right side is ragged, small frames (5×7, 7×5) float beside larger ones on both sides. |
| 2 TV at center | 3 | 3 | ✓(m) ✓(m) ✗ ✗ ✓(m) | Byte-identical sheet; r3's verdict stands. |

Before, on walls 12, 13, 14 and 16, no layout stood against the piece or shared a line with it. Judged as a cluster alone, as round 3 did, wall 12 had three passes and walls 13 and 16 about three each: the clusters themselves were not worse. What changed is where they are.

In the real app (default room, `app-16-after.png`, `app-30-after.png`, `app-30-after-shuffle-right.png`): the 16-frame onboarding run puts two 16×20s and an 8×10 in a row over the TV, right-aligned a gap short of a column of five 8×10s that stands on the TV's bottom line and rises to the row's top. The 30-frame Salon run puts a row of five 8×10s over the TV and three columns beside it on its bottom line; its Shuffle gives the 16×20s in a row over the TV's right half and a 3×3 block beside it. Before (`app-*-before.png`, taken in an earlier session on this branch before the change, same steps): an 8-frame block at the far right end, and a tower the area's height jammed against the right edge.

## What changed, in plain English

1. **The role.** `Obstacle.role` may now be `'piece'`: a gallery piece that stays where it is. The app sets it on every staying piece (`stayingPiece` in `toLayoutRequest.ts`, both the area/wall/selection/group builder and the shelf builder). Doors, windows, fixtures and trim have no role; keep-clear areas stay `'void'`.
2. **Who counts as a piece: locked pieces and pieces outside the run's scope alike.** A piece the user left unselected is on the wall next to whatever the run places, and the two will be seen as one group; the engine cannot tell "kept on purpose" from "not chosen this time", and should not, since the result on the wall is the same. Only large pieces (a square foot or more, `LARGE_OBSTACLE_AREA`) steer the plan, so a few unselected 8×10s never do; and pieces placed in other areas by a whole-wall areas run reach each area as `'void'` (distributeAreas), so neighbouring areas do not compose with each other. Tested in `toLayoutRequest.test.ts` and `shelfLayout.test.ts`.
3. **The plan** (`plan.ts`). Round 3's rules are `basePlan`, unchanged; Symmetric now calls it, so Symmetric never sees the new rules. Salon's `choosePlan` adds two, only when a large piece is in the zone:
   - **Centerpiece**: a piece on the zone's vertical center line, at any height, with room for a frame each side, when no large keep-out (void included) holds the natural anchor, is the centerpiece, at its own mid-height. A piece that covers the natural anchor was already the centerpiece in round 3 (rule one does not ask the role), which is why the TV wall is unchanged. "Usable room on both sides" is read as "on the center line": a mirrored composition around an off-center piece is off the wall's center by as much as the piece is, and on wall 12 would leave the right half of the wall bare. Off-center pieces get the next rule.
   - **Beside**: when the region (round 3's choice, unchanged) is the clear stretch right next to a piece at the anchor height (the piece's keep-out is the region's left or right edge), the plan is `'beside'`, with the piece as `center` and `side` saying which side the cluster is on. The default-room TV, wall 12 and wall 16 are this case.
4. **Candidates beside a piece** (`banded.ts`, `arrange.ts`, `bands.ts`):
   - every banded cluster the region plan makes, set against the piece's keep-out with its bottom, middle or top on the piece's line (`seatBeside`, `BESIDE_LEVELS`);
   - one to five columns on the open side standing on the piece's bottom line (`besideJobs`), as long as the piece; above a short piece that hangs low (`rowAbove`: its middle under the anchor height, a TV over a console) also a row above it, in two shapes, both a rectangle with the piece in its bottom corner: the row over the piece and the columns, the columns ending a gap under it; or the row over the piece alone, ending a gap short of the columns, which rise to its top (`besideWaste` is their cost). The row is laid from the piece's far edge, and again from the columns' end. A shape whose columns end more than a row apart (a staircase), or whose row is pushed more than two gaps over the piece's keep-out (a hole above the TV), is dropped.
   - the greedy variants' targets are round 3's centerpiece targets with the column on one side only (`centerTargets(…, facing)`).
5. **The score beside a piece** (`score.ts`): the piece and the frames are one shape. The bounding box is theirs together, so `fill`, `outline`, `edge`, `height` and `aspect` see the piece as part of the composition (its keep-out covers the rim, as a TV's does around a centerpiece). Notches count up to half the composition's size (`BESIDE_OUTLINE_DEPTH`, 20% elsewhere), so a tall block beside a wide TV shows the deep space it leaves above the TV. `aspect` also judges the frames' own block, so a tower beside a TV is still a tower. `center` is the composition against the zone's middle (on wall 12 that centers the piece and cluster together on the wall); `balance` its mass, the piece's included, against its own middle; `anchor` and `mirror` are 1. Two terms only this mode has: **`relation`** (the frames beside the piece stand at exactly its clearance and share its bottom, middle or top line, each falling to nothing two gaps off) and **`together`** (the share of frame area in one group of frames within a held distance of each other, without the piece's help). `height` weighs half as much here. The weights are `BESIDE_WEIGHTS`; region and centerpiece layouts are still totalled over `SCORE_WEIGHTS` alone, in the same order, so their scores are bit-identical.

Unchanged: the region and centerpiece plans, every generator and score term on them, the greedy packer and its clean-up, the pool, Symmetric, Grid, Row, the failure report.

### Walls without a piece

`choosePlan` returns `basePlan`'s plan when the zone has no large piece, and every new code path is gated on `plan.mode === 'beside'` or a piece-only plan. Checked three ways:

- All 576 results of a scratch run (every fixture × seeds 0–15 in Salon, the Symmetric walls × seeds 0–7, the default room's areas run for 16 and 30 frames × 4 seeds), compared as JSON before and after: only walls 12, 13, 14, 16 and the two areas runs changed.
- The twelve round-3 sheets re-rendered: walls 1 and 3–11 are byte-identical PNGs, and identical to `docs/spikes/salon-r3/*-top5.png`; wall 2 (its TV now a piece) is byte-identical too, as is wall 15 (a centered piece, round 3's centerpiece).
- In the tests: `choosePlan` equals `basePlan` on every fixture without a piece, and the TV wall with the role deep-equals the TV wall without it for seeds 0–15. The existing `salon.walls` and property tests pass; the one assertion changed is for wall 12, which has a piece.

### The multi-area split

`distributeAreas` needed no change. Its capacity estimate (an area's area less its keep-outs) counted the wall above and below the TV that round 3 never used (the cluster lived in the strip right of the TV: about 3,000 sq in of an estimated 5,150). Salon now also uses the 24" above the TV, about 4,400 sq in in all, so the estimate is closer than it was; the 14" strip under the TV is still counted and still unused. Its tests pass, and one more checks that both onboarding sets stand against the TV on its bottom line in a whole-wall run.

## What I tried, in order

1. **Region clusters seated against the piece at three heights**, scored on the frames alone. Clusters moved to the piece, but with the score unchanged a low TV drew everything up to the anchor height and nothing related to the TV's lines. Kept the seating; scored on the composition instead.
2. **The TV wall's arrangement with one side**: columns centered on the TV's mid-height, row above centered on the TV. Rows above floated over the TV's left part and the composition never closed. Replaced by the two rectangle shapes, columns on the TV's bottom line.
3. **Composite score, round-3 weights.** Ranked "two 16×20s over the TV, 8×10s beside it, not touching" first on the 8-frame wall: each half scored perfect `structure`, and the TV held both. Added `together` (6, then 10) and `relation`.
4. **`height` at full weight.** A 58" tower beside the low TV put the composition's middle at the anchor height and won. Halved it beside a piece, judged the frames' own block in `aspect`, and let notches count deeper.
5. **Rows above any short piece** (round 3's `isShortCenter`). Put rows over the 30×40 and the 24×36 near the 96" ceiling. Restricted to pieces that hang low (`rowAbove`).
6. **Row from the piece's far edge only.** Left a 6" river between the row and the columns when the row came out short. Now also laid from the columns' end; the score picks.
7. **Staircases and floating rows** from the column shapes when the frames did not fit them: dropped in the generator rather than out-scored.
8. **One to three columns.** Wall 12 never got columns as tall as the piece with twelve frames; one to five did. Past 16 frames that cost a quarter of a 30-frame call for almost nothing, so there only counts that come near the piece's height are tried (`BESIDE_REACH`), as round 3 does for band shapes.
9. **Not tried: wall 15.** The centered piece goes through round 3's centerpiece code, which the TV wall shares; changing it for pieces would change the TV wall too. Left as it was.

## Tuning values added

All in `tuning.ts`, one comment each.

| | |
| --- | --- |
| Generators | `BESIDE_COLUMNS` 1–5; `BESIDE_LEVELS` bottom, middle, top; `BESIDE_REACH` 0.5–2 × the piece's height past 16 frames |
| Score | `BESIDE_WEIGHTS` = round-3 weights with `height` 3 (was 6 there), plus `relation` 4 and `together` 10; `BESIDE_OUTLINE_DEPTH` 0.5; `RELATION_REACH` 2 gaps |
| In code | staircase: columns more than a mean row (frame height + gap) apart; floating row: more than two gaps over the keep-out; `together` reach: gap + `HELD_SLACK` gaps + a quantum |

## Timings

Node, 20 runs after a warm-up (`salon.timing.test.ts`), load average about 5 on 14 cores, so not a quiet machine.

| Case | Median | Max |
| --- | --- | --- |
| 30 frames, window wall (no piece; the budget case) | 80 ms | 93 ms |
| 30 frames beside the locked 30×40 (new test) | 78 ms | 88 ms |
| The same wall without the role (round 3's path) | 74 ms | 74 ms |
| Default room, TV and 14 frames | 58 ms (36 ms without the role) | 68 ms |
| Default room, TV and 8 frames | 20 ms (14 ms) | 21 ms |

Before the `BESIDE_REACH` filter the 30-frame beside case was 99 ms. The banded search is still bounded by `BAND_EVALUATIONS` trial moves, never by the clock.

## Tests

- `salon.plan.test.ts`: the piece role reaches the fixture; no-piece walls plan as `basePlan`; a piece on the natural anchor plans exactly as an obstacle there; a piece on the center line above eye level is the centerpiece at its mid-height, but not as a void or plain obstacle, not when another keep-out holds the anchor, not without room on a side; the larger of two; beside on either side, and not for a void, a plain obstacle, a low piece, a small piece or a piece that does not bound the region; the default room's TV; `basePlan` ignores the role; `rowAbove`.
- `salon.walls.test.ts`: the TV wall with the role equals it without; for walls 12–16 the contract over seeds 0–15; beside: in the top five the frames stand at exactly the clearance, none on the far side, every frame with a neighbour at the gap; seed 0 shares a line, holds together and goes no lower than the piece, and is nearer the piece than before; the centered wall has frames on both sides. Wall 12's "on the axis" assertion now applies to region plans only (comment beside it).
- `salon.score.test.ts`, `salon.bands.test.ts`, `salon.arrange.test.ts`, `salon.targets.test.ts`, `salon.banded.test.ts`: the composite terms, `relation`, `together`, `besideWaste`, one-sided rows, `seatBeside`, one-sided targets, beside layouts valid and against the piece, rows only over a low piece and never floating, the count filter.
- `salon.property.test.ts`: walls with one large piece (at an end, centered, anywhere) and sometimes a switch: valid, deterministic, and never a failure where the same wall without the role had a layout (160 runs: 93 beside, 52 centerpiece, 15 region plans).
- `salon.timing.test.ts`: 30 frames beside a piece.
- `areas.test.ts`: the default room's right area stands against its TV in a whole-wall run, for both onboarding sets.
- App: `toLayoutRequest.test.ts` (who gets the role; five existing expectations gained `role: 'piece'`), `shelfLayout.test.ts` (one), `fixtureJson.test.ts` (the debug page's fixture JSON keeps the role).
- Coverage of `packages/layout/src/salon`: 100% lines and branches.

## Still weak

- **Marginal passes.** Of 13 passes after, 4 are clean. The frame sets are hard: two 16×20s and a pile of 8×10s beside a 48" TV have no clean rectangle, so the best layouts have stepped column tops, a row that stops short of an edge, or a ladder of small frames.
- **Towers survive in the 14-frame pool.** Its pool is seven layouts; two are round 3's region towers, now beside the TV, and they fill seeds 3 and 4.
- **Wall 12 is not better by count**: round 3 had three tidy clusters, unrelated to the piece; now two, both composed with it. Blocks that rise above the piece's top still rank high.
- **Wall 15, the centered piece**, is round 3's centerpiece code and fails all five: small frames float beside large ones around a tall portrait piece.
- **Near-duplicates**: wall 16's top three are one partition with its columns in three orders.
- **Small pieces** (under a square foot) still only keep-outs: a locked 8×10 is avoided, not built in.
- **Pieces above or below the region** (a wide painting under the cluster) are handled only by round 3's furniture rule, which centers on them; nothing lines up with them.
- **The 'piece' role for out-of-scope pieces** is a product decision: a user who selects half a cluster and arranges it will now see it composed with the large frames left behind.
- Timings were measured on a loaded machine; the beside path costs 5–60% more than round 3's on the same wall.

## Reproduce

```
pnpm vitest run --project layout
cd apps/web && SALON_SHOTS_DIR=../../docs/spikes/salon-locked SALON_SHOTS_SUFFIX=-after SALON_WALLS=2,12,13,14,15,16 \
  E2E_PORT=4193 E2E_OUT_DIR=dist-e2e-locked pnpm exec playwright test -c playwright.perf.config.ts salon-screens
```

The `-before` sheets were made the same way on f3f1bc0 with only the role type, the new fixtures and the debug page's dark piece added: the engine did not read the role yet.
