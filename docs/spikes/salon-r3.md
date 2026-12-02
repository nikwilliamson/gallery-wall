# Salon, round 3: rows and columns

M1.10 (`docs/spikes/M1.10-salon.md`) counted fewer than three hangable layouts in the top five on five of the eight walls. This round adds a second way of making layouts, sorting the frames into columns or rows, and ranks its layouts ahead of the greedy packer's.

**Result: the bar of three in five is met on seven of the eight walls, not all eight.** The switch wall has two. Seed 0 is hangable on all eight, though on the TV wall only marginally. One constraint from the brief is missed: facing pairs at exactly the gap fell from 92% to 85%. Both are explained below; I would not merge without a decision on the second.

Pictures: `docs/spikes/salon-r3/<wall>-top5.png` (twelve walls) and `<wall>-before-after.png` (the original eight, M1.10 on the left).

## Would I hang it?

Same rules as M1.10: a layout fails for a frame alone on the rim, a small frame floating with nothing level beside it, an unexplained hole, or a lopsided cluster. "(m)" is marginal. I judged from the rendered sheets, not the score.

| Wall | M1.10 strict | Round 3 | Seeds 0–4 | What is wrong with the rejects |
| --- | --- | --- | --- | --- |
| 1 Clear, 12 | 3 | **3** | ✓ ✓ ✓(m) ✗ ✗ | 3: four columns, so the largest frame is off center, and the smallest frame hangs under a column. 4 (greedy): the smallest frame floats between two others. |
| 2 TV, 10 | 2 | **3** | ✓(m) ✓(m) ✗ ✗ ✓(m) | 2: three small frames stacked left with a fourth outside them. 3: the two smallest stacked outside the left column. |
| 3 Door at left, 12 | 3 | **3** | ✓ ✓ ✓(m) ✗ ✗ | Same arrangements as wall 1. |
| 4 Switch mid-wall, 9 | 2 | **2** | ✓ ✓ ✗ ✗ ✗ | 2, 4 (greedy): wrapped round the switch, a small frame dangling beside it. 3: three columns slid above the switch, 10" over eye level. |
| 5 Narrow, 8 | 2 | **4** | ✓ ✓(m) ✓ ✓(m) ✗ | 4 (greedy): the smallest frame floats between two rows. |
| 6 Window, 25 | 1 | **4** | ✓ ✓(m) ✓(m) ✓ ✓ | Counted as four: 1 and 2 are column layouts that read as busy, and I would not defend both. |
| 7 Door mid-wall, 14 | 2 | **4** | ✓ ✓ ✗ ✓ ✓(m) | 2: the two smallest frames sit singly at the foot of the inner columns. |
| 8 Sofa, 9 | 3 | **4** | ✓ ✓ ✓ ✗ ✓(m) | 3: the two smallest frames each end a column alone. |

What changed for a person looking at the wall: clusters now read as rows or as columns. Rows end level with each other, the door wall is mirrored (one 16×20 each side), and the 25-frame wall is three or four clear rows instead of a blob with cluttered corners.

What did not:

- **The switch wall.** The two good layouts are low, wide clusters that sit wholly above the switch, 6" above eye level. There are only two of that kind distinct enough to survive the pool's look-alike filter. Everything else either wraps the switch (greedy, as before) or is too tall to clear it without rising too far.
- **The TV wall is not clearly better than M1.10.** The before/after sheet shows it: M1.10's seeds 1 and 2 are as good as anything here. Three pass, all marginal. The 16×20 has no twin, so one side is always one big frame and the other a stack.
- Small frames still end columns alone in the lower-ranked layouts.

## The four new walls

Added to `fixtures.ts` after the algorithm and weights were frozen, and nothing was changed after looking at them.

| Wall | Hangable | Seeds 0–4 | Notes |
| --- | --- | --- | --- |
| 9 Six large frames | 5 | ✓ ✓ ✓(m) ✓(m) ✓(m) | Two rows of three, or three columns of two. |
| 10 Eighteen small frames | 5 | ✓ ✓ ✓(m) ✓ ✓(m) | Five columns, or three rows. |
| 11 Two windows, 9 frames | 4 | ✓(m) ✓(m) ✓ ✓(m) ✗ | Between the windows. 4 is two tall columns. |
| 12 Locked 30×40 off-center, 12 | 3 | ✓ ✓ ✓(m) ✗ ✗ | The cluster goes in the clear wall beside the locked frame and takes no notice of it: no shared top or bottom line. |

Seed 0 is hangable on all four.

## What changed, in plain English

