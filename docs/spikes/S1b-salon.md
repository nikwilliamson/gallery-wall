# S1b: Salon packing quality, round two

Spike branch `worktree-agent-ad6bf9b7c8b3a057f`. Throwaway code in `packages/layout/src/salon/`; not for merge. Round one is `docs/spikes/S1-salon.md`.

## Verdict

**The exit criterion is met, narrowly: at least 3 of the top 5 layouts are hangable on all eight walls.** Four walls sit at exactly 3, and five of the 28 passes are marginal. The algorithm is still round one's B (corner-candidate greedy) with four additions that did the work: a plan step that picks where the cluster goes, a target box, small frames packed as pairs, and a pool ranked by a score fitted to my own judgements.

The zone is the whole usable wall on every wall. Doors, the window, the TV and the sofa are obstacles inside it.

| Wall | Round one (B) | Round two | Top 5 seeds, best first | Picture |
| --- | --- | --- | --- | --- |
| 1 Clear, 12 | 5 (two distinct) | **4** | 16 ✓, 1 ✓, 2 ✓, 3 ✓, 4 ✗ | `S1b/1-clear-top5.png` |
| 2 TV, 10 | 2 | **3** | 16 ✓, 1 ✓, 2 ✓, 3 ✗, 4 ✗ | `S1b/2-tv-top5.png` |
| 3 Door at left, 12 | 3 (door outside the zone) | **4** | 16 ✓, 1 ✓, 2 ✓, 3 ✓, 4 ✗ | `S1b/3-door-top5.png` |
| 4 Switch mid-wall, 9 | 1 | **3** | 16 ✓, 1 ✓, 2 ✗, 3 ✗, 4 ✓ (marginal) | `S1b/4-switch-top5.png` |
| 5 Narrow, 8 | 4 | **4** | 15 ✓, 1 ✓, 2 ✗, 3 ✓, 4 ✓ | `S1b/5-narrow-top5.png` |
| 6 Window, 25 | 2 | **3** | 16 ✓ (marginal), 1 ✓, 2 ✓ (marginal), 3 ✗, 4 ✗ | `S1b/6-window-top5.png` |
| 7 Door mid-wall, 14 | new | **4** | 16 ✗, 1 ✓, 2 ✓, 3 ✓, 4 ✓ (marginal) | `S1b/7-door-mid-top5.png` |
| 8 Sofa, 9 | new | **3** | 16 ✓, 1 ✓, 2 ✗, 3 ✗, 4 ✓ (marginal) | `S1b/8-sofa-top5.png` |

Round one's wall 1 score of 5 was two arrangements shown five times; round two's 4 are four arrangements, though seeds 16 and 1 are near twins. Walls 3 and 6 are not like for like: the door is now inside the zone and the window is 48" wide, not 36".

What is wrong with each rejected layout:

- **1, seed 4.** The three smallest frames sit singly at three different spots on the rim.
- **2, seed 3.** The right column's two frames are offset sideways from each other. **Seed 4:** a hole in the right column between the top frame and the bottom one.
- **3, seed 4.** Same arrangement as wall 1 seed 4.
- **4, seed 2.** One 10×8 hangs alone at the lower left with a hole between it and the switch. **Seed 3:** a 7×5 dangles under a 5×7 beside the switch, and an 8×10 sticks up alone at the top left.
- **5, seed 2.** The 7×5 floats between two rows with nothing beside it.
- **6, seed 3.** Ragged top edge of seven small frames and one frame poking out on the left. **Seed 4:** a column of three small frames down the left edge and a half-row hanging off the bottom.
- **7, seed 16.** On the left of the door one frame sticks up alone above a pair of small frames; the right side is fine.
- **8, seed 2 and seed 3.** One frame stands alone on the top-left corner like a chimney, and the two smallest frames sit singly instead of as a pair.

Marginal passes: wall 4 seed 4 (pair of small frames in the bottom row beside the switch), wall 6 seeds 16 and 2 (cluttered top-right corner; a bottom row of small frames), wall 7 seed 4 (one frame alone at the top right), wall 8 seed 4 (largest frame at the bottom left). Wall 4's largest frame sits above the switch on every layout, so it is never in the middle of the cluster.

