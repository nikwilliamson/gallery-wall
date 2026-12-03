# Salon arrangement quality: what was measured, what was met, and how the engine works now

Plan: `docs/superpowers/plans/2026-12-02-salon-arrange-quality.md` (findings, spec, thirteen tasks). Base: `35bcfb1`, whose engine the harness first ran at `dc0e386`. Final: the tree after Task 12 (`73708fd`), re-measured in Task 13, which changed no engine behaviour, then the final review's fix wave (a clean-up that changed no layout, then `cleanFirst` holding off-centre layouts to the same low rule and the thin-pool extension removed: the numbers below are after it; where it moved one, the Task 13 value is given beside it).

The harness is `packages/layout/test/exampleRoom.test.ts` (with `exampleRoom.ts` and `metrics.ts`). It runs each of the example room's two areas ("Between the doors", "Right of the door" beside the locked TV) at 12, 18 and 24 frames, over the fixed mix and three random mixes (the 24-frame random mix 3 cannot be arranged by the app: it needs 7,179 sq in against 6,776 of eye-level wall, and is left out). Every layout of every pool is measured; wall-level numbers combine the areas. The centre is measured on the frames alone (a ruling in Task 1; the with-TV figures are printed too, and are far worse beside the TV: within 3" 0.06 / 0.11 / 0.05 at 12 / 18 / 24).

## The plan's targets, one row each

"Before" is the engine at the plan's base, through the same harness. "Final" is measured now. Nothing is rounded in the plan's favour: 0.72 against 0.9 is a miss.