1. **Banded layouts** (`bands.ts`, `arrange.ts`, `banded.ts`). The frames are sorted into k columns, and again into k rows, for each k from 2 to about √n + 3. A band is as wide as its widest frame; narrow frames of like height share a shelf across it. Bands stack at exactly the gap, the band holding the largest frame goes in the middle, and the cluster is centered on the plan's axis at the anchor height.
2. **Which frame goes in which band** is a search: deal the frames largest-first onto the emptiest band, then move or swap frames between bands while that lowers a cost. The cost is the empty area beside frames narrower than their band (times three) plus what each band falls short of the longest. Up to 16 frames it also moves frames two at a time. A move is taken only if it helps; there is no randomness and no temperature.
3. **Around a centerpiece** the bands are one to three columns each side, standing against the keep-out, plus a row above a short obstacle. The cost adds unequal column widths, unequal frame area, and two large same-size frames on one side.
4. **A small obstacle under the cluster**: the cluster slides up or down, whichever is shorter, until it is clear. Never sideways.
5. **Five new score terms** (`shape.ts`): `outline` (how deep the notches in the rim are), `structure` (straight cuts take the cluster apart into rows of equal length), `tidy` (stacked neighbours line up, or side-by-side ones do), `mirror` (left and right of a centerpiece alike), `clear` (no small obstacle inside the cluster). `aspect` no longer excuses a tall cluster because it fills the wall's height when it could have been wider.
6. **The pool ranks a greedy layout at 94% of its score** (`GREEDY_HANDICAP`). See "Score and judgement".

Unchanged: the plan, the greedy packer and its clean-up passes, the failure report, the look-alike filter, the pool size, the public API and `types.ts`. Banded layouts are only made for 2 to 120 frames; outside that the greedy packer works alone.

## Uniform gap

| Seeds 0–4 | M1.10 | Round 3, eight walls | Four new walls |
| --- | --- | --- | --- |
| Frames whose nearest neighbour is at exactly the gap | 99.8% | **99.6%** | 100% |
| Facing neighbour pairs at exactly the gap | 92.4% | **85.1%** | 79.7% |

The first holds (floor 95%). The only frames without a neighbour at exactly the gap are beside the TV, held at its clearance, as before.

**The second is under the 92% the brief asked to keep.** This is the trade the round makes. A row of mixed heights centered on one line has exact gaps along the row and uneven gaps to the rows above and below; M1.10 already said that equal gaps and straight edges cannot both hold with mixed sizes, and the greedy packer chose the gaps. Per wall the top-five mean runs from 0.75 (sofa) to 0.96 (TV). `GREEDY_HANDICAP = 1` together with a higher `gaps` weight moves back toward M1.10's figure and M1.10's look. **This is a product call.**

## Score and judgement

I took my verdicts on the 40 layouts in the table above and compared every pair on the same wall where one passed and one failed: 36 pairs. (This is a small sample, and only of layouts that reached the top five; I did not judge the rest of each pool.)