Other pictures: `S1b/<wall>-sheet.png` (16 seeds), `S1b/<wall>-best.png`, and `S1b/<wall>-vs-round1.png` for walls 1–6.

## The algorithm as it stands

Lengths are whole sixteenths. A frame "touches" a neighbour when they face each other at exactly the gap. A "keep-out" is an obstacle grown by its clearance.

1. **Sort the obstacles.** Large: one square foot or more (doors, windows, TVs, sofas). Small: everything else (switches, outlets, vents). Only large obstacles steer the plan; small ones are just keep-outs.
2. **Plan where the cluster goes.** The natural anchor is the zone's center x at `anchorY`.
   - *Centerpiece:* a large obstacle's keep-out covers the natural anchor and there is room for the narrowest frame on both sides of it. The cluster is built around the obstacle and balanced about its vertical center line. (TV wall, door mid-wall.)
   - *Region:* otherwise, find every maximal clear rectangle among the large keep-outs and take the largest. A rectangle that does not span `anchorY` counts at half its area; one that cannot hold the largest frame counts at a quarter. The axis is the rectangle's center x, or the center of a large obstacle directly beneath it that spans 40% or more of its width (a sofa). The target height is `anchorY` clamped into the rectangle.
3. **Pair the small frames.** A frame under 25% of the largest frame's area is small. Small frames are paired, side by side or stacked, the gap apart and centered on each other, and each pair is packed as one block. With six or more small frames the pairs are paired again into two-by-two blocks.
4. **Make K variants** (48 for up to 12 frames, then 576 ÷ frame count, at least 12). Each has:
   - an order: area descending, each area scaled by 1 ± 0.35; in region mode the largest frame is always first;
   - a pairing: rows, columns, rows, none, in turn;
   - a target. *Region:* a box whose area is the frames' area (each with half a gap around it) divided by 0.92, 0.84 or 1.0, with aspect 1.4, 1.0, 1.8, 1.2 or 1.6 (± 10%), centered on the axis at the target height and kept inside the region. *Centerpiece:* a side box that is the obstacle's keep-out plus one column on each side, as tall as the obstacle itself; if that is more than the frames need (a door), as tall as they need and centered on `anchorY`. If the columns cannot hold every frame and there is room above, add a band above the obstacle, as wide as the obstacle and as tall as the tallest left-over frame. Column width is the widest frame (a TV also tries widest + gap + narrowest; a door also tries two columns). Nothing is planned below a centerpiece.
5. **Place the frames greedily**, in order. Candidate positions sit exactly the gap from one placed frame (or the clearance from an obstacle) on one axis, and on the other axis are aligned with that frame, abut a second one, or are flush with the target or with the cluster's bounding box. Each candidate is checked by plain separation tests against the zone, every obstacle and every placed frame. The cheapest valid one wins:
   - distance out: in region mode the frame's far extent from the target's center, in a norm stretched to the target's shape; around a centerpiece, how far the frame sticks out past the obstacle's sides or its top. Scaled down for small frames;
   - plus 2 per sixteenth outside the target;
   - plus 1 per sixteenth the cluster's centroid moves off the axis (the centerpiece counts as mass on the axis);
   - minus 0.5 per sixteenth of edge on a target edge, 0.25 per sixteenth of edge touching a neighbour, 24 per edge that continues a touching neighbour's edge line, 32 per side with a neighbour, 96 per edge on the cluster's bounding box.

   The first frame in region mode goes as near the target's center as is valid. If that would leave a strip on each side too narrow for half the other frames, it starts from the target's left or right edge (narrow walls). One variant in five starts it on the target's bottom edge.
