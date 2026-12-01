# S1: Salon packing quality

Spike branch `worktree-agent-a94e092166091bd48`. Throwaway code in `packages/layout/src/salon/`; not for merge.

## Recommendation

**Use B (corner-candidate greedy), K = 16, but the exit criterion is not met: B passes on three of the six walls, A on one.** Salon needs the fixes listed under "Known weaknesses" before M1.10 can call it done.

- B's top results look better than A's on walls 1, 3, 5 and 6: rows and columns line up and the outer edge is close to a rectangle. A (MaxRects as written in the plan) grows a pinwheel with a stepped outline, because free-rect corners never line a frame up with a neighbour's edge.
- The free list buys nothing in quality. Give A the neighbour-aligned candidates and it returns the same layout as B in 83 of 96 runs. Its only advantage is speed (7 ms against 53 ms for 30 items), and B is inside the 100 ms budget.
- A is better on wall 4 (switch mid-zone). B's bbox-flush bonus sends the last small frames to the cluster's corners, where they dangle.
- Neither is acceptable on wall 2 (TV at center). Frames stack in unequal columns either side of the TV with two or three small frames stranded under a corner of it.

Defaults used for every number and picture below:

| | |
| --- | --- |
| Variants | K = 16 per pool. `depth` = 4: seeds sharing `floor(seed / 4)` share a pool and `seed % 4` picks the rank among its distinct layouts |
| Order | area descending, each area scaled by 1 ± 0.35, largest always first |
| Picker cost | stretched distance of the frame's far extent from the anchor (x divided by zone aspect × 0.75–1.25, norm exponent 2, 3 or 6) + 1.0 × centroid offset − 0.25 per 1/16" of contact − 24 per edge aligned with a touching neighbour − 96 per edge flush with the cluster bbox |
| Relaxation | 0 passes (see log); recentering kept |
| Score weights | fill 3, attached 3, anchor 1.5, edge 1.5, aspect 1, centroid 1, alignment 1, contact 1 |

`edge` (share of the bbox outline covered by frame edges), `contact` and `attached` (share of frames touching neighbours on two or more sides) were added to the five components in the plan. The weights are first guesses that I adjusted by eye; only the picker terms were swept.

## Measurements

Seeds 1–16, gap 2", anchorY 57". From `packages/layout/test/salon.spike.test.ts`; full component table in `docs/spikes/S1/measurements.md`. "Distinct" ignores swaps of same-size frames. Score columns are for the best seed.

| Wall | Algo | OK/16 | Distinct | Median ms | Total | fill | aspect | centroid | alignment | anchor | Top 5 seeds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Clear, 12 | A | 16 | 14 | 2.3 | 0.77 | 0.64 | 0.69 | 0.95 | 0.50 | 0.90 | 16, 4, 8, 9, 12 |
| 1 Clear, 12 | B | 16 | 12 | 6.3 | 0.79 | 0.70 | 0.62 | 0.98 | 0.54 | 0.96 | 16, 1, 4, 8, 9 |
| 2 TV, 10 | A | 16 | 15 | 1.8 | 0.59 | 0.70 | 0.73 | 0.88 | 0.47 | 0.00 | 8, 12, 16, 4, 9 |
| 2 TV, 10 | B | 16 | 16 | 5.1 | 0.61 | 0.56 | 0.90 | 0.77 | 0.57 | 0.00 | 12, 16, 13, 8, 9 |
| 3 Door, 12 | A | 16 | 16 | 2.4 | 0.80 | 0.70 | 0.75 | 0.89 | 0.38 | 0.98 | 4, 16, 8, 1, 9 |
| 3 Door, 12 | B | 16 | 12 | 9.2 | 0.84 | 0.70 | 0.75 | 0.91 | 0.73 | 0.98 | 4, 5, 16, 6, 12 |
| 4 Switch, 9 | A | 16 | 12 | 1.5 | 0.71 | 0.67 | 0.78 | 0.94 | 0.36 | 0.78 | 8, 4, 9, 5, 6 |
| 4 Switch, 9 | B | 16 | 14 | 4.0 | 0.70 | 0.63 | 0.71 | 0.89 | 0.56 | 0.80 | 8, 4, 12, 13, 5 |
| 5 Narrow, 8 | A | 16 | 11 | 0.5 | 0.75 | 0.67 | 0.77 | 0.65 | 0.50 | 0.70 | 8, 12, 1, 9, 10 |
| 5 Narrow, 8 | B | 16 | 13 | 1.8 | 0.82 | 0.74 | 1.00 | 0.92 | 0.50 | 0.77 | 16, 12, 13, 8, 14 |
| 6 Window, 25 | A | 16 | 16 | 5.3 | 0.76 | 0.67 | 0.67 | 0.61 | 0.64 | 0.92 | 8, 9, 10, 12, 11 |
| 6 Window, 25 | B | 16 | 16 | 36.8 | 0.81 | 0.73 | 0.84 | 0.49 | 0.67 | 0.97 | 12, 8, 13, 9, 16 |

Every success passed `validatePlacements` and sat on the 1/8" grid. The fast-check property (valid layout or failure, never invalid; deterministic) holds for both over 500 random walls; about 285 of the 500 produce a layout.

**30 items** (wall 6 plus five frames, K = 16): A 6.9 ms median, 8.4 ms max. B 53.1 ms median, 56.0 ms max. Target is under 100 ms. Node on the dev machine, after a warm-up call; not measured in a browser worker.

## Would I hang it?

Top five seeds by score, judged from `docs/spikes/S1/<wall>-top5.png` (A on the first row, B on the second, same scale). The bar is three of five.