- Ordered by the score alone (a greedy layout's score taken without the handicap): the passing layout has the higher score in 25 of 36 pairs, **69%**. The misses are greedy layouts I rejected that outscore banded ones I passed: four of six pairs on the switch wall, two of four on the narrow wall.
- Ordered as shipped, with the handicap: 31 of 36, **86%**. The five misses are on the TV wall (2), the door mid-wall (2) and the sofa wall (1).

So the ranking leans on where a layout came from, not only on what it looks like. That is honest about what the score can see and it is the weakest part of this round. Among banded layouts alone the score orders well: the best-ranked banded layout is hangable on every one of the twelve walls.

## What I tried, in order

1. **Columns and rows with a waste-area cost.** Worked at once on the clear wall. Kept.
2. **Charging a short band by its own width.** A one-frame band of a 5×7 was nearly free and stood alone on top. Changed to the mean band width. Kept.
3. **Weighting in-band slack ×3 over end slack.** Stops mixed-width columns. Kept.
4. **Bands flat toward the anchor band, as well as centered.** Both are made; they differ where sizes are mixed. Kept.
5. **A column pinned above the switch**, the largest frame in it, others either side. Left a notch under the cluster with small frames beside the switch. Dropped.
6. **The switch in a gap in the bottom row**, other rows stacked above. The halves either side of the switch came out short and held the smallest frames. Dropped: it needs its own cost and I ran out of room to tune it.
7. **Sliding the whole cluster clear** of a small obstacle. Simple, and the low wide clusters land well. Sideways slides put the cluster beside the switch, off the wall's axis; removed. Kept, up and down only.
8. **Twin rule around a centerpiece.** Two same-size frames on one side cost their area. Mirrored the door wall, and broke the TV wall by forbidding two 11×14 in one column. Restricted to frames at least 60% of the largest. Kept.
9. **Moving two frames at once.** An exhaustive check on the TV wall showed the single-move search stuck 23% above the best partition; with pair moves it finds the best. Kept, up to 16 frames.
10. **`structure` as "straight cuts take it apart".** Greedy layouts scored 1.0 as often as banded ones. Made the cuts alternate strictly and multiplied by how level the strips end. Still does not separate the two kinds. Kept, low expectations.
11. **`tidy` as near misses** (edges almost lined up). No effect on the ranking. Replaced by "neighbours line up one way". Kept.
12. **Softer "held"**: a neighbour up to one gap further off still holds a frame, and the worst-held frame is fine at 60% of a side. Without this a 5×7 beside a 7×5 counted as a straggler. Kept.
13. **Handicap on greedy layouts.** After all of the above, mediocre greedy layouts still took two of the top five on most walls. Kept, as a named constant.
14. **Rim repair on the greedy output** (direction 1 of the brief). Not tried: once banded layouts led, the greedy layouts were no longer what a user sees first.

## Timings

Node, 20 runs after a warm-up, on a machine running other test suites at the same time (load average about 10 on 14 cores). M1.10's figures were taken on a quiet machine, so these are not like for like; I could not get a quiet run.

| Case | M1.10 (quiet) | Round 3 (loaded) |
| --- | --- | --- |
| 30 frames, median (budget 100 ms) | 38 ms | 79 ms, max 97 ms |
| 60 frames that fit | 63 ms | 170 ms |
| 60 frames that do not fit | 119 ms | 360 ms |
| 500 frames, returns a failure | 0.6 s | 0.7 s |

The banded search alone, 30 frames, same loaded machine: 27 ms for 36,000 trial moves. It is bounded by `BAND_EVALUATIONS` (60,000 trial moves per call, shared equally between the partitions), never by the clock. The greedy caps are unchanged. **The 30-frame median needs re-measuring on a quiet machine before the 100 ms budget is called met.**

## Tests

- New: `salon.bands.test.ts`, `salon.arrange.test.ts`, `salon.banded.test.ts`, `salon.shape.test.ts`.
- `salon.walls.test.ts`: contract and quality for the four new walls; a block asserting the best-ranked layout is banded and 95% of nearest gaps are exact.
- Assertions changed, each with its reason in a comment beside it:
  - "seed 0 is the best-scored" is now "the pool is sorted by rank" (the handicap).
  - Fill floors: narrow 0.83 → 0.80, sofa 0.89 → 0.86 (re-measured 0.826 and 0.889).
  - On-the-anchor-height: a cluster too tall to center may sit on the region's edge.
  - Largest frame near the middle: asserted for seeds 0–2, not 0–4; on the 25-frame wall, where three frames tie for largest, any of them counts and the tolerance is 25%.
  - Score unit tests for the changed `straggler`, `height` and `aspect` rules.
- One bug fixed on the way: `anchor` depended on the order of the frames when several tied for largest.
- Coverage of `packages/layout/src/salon`: 100% lines and branches.

## Tuning values added

All in `tuning.ts`, one comment each.

| | |
| --- | --- |
| Bands | shelf-mates within 1 gap of height; slack cost ×3; 6 passes; pair moves up to 16 frames |
| Shapes | band counts 2 to √n + 3; all of them up to 16 frames, then only those giving 0.6–3 width : height |
| Orders | 96 ÷ count, between 3 and 8 |
| Centerpiece | side columns [1,1] [2,2] [1,2] [2,1] [3,3]; width skew 1, mass 0.5, short column ×2, twin 1 from 60% of the largest, row span 3 |
| Bounds | 60,000 trial moves; banded up to 120 frames |
| Score weights | tidy 5, outline 5, structure 5, height 6 *(was 3)*, fill 4 *(was 6)*, anchor 4 *(was 2)*, aspect 4 *(was 1)*, clear 3, mirror 3, straggler 3, attached 2 *(was 3)*, alignment 2 *(was 0.5)*, gaps 2 *(was 0.5)*, center 1.5, edge 0.5 *(was 3)*, balance 0.5 |
| Score rules | outline depth cap 20% of the cluster; structure 3 rounds of cuts, short by 25% scores 0; held within 1 extra gap; straggler full at 0.6 of a side; height zero at 1/6 of the zone; aspect 0.8–2.2 *(was 0.9–2.2)* |
| Pool | greedy handicap 0.94 |

## Still weak

- The switch wall, at two of five.
- The TV wall: three marginal passes and no visible gain over M1.10.
- Facing-pair exactness, 85% against the 92% asked for.
- The score needs the handicap to rank well. A score that told a tidy cluster from a ragged one on geometry alone would be worth more than any of the terms added here.
- The weights were set by one person looking at eight walls. The four new walls passed without retuning, which is some evidence against overfitting, but they share frame sizes with the eight.
- A locked frame is only a keep-out. The cluster does not line up with it.
- Timings were not measured on a quiet machine.

## Reproduce

```
pnpm vitest run --project layout                         # tests; add --silent=false to see the timings
cd apps/web && E2E_PORT=4192 E2E_OUT_DIR=dist-e2e-salon pnpm exec playwright test -c playwright.perf.config.ts salon-screens
```