6. **Pocket fill.** Smallest first, each frame in the smaller half, and any frame with less than one full side covered, is tried at every candidate position and moved to where the most of its sides are covered without sticking out past the rest of the cluster.
7. **Justify.** A rim frame within 3" of the cluster's outer edge moves out to it, if it keeps a side and a half covered.
8. **Recenter** (region mode): slide the whole cluster so its bounding box is centered on the axis at the target height, as far as stays valid.
9. **Check and score.** Blocks become frames again. `validatePlacements` must pass or the variant is dropped. The score is below.
10. **Pool.** Drop exact repeats (same picture after mirroring or swapping same-size frames). Sort by score. Walk down the list and drop any layout that keeps 70% or more of its frame area in place (same size, within two gaps) relative to one already kept. Keep 16. **The seed picks `pool[seed mod size]`**: seed 0 is the best layout and each Shuffle shows the next best different one.
11. **If nothing fits:** try the whole zone as the target, then plain bottom-left packing. If that fails too, return a failure with the smallest unplaced set found, `gapThatFits` by bisection on the gap, `zoneGrowth` by bisection on growing the zone in proportion, and reason `blocked` when the frames fit the same zone with no obstacles.

One change needs a decision: the variants no longer depend on the seed (the RNG is `createRng` with a fixed seed), so the result is still deterministic but Shuffle cycles through at most 16 layouts.

## Score

Every term is 0–1; the total is the weighted mean.

| Term | Weight | What it measures |
| --- | --- | --- |
| fill | 6 | Frame area (each with half a gap around it) plus swallowed keep-outs, over the bounding box |
| edge | 3 | Share of the bounding-box outline with a frame edge on it |
| attached | 3 | Mean over frames of sides covered by neighbours, two full sides scoring 1 |
| straggler | 3 | The worst frame: 1 when every frame has one full side covered |
| height | 3 | Bounding-box center height against the target height |
| anchor | 2 | Largest frame near the middle of the cluster (always 1 around a centerpiece) |
| center | 1.5 | Bounding box centered on the axis |
| aspect | 1 | Bounding box between 0.9:1 and 2.2:1, unless the region forces it |
| balance | 0.5 | Left/right mass about the axis |
| alignment | 0.5 | Share of frame edges on a line shared with another frame |
| gaps | 0.5 | Share of facing neighbours at exactly the gap, not up to three gaps |

**Agreement with my judgements.** I judged the top eight layouts on each wall (64 layouts, 36 hangable) under round one's style of weights. The score put a hangable layout above a rejected one on the same wall in 82% of pairs. `fill` alone managed 82%, `edge` 72%, `attached` 70%; `balance`, `alignment` and `gaps` were at or below chance. After moving weight to `fill`, `edge`, `attached` and `anchor`, agreement on the same 64 was 91%. That figure is fitted to the sample. `height` then went from 1 to 3 because wall 4's top layout sat 13" above the centerline.

On the final top fives (40 layouts, judged after the refit) agreement is 30 of 40 pairs, 75%. The best-scored layout is hangable on 7 of 8 walls; wall 7's is the exception. Rejected layouts are mostly ranked 3rd to 5th.

## Measurements

Seeds 1–16, gap 2", `anchorY` 57". From `packages/layout/test/salon.spike.test.ts`; full table in `docs/spikes/S1b/measurements.md`. "Distinct" is after canonicalization. Score columns are for the best seed.

| Wall | Plan | OK/16 | Distinct | Median ms | Total | fill | edge | attached | straggler | anchor |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Clear, 12 | region | 16 | 16 | 19.7 | 0.92 | 0.91 | 0.71 | 0.93 | 1.00 | 0.93 |
| 2 TV, 10 | centerpiece | 16 | 16 | 15.8 | 0.86 | 0.87 | 0.59 | 0.96 | 1.00 | 1.00 |
| 3 Door at left, 12 | region | 16 | 16 | 27.4 | 0.92 | 0.91 | 0.71 | 0.93 | 1.00 | 0.93 |
| 4 Switch, 9 | region | 16 | 16 | 20.7 | 0.83 | 0.83 | 0.56 | 0.88 | 1.00 | 0.53 |
| 5 Narrow, 8 | region | 16 | 15 | 9.0 | 0.84 | 0.86 | 0.57 | 0.85 | 1.00 | 0.53 |
| 6 Window, 25 | region | 16 | 16 | 54.0 | 0.87 | 0.85 | 0.52 | 0.89 | 1.00 | 0.93 |
| 7 Door mid-wall, 14 | centerpiece | 16 | 16 | 32.6 | 0.92 | 0.93 | 0.70 | 0.96 | 1.00 | 1.00 |
| 8 Sofa, 9 | region | 16 | 16 | 15.6 | 0.89 | 0.92 | 0.79 | 0.86 | 1.00 | 0.63 |