| Wall | A | B | Picture | What is wrong |
| --- | --- | --- | --- | --- |
| 1 Clear | 2 (4, 8) | **5** (16, 1, 4, 8, 9) | `1-clear-top5.png` | A: stepped outline, one frame alone above or beside the block. B: 1, 4 and 9 are one arrangement and 8 is the same one turned 180°, so this is two layouts, not five. Its weak spots are one empty corner and one corner holding only the smallest frame. |
| 2 TV | 0 | 2 (13, 8) | `2-tv-top5.png` | One column left of the TV against two on the right; small frames stranded under a TV corner; nothing above the TV. B's two passes are the same layout and are marginal. |
| 3 Door | 2 (1, 9) | **3** (16, 6, 12) | `3-door-top5.png` | A: ragged left edge, loose corners. B seeds 4 and 5: the smallest frame sits alone in a notch. |
| 4 Switch | **3** (4, 5, 6) | 1 (8) | `4-switch-top5.png` | B: the 7×5 hangs below the bottom row beside the switch, or a 5×7 sticks out of one side. A puts the switch in a gap in the bottom row, which reads as planned. |
| 5 Narrow | 0 | **4** (16, 12, 8, 14) | `5-narrow-top5.png` | A: diagonal staircase, or loose with holes. B: two clean columns; 12, 8 and 14 are one arrangement. |
| 6 Window, 25 | 1 (10) | 2 (12, 13) | `6-25items-top5.png`, `6-25items-B-best.png` | B seeds 8, 9, 16: holes right of the middle row and a ragged right edge of small frames. All of them: the cluster is jammed against the window's clearance with the empty wall on the other side. |

Contact sheets are `docs/spikes/S1/<wall>-<A|B>.png` and the best seed at full size is `<wall>-<A|B>-best.png`.

## Tuning log

1. **Baseline, plan of record.** A failed wall 5 on 16 of 16 seeds: the centered anchor piece leaves 7" either side, and every later frame is centered too. Wall 2 put one frame under the TV with no neighbour. Outlines were blobs.
2. **Centroid term in the picker** (cost for moving the area-weighted centroid off the anchor) and an **`attached` score component**. Wall 2 stopped piling onto one side; stragglers dropped out of the top five.
3. **Neighbour-aligned candidates for A.** A then matched B on every wall, so A stayed as written for the comparison.
4. **Edge start.** In a zone too narrow for a frame on both sides of the anchor piece, half the variants build from a zone edge. A went from 0 to 16 successes on wall 5. B had only 2 distinct layouts there before it.
5. **Flush-with-bbox bonus**, swept 24 / 48 / 96 per edge. Mean `edge` on wall 1 rose from 0.36 to 0.58. A grow penalty made wall 2 worse and was dropped. A length-based flush bonus looked worse on wall 1 and was reverted.
6. **Relaxation off.** Sliding toward the anchor undoes flush edges: with it, B's mean `edge` fell from 0.66 to 0.54 on wall 1 and from 0.43 to 0.23 on wall 2. B's frames already sit at the gap. For A it changed nothing measurable.
7. **K and Shuffle.** Best-of-16 for every seed converges: 3 distinct layouts in 16 seeds on wall 1, 4 on wall 3. K = 32 or 64 adds under 0.01 to the mean score. The ranked pool (`depth` 4) gives 12 distinct on both in the final run, for a 0.014 drop in mean score when it was introduced.
8. **B candidate pruning.** Aligning only with the abutted item, the bbox and the anchor line gave the same layouts as aligning with every item, at 35 ms instead of 52 ms on wall 6.
9. **Fixture as neighbour**, only for a fixture covering the anchor. Columns now line up with the TV's top edge. Applied to every fixture it pulled frames around the light switch, so it is limited to the anchor case.

## Known weaknesses, and what production must handle

- **Small frames placed last.** They take whatever is nearest or flush and end up dangling (walls 3, 4, 6). Try: score candidates by sides in contact, or scale the flush bonus by frame size, or place the two smallest into holes after the rest.
- **A fixture on the anchor (TV).** Needs its own rule: equal columns either side, tops and bottoms on the TV's edge lines. Greedy distance will not find it. The plan's M1.10 test "largest item within 15% of the zone's half-size from center" cannot pass on this wall and needs an exception.
- **Anchor is the zone center even when a keep-out sits next to it** (wall 6). The cluster should center on the largest clear region. One MaxRects pass over the empty zone gives that rectangle; it is the one place the free list earns its keep.
- **Gaps are not all equal.** Flush alignment leaves some neighbours further apart than the gap. I did not measure the M1.10 "70% of nearest-neighbour gaps equal the gap" test.
- **Shuffle** should walk down one ranked pool, cached in the worker, not rerun best-of-K. Top-five lists still repeat an arrangement across pools.
- **Failure results** carry no `gapThatFits` or `zoneGrowth`, and `overflowW` is an area estimate. A failed variant is dropped, not repaired.
- **A only:** a fixture thinner than the gap minus twice its clearance has no inflated rectangle; the spike falls back to a direct clearance test and may miss positions.
- **Not covered:** pair keys, locked items as obstacles inside the cluster, groups, odd gaps (handled by the code, not looked at), zones wider than tall by more than 2:1, timing in a browser worker.
- **The score** keeps the worst layouts out of the top five but does not order the top five the way I would. On wall 3 the two B layouts I would not hang are ranked 1st and 2nd; the three I would are 3rd to 5th.

## Reproduce

```
pnpm vitest run --project layout test/salon.spike.test.ts   # measurements
cd apps/web && node e2e/s1-screens.mjs                       # screenshots (own Vite server on :4391)
```

Debug page: pick an "S1-…" fixture, set Seeds to 16, choose the algorithm, click Salon.