| # | Target | Before | Final | Met | Why, and the ruling that accepted it |
|---|---|---|---|---|---|
| 1 | No frame centred below 40" in at least 90% of wall layouts at 12 frames | 0.41 | 0.72 | **No** | The layouts left with a low frame are tall blocks beside the TV and some greedy layouts between the doors. Standing ruling: a target one task cannot reach is asserted at its measured floor; Task 8 and Task 9 were the owners and neither closed it. |
| 2a | Mean frames centred below 40" at most 1.5 at 18 frames (asked: 1) | 4.08 | 1.80 (Task 13: 1.84) | **No** | 18-frame beside-the-TV layouts are capped columns under two rows that levels and weights cannot lift (Task 7 ruling, carried to Task 8; Task 9 left it); Task 11's extension added low layouts to the tails of three thin TV pools (1.80 to 1.84), and the final review removed it. |
| 2b | Mean at most 4 at 24 frames (asked: 2) | 7.19 | 4.88 | **No** | 24 frames exceed the room: the fixed mix needs 7,257 sq in against 6,776 of eye-level wall. Task 9 ruling: split by eye-level wall stays out, 24-frame numbers are asserted as measured, not targets. |
| 3 | Lowest bottom at least 20" in every layout of the fixed 18-frame mix | 13" | 13" | **No** | Unchanged from the base. Between the doors at 18 and right of the door the pools hold layouts with a frame at 13" (renders: `final/m-doors-18.png`, `final/m-tv-18.png`). Same Task 7 / Task 9 rulings as 2a. (12 frames 17" and 24 frames 11" were 17" and 9" before.) |
| 4a | Layouts with an accidental bottom run at most 10% at 12 frames | 0.144 | 0.056 | Yes | |
| 4b | The same at 18 frames | 0.042 | 0.104 (Task 13: 0.098) | **No** | Up from the base because the pools' contents changed (the base pools were all greedy and few had three frames on one line). Task 13's 0.098 was within the target by a hair, thanks to the thin-pool extension's layouts (none had an accidental run); the final review removed the extension (its ruling: those layouts were mostly ones nobody would hang), and three pools right of the door each lose one, so the share is 0.104 again, the Task 8 figure. No first three layouts changed. |
| 4c | The same at 24 frames | 0.362 | 0.056 (Task 13: 0.048) | **No** | As 4b: 24 mix 1 loses its extension layouts (two between the doors, one right of the door), none with an accidental run. |
| 5a | Banded share of the pool at least 25% at 12 frames, between the doors | 0.04 | 0.18 | **No** | The 7-frame mixes between the doors have at most one banded layout that clears the switch without hanging a frame at knee height. Task 8 ruling ("centred beats lined": a banded layout slid more than 3" off the axis may not lead) and Task 11, which owned the rest. |
| 5b | The same right of the door | 0.66 | 0.71 | Yes | |
| 6 | Structure at seed 0 at least 0.5 at 12 frames | 0.75 | 0.46 | **No** | It went down, not up (0.38 to 0.35 at 18, 0.43 to 0.28 at 24 as well). Task 8 review ruling: a centred layout leads a lined one, which on random mix 1 puts a less structured greedy layout at seed 0. |
| 7a | No frame cut off from its cluster in any layout at 12 frames | max 2, mean 0.11 | max 1, mean 0.016 | **No** | One layout in the 12-frame pools still has one stray frame. The pool rules (`heldTogether`, Task 11) drop such layouts only beside or around a staying object and only while three held-together looks remain; Task 10 (cohesion as a score term) did not land (Task 10 ruling: folded into Task 11 as a filter). |
| 7b | Mean cut off at most 1 at 18 frames | 0.53 | 0.39 | Yes | (max 3, was 3.) |
| 8a | Between the doors, centre within 1" in at least 80% of layouts at 12 frames | 0.25 | 0.59 | **No** | Between the doors a banded cluster on the line fits only left of the switch, and at 18 frames none fits (9 frames need about 62" of height in the 38.75" left of the switch). Task 3 ruling moved the target to Task 8; Task 8 and Task 9 did not reach it. Re-pack slack (Task 3 / Task 4 rulings) is what got it from 0.25 to 0.59. |
| 8b | The same at 18 frames | 0.28 | 0.59 | **No** | As 8a. |
| 8c | Within 3" in at least 70% at 24 frames | 0.81 | 0.67 | **No** | It was met at the base and is now missed. Task 6 ruling (an explicit exception to "never below the previous assertion"): the between-the-doors pool is over capacity at 24 frames, and whether the third look of a pool of three ends 2.97" or 3.41" low decides the share. Task 9 owned getting it back and ruled the split out. |
| 9a | Right of the door, within 3" in at least 60% at 12 frames | 0.48 | 0.68 | Yes | |
| 9b | The same at 18 frames | 0.58 | 0.69 (Task 13: 0.71) | Yes | (Within 1" fell from 0.24 to 0.16 at 18 by Task 13, and is 0.21 since the extension went; it was 0.06 to 0.17 at 24.) |
| 9c | Every layout further off than 3" warns | | | **Not as written** | Task 7 ruling: beside the TV one level puts the frames' centre on the line, so a pool with a layout within 3" never warns, whichever layout the seed picks; only a pool with none warns, every seed. The test asserts that rule. |
| 10a | At least 8 pairwise-distinct layouts per area pool at 12 frames | doors 7, TV 4 | doors 10, TV 3 | Doors yes, **TV no** | The smallest pool beside the TV is random mix 2 (three 8x10s and two 24x30s): no greedy variant fits beside the TV, first or extended, and the banded shapes give three. Task 1 ruling: the target may fall back to wall level. At wall level the smallest is 16 x 3 = 48 layouts, so the fallback holds; the per-area target does not. Task 11 ruling. |
| 10b | Both families present in each pool | doors 0 banded in two mixes | every pool has both except TV mix 2 (3 of 3 banded) | **No** | Same pool as 10a. |
| 10c | Count stable across a Shuffle walk; consecutive layouts differ | | | Yes | `exampleRoom.test.ts`, "walks one pool when the app re-orders the pieces between runs". |
| 10d | Over areas the count equals the product of the area pools | | | Yes | Task 12: `apps/web/src/doc/shuffleCombos.test.ts` and `layoutSession.test.ts`. Since the final review it falls back to the per-area behaviour (each area one on, "Shuffle steps each area to its next layout") when two usable areas come within the larger of their gaps, the engine's own test for when one area's pieces are obstacles in the other (`areasIndependent`, `areasCanCombine`); before that the fallback was claimed but did not exist. |

Count, by row (22 rows): 7 met (4a, 5b, 7b, 9a, 9b, 10c, 10d), 14 not met (1, 2a, 2b, 3, 4b, 4c, 5a, 6, 7a, 8a, 8b, 8c, 10a, 10b), 1 met only in its revised form (9c). Row 10a is met between the doors and missed beside the TV, so it counts as not met.

### Harness, before and after

| | 12 before | 12 final | 18 before | 18 final | 24 before | 24 final |
|---|---|---|---|---|---|---|
| mean frames centred below 40" | 1.40 | 0.66 | 4.08 | 1.80 | 7.19 | 4.88 |
| layouts with none below 40" | 0.41 | 0.72 | 0.03 | 0.20 | 0 | 0.02 |
| accidental bottom runs | 0.144 | 0.056 | 0.042 | 0.104 | 0.362 | 0.056 |
| mean cut off (max) | 0.11 (2) | 0.02 (1) | 0.53 (3) | 0.39 (3) | 1.33 (8) | 0.63 (5) |
| lowest bottom, fixed mix | 17" | 17" | 13" | 13" | 9" | 11" |
| structure at seed 0 | 0.75 | 0.46 | 0.38 | 0.35 | 0.43 | 0.28 |
| banded share doors / TV | 0.04 / 0.66 | 0.18 / 0.71 | 0 / 0.18 | 0 / 0.25 | 0 / 0.49 | 0 / 0.33 |
| within 1" doors / TV | 0.25 / 0.28 | 0.59 / 0.65 | 0.28 / 0.24 | 0.59 / 0.21 | 0.53 / 0.06 | 0.61 / 0.17 |
| within 3" doors / TV | 0.63 / 0.48 | 0.76 / 0.68 | 0.67 / 0.58 | 0.85 / 0.69 | 0.81 / 0.32 | 0.67 / 0.50 |
| distinct, smallest pool doors / TV | 7 / 4 | 10 / 3 | 6 / 3 | 6 / 3 | 5 / 1 | 3 / 1 |

Where it got worse, for the record: structure at seed 0 at every count; the 24-frame doors within 3" and distinct counts; right-of-door within 1" at 18; accidental runs at 18 (by definition of the count, see 4b) and, since the extension went, at 24; cut off at 24 (0.60 to 0.63, the same cause).

### Developer-machine timing (Review focus 4)

`distributeAreas` on the example room, fixed mix, median of five after a warm-up, this machine: 12 frames 56 ms before, 122 ms now; 18 frames 128 ms before, 256 ms now; 24 frames 148 ms before, 185 ms now. These are whole-room calls (two areas). The CI timing tests (`salon.timing`, `areas.timing`, `symmetric.timing`, bounds about 50 times looser) are unaffected, so nothing fails, but the work per call has roughly doubled at 12 and 18 frames (re-packs, the banded family, and until the final review the thin-pool extension). No budget was moved. A person will not feel 250 ms; a repeated Shuffle on a large wall might.

Where the time goes (the final review's profile): the re-packs between the doors add about 50 ms at 18 frames and earn it (31 of the 38 pool layouts there come from a kept re-pack); the banded family beside the TV adds about 18 ms. Since the final review a Shuffle no longer rebuilds the pool (the memo in `layoutSalon`): the whole room's Shuffle takes about 0.1 ms at 12 and 18 frames, against 120 and 253 ms for a first arrange (median of seven, this machine).

### Horizontal centring (the final review)

The owner's rule is "centered at 58 inches, and the edge gaps should be the same". The harness measured only the vertical centre until the final review, which added a printed (not asserted) measure: how far each layout's box sits off the plan's axis. Between the doors at 12 frames it got worse over the plan: seed 0 per mix 3.6 / 0.0 / 0.0 / 0.1" at the base, 13.1 / 3.3 / 0.3 / 13.6" at `c91251e`; share of pool layouts within 3" 0.57 to 0.40; mean 2.2" to 4.5". In two of four mixes the first layout hugs the left door with about 28" of empty wall to its right, because `centredFirst` compares a banded layout only with the best greedy one, and that one is itself 13" off. At 18 frames seed 0 is within 3.8" in every mix (within 3" 0.76 of the pool); at 24 within 1". Right of the door the axis is the TV's centre line, so the number there is no centring measure.

The final review's fix (a layout more than 3" further off the axis than the most centred layout of the pool does not rank ahead of one within that reach) was tried and not committed. Applied inside `centredFirst`, before look-alikes are cut, it changes which look-alikes survive, and between the doors at 18 frames the share within 3" of the line falls from 0.85 to 0.81 (the acceptance limit was 0.02). Applied to the finished pool as a pure reorder, every pool number stays the same and seed 0 at 12 frames is within 3" in all four mixes, but in two pools the most centred layout is a bad one, and it leads: 12 frames random mix 1 opens with a banded block 14" above the line, under the ceiling, and 18 frames random mix 1 with three frames at knee height (one 13" off the floor) and three cut off. Raising the `center` weight alone (2, 2.5, 3, 4) moves no first layout: the banded lead beats the centred greedy one by about 0.12, and the centre term at weight 4 is worth about 0.04 for a layout 13" off. Measuring the reach from the most centred clean layout (on the line, nothing low) keeps every first layout clean, but leaves seed 0 at 3.6 / 3.3 / 0.3 / 0.0" (2 of 4 within 3"). The patches are in the scratchpad (`arrange/final/horizontal-wip*.patch`); renders `renders/final-fix/`.

## Depth-weighted low term (evaluated, not adopted)

The score's `low` counts frames centred under the low line (40") and does not say how far under. Placement already charges per sixteenth of depth (`COST_LOW`); only the pool's ranking counts. I tried, in a scratch copy, a count weighted by depth: each low frame counts 1 + depth / 18" (variant B) and 1 + depth / 9" (variant C), measured with the harness at 12, 18 and 24 frames. These numbers were measured before the thin-pool extension was removed (the "now" column is the tree with it; the final tree reads 0.66 / 1.80 / 4.88).

| | now | B (1 + depth/18") | C (1 + depth/9") |
|---|---|---|---|
| mean below 40", 12 / 18 / 24 | 0.658 / 1.842 / 4.881 | 0.627 / 1.830 / 4.837 | 0.627 / 1.830 / 5.003 |
| none below 40", 12 / 18 | 0.715 / 0.195 | 0.726 / 0.206 | 0.726 / 0.206 |
| accidental, 24 | 0.048 | 0.048 | 0.081 |
| mean cut off, 24 | 0.595 | 0.606 | 0.706 |

Every other number was identical. The 15"-25" tail under the 24x36 right of the door at 24 frames does not go away with either: that pool holds one layout (the area is over capacity, nothing to re-rank), and its first layout is the same box for box (`renders/final-lowB/tv-24-p0.png`). Between the doors the first layout is also unchanged. B moves the means by at most 0.04 and nothing a person would see; C makes 24 frames worse and breaks the 0.05 accidental ceiling. Not adopted: the change gains nothing visible, and this task changes no engine behaviour.

## Exception lists in the tests

`LOOSE_SEEDS` and `SLID_SEEDS` (salon.walls) are empty. What remains, each still strict (an entry must keep failing, so the list can only shrink):

- **`UNARRANGEABLE` 24 frames: mix 3** (exampleRoom). Three 24x30s, six 16x20s, six 11x14s and smaller need 7,179 sq in, 106% of the eye-level wall. Render: `renders/task-9/fail-24-m3.png`.
- **`GREEDY_FIRST`: narrow wall.** The first four layouts in canonical order are greedy (the best a centred 16x20 flanked by columns, fill 0.93); the one banded layout of the top five is fifth. Render: `renders/final/m-narrow.png` (seeds 0-4, then the fixture-order pool).
- **`GREEDY_LEADS` and `FILL_SHORT` 0.75: switch mid-wall.** Seed 0 is the greedy cluster round the switch (fill 0.773 against the 0.80 floor); the banded layout that slides sideways beside the switch sits 18" off the axis and, by the Task 8 review's ruling, may not outrank it. It is second and third. Render: `renders/final/m-switch.png`.
- **`ANCHOR_OFF_SEEDS`: door at left [1], clear wall [1].** A centred four-column banded layout whose 16x20 sits 0.35 of the cluster's half-height off the middle, under a 14x11 in a two-shelf column. No column order moves it. Render: `renders/final/m-doorclear.png` (door at left seed 1 top right, clear wall seed 1 bottom left).

## The engine as it is

`distributeAreas` / `distribute` (`packages/layout/src`) feed `salon/`. Lengths are sixteenths of an inch, y is up from the floor. Everything is deterministic: only `+ - * /` and `sqrt` in costs, every sort ends on an id or key tie-break, and the pieces are sorted into a canonical order first so a pool is a function of the set of pieces, not their order.

1. **Areas** (`areas/`). Over layout areas, pieces are split between areas, and an area that cannot arrange has its pieces moved by the repair step. Eye-level sharing was tried and left out (Task 9). Each area is arranged as its own zone; neighbour areas' pieces are obstacles.
2. **Plan** (`plan.ts`, `fit.ts`). `choosePlan` picks `region` (frames in a stretch of free wall), `beside` (a staying piece such as the TV with frames above and to the side) or `centerpiece` (a door-height piece the frames wrap). Salon values a region by whether the frames fit it, not by its size.
3. **Centre and focal piece** (`centre.ts`, `focal.ts`). "58 on centre" is the area-weighted centre of the frames, not the middle of their box, and not counting the TV (a ruling in Task 1; `FOCAL_PIECE_WEIGHT` is gone). A region cluster grows from its largest frame, which starts on the line at the anchor x; beside or around a staying piece that piece is the focal piece. Cost rises with distance from the focal piece, `GRAVITY_BELOW` (1.5) times more steeply below it. A re-pack (up to `REPACKS` 2) shifts an off-centre cluster, kept only if it scores better and loses no more than `REPACK_FILL_SLACK` (0.05) of fill. Off by more than `CENTRE_WARN` (3") adds the `off-centerline` warning in region plans; beside the TV a layout warns only when no layout in its pool is within 3".
4. **Low frames.** A frame centred under the low line (the centreline less 18", 40" for 58") costs `COST_LOW` per sixteenth in placement and marks the score's `low` term down. There is no hard floor.
5. **Two families** (`variants.ts`, `pack.ts`; `banded.ts`, `bands.ts`, `arrange.ts`). Greedy layouts are packed from many variants (the first batch is `variantCount` of them, in a fixed sequence). Banded layouts sort frames into rows or columns, seat them against the focal piece or on the line (beside a piece at several levels, one with the frames' centre on the line), slide sideways past small fixtures and may overflow the region by `BAND_OVERFLOW` (4") inside the zone. Every placement goes through `probe` / `isValid`, so a success always satisfies `validatePlacements`.
6. **Score** (`score.ts`, `shape.ts`). Nineteen terms from 0 to 1, weighted mean (weights in `tuning.ts`): fill, clear, tidy, outline, structure, mirror, edge, attached, straggler, height, anchor, center, aspect, balance, lines, gaps, low, relation, together. `lines` credits lines that run through the cluster and counts an accidental bottom run (three or more frames of mixed heights on one bottom line, short of a through-line) against all its frames.
7. **The pool** (`pool.ts`). In order:
   1. Make the banded layouts, then pack each greedy variant; drop variants that leave a frame out.
   2. Drop exact repeats (same canonical key).
   3. Score and sort by rank (score, times `GREEDY_HANDICAP` 0.94 for greedy), ties by key.
   4. `centredFirst` (region plans): a banded layout more than `CENTRE_WARN` further off the axis than the best greedy layout may not outrank it.
   5. (Task 11's thin-pool extension, which packed more variants for a pool of fewer than 8 looks, was removed after the final review: it added one or two layouts to four pools, mostly ones nobody would hang, and cost time.)
   6. `clearOfPiece` (beside or around a staying piece): drop layouts with a frame under the piece when another exists.
   7. `heldTogether` (beside or around a staying piece): drop layouts with a frame or small group standing apart (more than `HELD_SLACK` gaps from the rest) when at least `POOL_KEEP` (3) distinct held-together layouts remain; with fewer, keep the others behind them.
   8. Walk down the list and keep a layout only if it is not a look-alike of one kept (`similarity` under `SAME_LOOK` 0.7, judged with an anchor-aligned tolerance of `SAME_LOOK_GAPS` gaps), up to `POOL_SIZE` 16.
   9. `cleanFirst`: after the first layout, a layout with a frame at knee height, centred or not, moves behind the last centred one without that no rule moved ("centred" against the plan's anchor, clamped into its region, as the score measures it; the first layout is exempt). Orders only; nothing is dropped.
   The seed picks `pool[seed mod size]`: seed 0 is the best layout and each next seed the next best that looks different. Budgets of candidate evaluations (`CALL_EVALUATIONS`, `BAND_EVALUATIONS`) bound the cost on any input. A pool depends on the request minus the seed, so `layoutSalon` remembers the last 8 pools (least recently used out; keyed on the pieces' ids and sizes in canonical order, the obstacles, the zone and the options other than the seed; failures are not kept): a Shuffle is a lookup. `clearSalonPoolCache` forgets them (the timing tests call it in every timed run).
8. **Shuffle over areas** (app: `apps/web/src/doc/shuffleCombos.ts`). One wall index maps onto per-area indices so every combination is reachable and "Layout k of N" counts them. When two usable areas come within the larger of their gaps of each other, one area's pieces are obstacles in the other and its pool depends on the other's layout, so Shuffle falls back to stepping each area by one and claims no count (`areasCanCombine`, on the engine's `areasIndependent`, the same test `distributeAreas` uses for neighbour obstacles).

## Known limits

- **Capacity: 24 frames in this room.** The fixed 24-frame mix needs 7,257 sq in against 6,776 of eye-level wall (at or above 34"); frames go under the TV and near the floor (three 8x10s at about 15" under the TV, 11x14s at 20"), and the pools hold 3 and 1 layouts. The app says nothing about "does not fit" yet (owner's decision pending). Renders: `final/m-tv-24.png`, `final/m-doors-24.png`.
- **Right of the door at 18 frames.** The first layout is a tidy banded row with a 18x24 centred over a 24x30, and one 8x10 centred just under 40" beside the 24x30. A less tidy layout would avoid it; the Task 11 ruling kept this one because the replacement read worse (ragged row, 4" high). Render: `final/tv-18-p0.png`.
- **Switch wall, seed 4.** The cluster sits 12.9" high (centre far above the line; it warns `off-centerline`). Render: `final/wall-switch-s4.png`.
- **TV with 8 frames, seed 4.** A five-high tower of 8x10s beside two 16x20s, with two frames under the low line. Render: `final/tv8-s4.png`.
- **Variety beside the TV.** The smallest pool right of the door at 12 frames is 3 (random mix 2), all banded; at 24 frames 1.
- **The TV and the 58" line.** The engine centres the frames alone. With the TV counted, layouts beside it sit more than 3" off the line in 94% of cases at 12 frames (within 3" 0.06), 89% at 18, 95% at 24.
- **Cost.** Work per call roughly doubled at 12 and 18 frames (see timing above).

## Renders

All under `/private/tmp/claude-501/-Users-nikwilliamson-Sites-gallery-wall/3ccead5f-5045-4f50-be2d-f20ee2966274/scratchpad/arrange/renders/` (not committed). Final: `final/m-doors-{12,18,24}.png`, `final/m-tv-{12,18,24}.png` (pool entries 0 to 5 per area, fixed mix, to scale, with the 58", 40" and 20" lines), `final/m-switch.png`, `final/m-narrow.png`, `final/m-doorclear.png`, `final/m-tv8.png`, `final/m-tv14.png`, `final/m-others.png`, `final-room/example-{12,18,24}-combo{0,1,2}.png` and `final-room/wall-salon-*.png` (the eight walls, seed 0). Before (the plan's base): `final-before/m-doors-{12,18}.png`, `final-before/m-tv-{12,18}.png`, and `task-1/*` for the rooms and walls.

What the renders show: 12 frames hang well in both areas, every first layout on the line with no frame low, rows and columns in the lined family and a few organic ones; the last TV entry (#4, three frames at about 20") is the one a person would not hang. At 18 the first layouts between the doors are clean; some later entries have a pair of 11x14 or a 5x7 low. Right of the door at 18 rows of small frames reach the top of the zone (the 12" ceiling margin is respected), which is high but intended. At 24 the pools are crowded to the floor, as above. On the eight walls seed 0 is hangable on all; door at left seed 0 has a 14x11 and an 8x10 on the low line, the window wall's 25 frames end in a row of 8x10s at 15" (over capacity), and door mid-wall has a 10x8 on the low line.