- **30 frames:** 60–63 ms median, 65 ms max in Node. 42 ms median, 43 ms max in the browser worker (headless Chromium, through the debug page). Target is under 100 ms. One dev machine, after a warm-up call.
- Every success passed `validatePlacements` and sat on the 1/8" grid. On the best seed of every wall, every frame's nearest neighbour is at exactly the gap; over the top five seeds the lowest share is 90% (TV wall).
- The fast-check property (valid layout or failure, never invalid; deterministic; a suggested `gapThatFits` really fits) holds over 500 random walls. 282 of them produce a layout.
- Round one's mean `edge` on wall 1 was 0.58–0.66 under a different definition, so the two are not comparable.

## Still weak

- **The verdicts are one person's, on one frame set per wall.** Six passes are marginal and four walls have no margin. A different mix of sizes could fall under 3.
- **25 frames.** 3 of 5 with two marginal. Seven small frames still clutter one corner or form a half-row. Only 23 variants run at this size (19 at 30 frames) to stay inside the time budget.
- **TV.** The 16×20 always takes one side with one frame above it, so the two columns never match, and the row above has a ragged top edge. Nothing is ever placed below.
- **Door mid-wall.** Both sides are used. Nothing bridges above the door: on an 8' wall there is 6.5" above the casing's clearance. Bridging on a taller wall is untested.
- **Switch mid-wall.** The cluster swallows the switch and the largest frame sits above it, off-center. Reads as planned in three of five; there is no rule that makes it so.
- **Justify** widens some inner gaps by up to 3". `gaps` is 0.79–0.91 on four walls.
- **Near twins** get past the look-alike filter (wall 1, seeds 16 and 1).
- **Shuffle** wraps after at most 16 layouts, and the later ones are visibly worse (see the contact sheets).
- **Score.** Weights were fitted by hand on the same eight walls. The top layout was rejected on wall 7.
- **Not looked at:** a region too small for every frame (the rest spill out under the outside-target cost); two comparable regions either side of an off-center door (one side is used); locked frames as obstacles inside the cluster; groups; pair keys; walls so tight that only the bottom-left fallback fits.

**Acceptable for v1?** Yes as the first layout a user then adjusts, which is what the PRD asks of auto-distribute. Not as a result to hang unedited: about two layouts in five need a frame or two moved. The plan step and small-frame pairing should go to production as they are; the greedy's weights and the score should be treated as tunable.

## Acceptance tests for M1.10

Replace "largest item's center within 15% of the zone's half-size from center" with these. Use the eight fixture walls in `packages/layout/src/salon/fixtures.ts`, gap 2", `anchorY` 57", seeds 0–4 unless stated.

1. **Contract.** Every success passes `validatePlacements` and every placement is a multiple of the quantum. The M0.6 property test, extended to Salon over 500 random walls: valid layout or failure, same input same output, and a non-null `gapThatFits` fits when rerun.
2. **Plan.** `choosePlan` returns centerpiece for walls 2 and 7 and region for the other six (the spike test records this). On wall 6 the region is the clear rectangle right of the window; on wall 8 it is the one above the sofa (seen in the pictures, not asserted in the spike test).
3. **Cluster position, region walls (1, 3, 5, 6, 8).** The bounding box lies inside the planned region, its center x is within 1" of the plan's axis and its center height within 1" of the target height. (Spike: `center` and `height` are 1.00 on all five.) Wall 8: the axis is the sofa's center x.
4. **Largest frame, clear walls (1, 3, 6).** Its center is within 15% of the cluster's own half-width and half-height from the cluster's center. (Spike: `anchor` ≥ 0.93, a limit of 0.85.) Not asserted on walls 2 and 7 (centerpiece), 4 (switch on the anchor), 5 (edge start) or 8 (low start).
5. **Centerpiece walls.** Wall 2: at least one frame wholly left of the TV, one wholly right, two wholly above, and none wholly below its bottom edge. Wall 7: frames on both sides of the door. Both: the frames' area-weighted centroid is within 7.5% of the cluster's width of the obstacle's center line. (Spike: `balance` ≥ 0.72 on wall 7 and ≥ 0.93 on wall 2, a limit of 0.70. The frame counts are read off the pictures, not asserted in the spike test.)
6. **No stragglers.** On walls 1, 2, 3, 6, 7 and 8 every frame has at least one full side covered by neighbours at the gap (`straggler` = 1). On walls 4 and 5, at least 85% of a side. (Spike: 0.86 and 0.91.)
7. **Gaps.** Every neighbour gap ≥ `gap`, and at least 85% of frames have their nearest neighbour at exactly `gap`. (Spike: 90% on wall 2, 100% elsewhere.) This replaces "70% after relaxation"; there is no relaxation pass.
8. **Compact.** `fill` ≥ 0.75 on every wall. (Spike: lowest 0.77, wall 4.)
9. **Shuffle.** Seeds 0–9 give at least 5 layouts that differ after canonicalization. (Spike: 15 or 16 of 16.) The same seed twice is identical. Seed 0 has the highest score in the pool.
10. **Fit failure.** Wall 1's frames in a 36" × 44" zone return a failure with a non-empty `unplaced` and a non-null `zoneGrowth`.
11. **Time.** 30 frames in under 100 ms in Node and in the worker.

## Tuning log

1. **Rewrite with a target box and a ranked pool.** Blobs: mean `edge` 0.39. TV frames sprawled in one row. On the window wall the first frame went against the window, because obstacle corners were the only candidates.
2. **First frame at the target's center; centerpiece distance measured from the obstacle's edge.** Window wall centered in its region. TV flanked on both sides, nothing above.
3. **Weight sweep** (flush 0.5–4, outside 2–4, contact, alignment, balance). `edge` stayed 0.39–0.47. Weights are not the lever.
4. **Bounding-box flush bonus (96) and the justify pass.** `edge` 0.39 → 0.58, but justify stranded frames (`straggler` 0.93) until it required a side and a half still covered.
5. **Small frames pulled less to the center; edge start for narrow walls; "low start" variants.** Narrow wall went from a centered frame with 7" strips to two columns. An edge-start rule for the vertical axis lowered wall 1's best score and was dropped.
6. **TV target.** A band above as tall as the tallest left-over frame gave a row above. A band the full width of the cluster pushed the row to one side; a band below put every frame above or below and none beside. Final: side box plus a band above, over the TV only; the TV counts as mass on the axis; column width never under the widest frame.
7. **Look-alike filter.** Shared-area overlap collapsed the narrow wall to 2 layouts. "Same-size frame in the same place" keeps 15.
8. **Small obstacles as virtual frames.** With contact credit a frame hung under the switch on its own. Kept for alignment only.
9. **Pocket fill skips frames already covered on two sides.** 30 frames: 124 ms → 73 ms, same layouts.
10. **Pairing small frames.** The largest single gain on stragglers (walls 1, 4, 8). Two-by-two blocks for six or more took wall 6 from 2 to 3.
11. **Row pull toward the axis.** Closed holes in the row above the TV.
12. **Score refit** against 64 judgements, then `height` 1 → 3.

## Reproduce

```
pnpm vitest run --project layout test/salon.spike.test.ts   # measurements
cd apps/web && node e2e/s1b-screens.mjs                       # screenshots (own Vite server on :4392)
```

Debug page (`#/debug`): pick an "S1b-…" fixture, set Seeds to 16, click Salon.
