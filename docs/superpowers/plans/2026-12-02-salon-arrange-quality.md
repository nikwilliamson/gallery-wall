# Salon auto-arrange quality: findings, spec and implementation plan

Everything below was read from **main** (4496245), which is the base for this work. Line numbers are main's. To get the numbers I re-analysed the diagnosis data (`engine-results-main.json`, `app-metrics.json`) with throwaway `node -e` scripts and wrote no files.

## Findings behind the spec (the two late requirements)

### Why Shuffle seemed to switch between only two layouts

**Main cause, proven: a single-zone run, an area run or a selection run picks each Shuffle from a different pool.**

- **The request's item order changes.** Outside a whole-wall run over areas, the app hands the pieces to the engine in reading order of where they hang now (`apps/web/src/doc/toLayoutRequest.ts:377`). Each Shuffle moves the pieces, so the next request has a different order.
- **Salon's output depends on input order.** The per-piece order jitter is drawn in input order and ties go by input index (`salon/variants.ts:75,83`). The banded orders do the same (`salon/banded.ts:46-47`), and small-frame blocking pairs in input order (`salon/blocks.ts:75`).
- **So the index lands in a new pool.** `seedFor` advances `seed + 1` (`apps/web/src/store/layoutSession.ts:140-143, 370-371`), but into a freshly built pool. "Layout N of M" (`apps/web/src/doc/layoutMessages.ts:331`) counts whichever pool was just built.
- **Proof.** In the recorded app run (12 frames), Shuffle 1 and Shuffle 2 have similarity 0.77 by the engine's own measure (tolerance 2 gaps + q). That is at or above `SAME_LOOK` 0.7 (`tuning.ts:344`), so `distinct()` (`pool.ts:70`) could never have kept both in one pool. They came from two pools.
- **Why it reads as "two".** The anchor frames barely move between pools, so the person sees two looks taking turns.

**Contributing causes:**

- `similarity` lines layouts up by the centres of their bounding boxes (`canonical.ts:57-58`). One stray frame shifts that centre, so a near-twin passes as a different layout.
- In region plans the largest frame always goes first at the target centre (`variants.ts:112`, largest-first; `board.ts` `startPoint`). The skeleton is the same in nearly every greedy variant, and variety lives only at the rim.
- The pool on the example room is 100% greedy: there is no lined family to alternate with.

**Over layout areas (main's example room):**

- Every area's seed moves forward by one in lockstep (`layoutSession.ts:214-220`). The pairing is fixed: area A index i always goes with area B index i (mod each pool size).
- The hint is not a count. Shuffle availability uses the largest single pool (`layoutMessages.ts:404-405`), not the number of combinations.
- The beside-the-TV area's pool is often tiny: 2 for the fixed 24-frame mix and 1 for one random 24-frame mix. That area really does alternate between two layouts or fewer.

### Why clusters miss the 58" centerline

1. **The score's height term is weak and uses the wrong centre.** It measures the bounding-box centre, not the visual centre, against `plan.anchorY` (`score.ts:277`). It reaches zero at zone height / 6 (`HEIGHT_REACH`, `tuning.ts:312`), which is 13" on a 78" area. At weight 6 out of about 52, a 4½" miss costs about 4% of the total. A stray or a tall column drags the box centre.
2. **The greedy balance pulls to the target's mid-height, not the line** (`cost.ts:102`). The target is clamped into the region (`targets.ts:56`).
   - Main's 12" ceiling margin puts the area top at 87" (`apps/web/src/doc/selectors.ts:109-118`; spec anchor at `toAreasRequest.ts:126`). That leaves 29" above 58" and 49" below.
   - So any target taller than 58" is pushed down whole.
3. **Low-start variants** put the first frame on the target's bottom edge (`board.ts:133`, `LOW_START_EVERY` at `tuning.ts:76`).
4. **`recenter` moves the box centre, not the mass centre** (`cleanup.ts:147-170`).
   - When the box is not inside the region, it uses the whole zone as the limit (`:151`).
   - It gives up after a few partial moves.
5. **Banded `seat` also centres the box** (`arrange.ts:254`). `slideClear` slides only up or down, sometimes a long way.
6. **Around or beside a staying piece the centerline is replaced by the piece:**
   - A centerpiece piece's plan `anchorY` is the piece's own mid-height (`plan.ts:237`).
   - Columns stand on `midY` = the TV's mid (`banded.ts:203`, `arrange.ts:152`), or on the piece's bottom line when beside it (`arrange.ts:152`).
   - `seatBeside` levels are relative to the piece only (`arrange.ts:274`).
   - The beside weights halve the height term (`tuning.ts:279`).

**Per-area numbers on main** (area-weighted centre of the frames against 58"):

| Area | Frames | Within 1" | Within 3" | Mean box height |
|---|---|---|---|---|
| Between the doors | 12 | 27% | 59% | 41" |
| Between the doors | 18 | 39% | 68% | 56" |
| Between the doors | 24 | 48% | 81% | 61" |
| Right of the door (TV) | 12 | 25% | 43% | 57" |
| Right of the door (TV) | 18 | 24% | 59% | 68" |
| Right of the door (TV) | 24 | 16% | 39% | 73" |

---

# Part 1. Spec: Salon arrangement quality (≈75 lines)

**What changes for a person using Arrange**
- Arrangements sit on the wall's centerline (58" by default). The group's visual centre lands on the line. If the group cannot (too tall for the space, or a low TV it must compose with), the result says "Couldn't center on 58"; moved to fit".
- Frames no longer drop to knee height when there is room higher up. Every cluster grows from a focal piece outwards and upwards.
- Lines are deliberate: whole rows share a line, and outer edges are clean. Three frames of different heights no longer sit on one bottom line by accident.
- Shuffle walks through genuinely different layouts, both lined (rows and columns) and organic.
  - The count beside it is the number of layouts it will actually show.
  - Over layout areas, Shuffle explores combinations across the areas, and the count is honest ("Layout 4 of 48").
- Nothing else about the outcome changes. Arranging is still all-or-nothing, with the existing failure messages. Keep-clear areas remain the way to keep frames off a stretch of wall; there is no hard floor.

**Model**
- **Focal piece.** Every cluster has one.
  - If a staying piece sits where the cluster goes, it is the focal piece. That means a locked piece or one outside the run (such as the TV); a door never is.
  - Otherwise the largest frame is. It starts with its centre on the centerline at the cluster's anchor x.
- **Gravity.** Placement cost rises with distance from the focal piece, `GRAVITY_BELOW` (1.5×) more steeply below it than above or beside it. Pieces directly above or beside the focal piece relate to it: centred on it, or sharing one of its edges.
- **Low pieces.** A soft cost in placement, and a score term, for a frame whose centre is below the "low line". The low line is the centerline minus 18" (40" for a 58" line).
- **Centre.**
  - The visual centre is the area-weighted centre of the frames, plus the focal staying object at `FOCAL_PIECE_WEIGHT` (1) × its area. That object is a gallery piece, or a TV-like short centerpiece; never a door.
  - Its target is the centerline. In a region plan the line is clamped into the region, and only if the region does not span it.
  - The score, the greedy balance, `recenter` and banded seating all use this centre. More than 3" off adds the existing `off-centerline` warning.
- **Lines.** A line earns credit by how far it runs.
  - Full credit for a through-line (at least 80% of the cluster's extent) or an outer edge; little for a short run.
  - Negative credit for an accidental bottom run: 3 or more frames of mixed heights, short of a through-line, sharing nothing else.
  - Centre alignment counts as alignment, in placement too.
  - Horizontal shelf rewards apply only to frames of the most common height.
  - Above a focal piece, the row is tried both bottom-on-keep-out and centred, and the score chooses.
- **Two families in every pool.** Banded (lined) layouts get past small fixtures by sliding sideways or overflowing the region by up to 4" inside the zone. Greedy (organic) layouts are the other family. The pool interleaves the two after the best layout.
- **Fit.**
  - Over layout areas, pieces are shared by each area's eye-level clear wall (y ≥ centerline − 24"), not its total wall area.
  - On a single zone, the region is chosen by whether the frames fit it, not by its size.
- **Together.** Every layout is scored on how much of its frame area forms one group. A focal staying piece counts as a connector.
- **Shuffle.**
  - The engine sorts its input into a canonical order, so a pool is a function of the set of pieces.
  - Look-alikes are judged with an anchor-aligned similarity.
  - A thin pool (fewer than 8, at most 24 frames) runs one more batch of variants.
  - Over areas, the app maps one wall index onto per-area indices so every combination is reachable.

**Assumptions** (from the owner's words, adopted as stated)
- A1 (gravity): the focal piece is the base. It is a staying piece at the cluster if there is one, else the largest frame on the eye line at the anchor x. The others are attracted to it, more steeply below.
- A2 (lines): a shared line is good when it runs through the composition, and bad when it is an accident.
- A3 (centre): "58 on centre" means the visual centre, as defined above, is on the line.
  - When the focal piece is free, it starts on the line and may end a few inches below after centring, as the base.
  - When a staying piece is off the line, the composition balances about the line as far as that piece allows, and the result warns past 3".

**Targets** (example room, Salon, measured over each area's pool by `packages/layout/test/exampleRoom.test.ts`)

| Measure | Target |
|---|---|
| No frame centred below 40" | ≥ 90% of wall layouts at 12 frames |
| Mean frames centred below 40" | ≤ 1.5 at 18 frames (asked: 1); ≤ 4 at 24 frames (asked: 2) |
| Lowest bottom | ≥ 20" in every layout of the fixed 18-frame mix |
| Layouts with an accidental bottom run | ≤ 10% at 12, 18 and 24 |
| Banded share of each area's pool | ≥ 25% at 12 frames |
| Structure at seed 0 (area-weighted) | ≥ 0.5 at 12 frames |
| Frames cut off from their cluster | 0 in every layout at 12; mean ≤ 1 at 18 |
| Centreline, between the doors | within 1" in ≥ 80% at 12 and 18; within 3" in ≥ 70% at 24 |
| Centreline, right of the door (TV) | within 3" in ≥ 60% at 12 and 18; every layout further off warns |
| Shuffle | ≥ 8 pairwise-distinct layouts per area pool at 12 (same = every piece within 1" of a same-size piece); both families present; count stable across a Shuffle walk; consecutive layouts differ; over areas the count equals the product of the area pools |

Why two numbers moved from what was asked:
- **24 frames.** The frames' area with half-gap halos is 7,257 sq in. The clear wall in both areas where frames could stay centred at or above 40" is roughly 6,100–6,900 sq in, and Salon packs at 75–85% fill. So about 4 small or medium frames must sit lower.
- **18 frames.** About 6,000 sq in is needed against about 6,900 available, with the switch and thermostat inside "Between the doors". Mean ≤ 1 is a stretch goal; ≤ 1.5 is the commitment.

**Out of scope**
- Grid and Row; Symmetric except its fallback to Salon.
- Splitting a single zone into stretches automatically (layout areas do that).
- Treating a fixture as a banded cell.
- Changing the ceiling margin or the zone.
- Leaving pieces out.
- Wall document schema changes; request/response type changes. None are needed.

---

# Part 2. Plan

**Goal:** Salon arrangements on the example room sit on the centerline, grow from a focal piece, avoid knee height and accidental lines, keep both lined and organic layouts, and Shuffle through genuinely different ones, all measured by an example-room harness.

**Architecture:**
- A test harness ports `measure.ts` and runs each area's pool directly, using the same split, environment, plan and pool as `distributeAreas`. Wall-level numbers are combined from the per-area numbers.
- Engine changes go in `packages/layout/src/salon` (`centre.ts`, `focal.ts` and `lines` are new; cost, score, arrange, banded and pool change) and in `areas/split.ts`.
- One app change maps Shuffle onto combinations across areas.

**Global constraints:**
- Deterministic for a given request and seed. Use only `+ - * /` and `sqrt` in costs, and give every sort a final id tie-break.
- `variants {index, count}` and `POOL_SIZE` 16 keep their meaning.
- Every placement still goes through `probe` / `isValid`, so a success always satisfies `validatePlacements`.
- New tuning constants go in `salon/tuning.ts` (or `areas/tuning.ts`), each with a comment on what it trades off.
- No change to the wall document or to the request/response types.
- Timing tests stay green: `salon.timing`, `areas.timing`, `symmetric.timing`. No budget needs to move (see T11).
- Coverage thresholds stay: 95 lines / 90 branches on `packages/*/src`.

**Review focus** (failure modes no task's tests would catch):
1. **Pictures, not numbers.** Tuning to the harness can pass every metric with layouts a person would not hang. Examples: two frames jammed under the ceiling beside the TV; a tower over a low TV; and regressions on the eight "Salon:" walls, which have only loose property tests. Every engine task must attach debug-page renders of the example room at 12, 18 and 24 frames and of the eight walls.
2. **Determinism leaks.**
   - Comparator ties without an id fallback.
   - `Map` iteration over float keys.
   - Different float summation order in `compositionCentreY` between the score and `recenter`.
   - Canonical ordering that misses the id tie-break, so equal-size frames swap.
3. **Validity at the region/zone seam.** Overflowing the region (banded) and mass-recentering must still lie inside the zone and clear of every keep-out. A slide checked against the region but not the zone breaks the contract only on walls the property tests do not draw.
4. **Developer-machine timing.** CI bounds are around 50× looser than the 100 ms developer budget. A doubled cost from extension batches or extra seat attempts would pass CI unnoticed. Re-measure 12, 24 and 30 frames on a developer machine (docs/spikes/M1.10 table) in T11 and T13.
5. **Honest counts over areas.** `comboCount` assumes each area's pool does not depend on the other areas' choices. Adjacent areas (pieces as void obstacles) or a repair move break that, and then "Layout k of N" or a seed can run past a pool. T12 must fall back to the per-area behaviour in those cases.

---

### Task 1: Example-room metrics harness, with baseline

**Files**
- Create `packages/layout/test/exampleRoom.ts`, `packages/layout/test/metrics.ts`, `packages/layout/test/exampleRoom.test.ts`.
- Create `apps/web/src/doc/exampleRoomFixture.test.ts`.

**Interfaces.** Consumes `defaultRoomAreas`, `distributeAreas`, `areaOptions`, `createRng`, `makeEnv`, `choosePlan`, `buildPool`, `structure` (`shape.ts`), `STRUCTURE_CUTS`. Produces:

```ts
// exampleRoom.ts
export type Mix = Readonly<Record<string, number>>;
export const FRAME_SIZES: readonly string[]; // '5x7' … '24x36', as engine.ts SIZES
export const EXAMPLE_MIXES: Readonly<Record<12 | 18 | 24, readonly Mix[]>>; // [fixed (engine.ts FIXED), randomMix(n, 1000n + r) for r = 0..2]
export function exampleItems(mix: Mix): LayoutItem[]; // ids 'f01'…, in FRAME_SIZES order
export interface AreaRun { readonly id: string; readonly env: Env; readonly plan: Plan; readonly items: LayoutItem[]; readonly pool: Pool; readonly focal: Fixture | null }
export function exampleRuns(items: readonly LayoutItem[]): AreaRun[];
export function readingOrderOf(items: readonly LayoutItem[], placements: readonly Placement[]): LayoutItem[]; // mirrors toLayoutRequest.readingOrder

// metrics.ts
export interface FrameMetrics { centreBelow40: number; bottomBelow20: number; lowest: number; cutOff: number; accidentalRuns: number; structure: number; centreOffset: number }
export function measureLayout(frames: readonly Box[], ctx: { gap: number; anchorY: number; focal: { box: Box; clearance: number } | null }): FrameMetrics;
export function sameLayout(a: readonly Box[], b: readonly Box[], tol?: number /* 16 */): boolean;
export function distinctCount(layouts: readonly (readonly Box[])[], tol?: number): number;
export interface CountSummary { meanCentreBelow40: number; shareNoLow: number; accidentalShare: number; meanCutOff: number; maxCutOff: number; lowestBottomFixed: number; structureSeed0: number; bandedShare: Record<string, number>; within1: Record<string, number>; within3: Record<string, number>; distinct: Record<string, number>; poolSize: Record<string, number> }
export function summarise(runsPerMix: readonly AreaRun[][]): CountSummary;
```

**Metric definitions**
- **Ported as in `measure.ts`:** centre below 40" and bottom below 20". The 40" is anchor − 18" here.
- **`cutOff`.** Frames outside the largest component.
  - Adjacency: two frames face each other within 3 gaps.
  - The focal staying piece is a node, adjacent within its clearance + 3 gaps. This is a deliberate deviation from `measure.ts`; the baseline is recorded with it.
- **`accidentalRuns`.** Bottom-line groups (exact y) of 3 or more frames with 2 or more heights that share no top or centre line among themselves, and whose x-span is under 0.8 of the area cluster's width.
- **`centreOffset`.** Area-weighted centre y of the frames plus the focal staying object (`plan.center` when it is a piece or a short centre), minus anchorY. It is the harness's own copy of the formula, independent of the engine.
- **Wall-level combination:**
  - means: sum of the area means;
  - `shareNoLow`: product of the area shares;
  - `accidentalShare`: 1 − ∏(1 − share);
  - `structureSeed0`: area-weighted structure of pool[0].
- **Harness simplification.** Neighbour obstacles from the other area are ignored: on this room the areas are 42" apart. Assert that in a comment and a test.

**Steps**
- [ ] Write `exampleRoom.test.ts`:
  - `describe.each([12, 18, 24])('example room, %i frames')`, test timeout 300 000.
  - It prints the `CountSummary` and the per-area plan modes, plus "need vs clear wall above 34"" per area.
  - Validity: every layout of every pool passes `validatePlacements` inside its area.
  - Baseline bounds (loose; tightened later):
    ```ts
    expect(s.meanCentreBelow40).toBeLessThanOrEqual({12: 3, 18: 6, 24: 9}[n]);
    expect(s.accidentalShare).toBeLessThanOrEqual(1);
    expect(s.meanCutOff).toBeLessThanOrEqual({12: 6, 18: 8, 24: 10}[n]);
    expect(Object.values(s.poolSize).every((p) => p >= 1)).toBe(true);
    ```
- [ ] Write `exampleRoomFixture.test.ts` (web), test `'defaultRoomAreas is the request the example room sends'`. Build `buildLayoutRequest(createDefaultWall(), {kind: 'wall'}, {mode: 'salon', seed: 0})`, then:
  ```ts
  expect(req.areas!.map((a) => a.spec.rect)).toEqual(defaultRoomAreas.areas.map((a) => a.rect));
  expect(norm(req.obstacles)).toEqual(norm(defaultRoomAreas.obstacles)); // rect, clearance, role, sorted, ids dropped
  expect(req.opts.anchorY).toBe(defaultRoomAreas.anchorY);
  ```
- [ ] Run `pnpm vitest run --project layout packages/layout/test/exampleRoom.test.ts` and `pnpm vitest run --project web apps/web/src/doc/exampleRoomFixture.test.ts`.
  - Expected: both fail first, on missing modules.
  - Implement, then expect a pass.
  - If the fixture test fails on the baseboard or TV entries, fix `normalise`, not the fixture.
- [ ] Paste the printed baseline into the header comment of `exampleRoom.test.ts`. If any bound above is exceeded, set it to the measured value × 1.25 and note it.
- [ ] Commit: `Add the example-room metrics harness for Salon, with today's numbers as a loose baseline`

---

### Task 2: Salon's pool does not depend on input order (Shuffle cause 1)

**Files:** modify `packages/layout/src/salon/layout.ts`. Tests go in `salon.layout.test.ts` and `exampleRoom.test.ts`.

**Interfaces.** Produces `export function canonicalOrder(items: readonly LayoutItem[]): LayoutItem[]`: area desc, then w desc, then h desc, then id asc. `layoutSalon` runs on it and still maps placements back in input order (the existing `at.get(item)` keeps working because the item objects are the same).

**Steps**
- [ ] Failing test in `salon.layout.test.ts`, `'gives the same layout, piece for piece, whatever order the pieces come in'`. On `salonWindow` and on `exampleItems(EXAMPLE_MIXES[12][0])` in area "between-doors" as a single zone:
  ```ts
  for (const seed of [0, 1, 2, 3]) {
    const a = distribute(items, obs, zone, salonOpts(seed));
    for (const perm of [reversed, rotated5]) {
      const b = distribute(perm, obs, zone, salonOpts(seed));
      expect(byId(b)).toEqual(byId(a)); expect(b.variants).toEqual(a.variants);
    }
  }
  ```
- [ ] Failing test in `exampleRoom.test.ts`, `'Shuffle walks one pool when the app re-orders the pieces between runs'`. Area A as a single zone; for each seed s = 0..count−1, run with `order = readingOrderOf(order, prev.placements)`:
  ```ts
  expect(r.variants!.count).toBe(count);
  expect(distinctCount(layouts)).toBe(count);
  for (let i = 1; i < layouts.length; i++) expect(sameLayout(layouts[i-1], layouts[i])).toBe(false);
  ```
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.layout.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures: differing placements, and a changing count.
- [ ] Code: `canonicalOrder` in `salon/layout.ts`, applied before `makeEnv`/`choosePlan`/`buildPool`; one line on why in the header. Symmetric's fallback calls `layoutSalon`, so it inherits this.
- [ ] Run the whole layout project: `pnpm vitest run --project layout`. Expect a pass.
  - Any test pinning exact positions of a particular input order must be re-pinned. Name each in the commit; expected none beyond `salon.layout.test.ts` snapshots, if any.
  - Re-record the T1 baseline numbers.
- [ ] Commit: `Make Salon's pool a function of the set of pieces, not their order, so Shuffle steps through one pool`

---

### Task 3: Centre on the centerline (visual centre)

**Files**
- Create `salon/centre.ts`.
- Modify `salon/score.ts`, `salon/cost.ts`, `salon/cleanup.ts`, `salon/arrange.ts` (`seat`), `salon/layout.ts` (warning), `salon/tuning.ts`.
- Tests: `salon.centre.test.ts` (new), `salon.score.test.ts`, `salon.cleanup.test.ts`, `salon.arrange.test.ts`, `salon.layout.test.ts`, `exampleRoom.test.ts`.

**Interfaces.** Produces:

```ts
export function focalObject(env: Env, plan: Plan, items: readonly LayoutItem[]): Fixture | null; // plan.center if piece === true or isShortCenter; never a door
export function compositionCentreY(frames: readonly Box[], focal: Fixture | null): number; // Σ a·cy / Σ a; focal at FOCAL_PIECE_WEIGHT × its area
export function centreTarget(env: Env, plan: Plan): number; // region: plan.anchorY; otherwise env.anchorY
```

Constants:
- `CENTRE_REACH = 96` (6"): the height term reaches 0 here. Lower is stricter, but costs compactness.
- `CENTRE_WARN = 48` (3").
- `FOCAL_PIECE_WEIGHT = 1`: lower lets frames stay beside a low TV.
- `SCORE_WEIGHTS.height` 6 → 8; `BESIDE_WEIGHTS.height` 3 → 4.
- `HEIGHT_REACH` is deleted.

**Steps**
- [ ] Failing tests, `salon.centre.test.ts`:
  ```ts
  expect(compositionCentreY([box(0,0,160,160), box(0,320,160,480)], null)).toBe((25600*80 + 76800*560) / 102400); // 440
  expect(compositionCentreY([box(0,0,160,160)], { ...tvFixture(box(320,640,160,320)), piece: true })).toBe((25600*80 + 51200*800) / 76800);
  ```
- [ ] Failing test in `salon.score.test.ts`, `'height is the visual centre against the centerline, 6" reach'`. In `SQUARE` with anchorY 928:
  - A 480×480 frame at y 688 plus a 32×32 frame at y 480: expect `toBeGreaterThan(0.97)`.
  - Two 160×160 frames side by side centred at 976 (61"): `expect(s.height).toBeCloseTo(0.5, 9)`.
- [ ] Failing test in `salon.cleanup.test.ts`, `'recenter puts the visual centre on the anchor height'`. Frames 320×320 at y 960 and four 80×80 at y 640 (visual centre 64.5"); after: `expect(Math.abs(compositionCentreY(boxes, null) - 928)).toBeLessThanOrEqual(2)`.
- [ ] Failing test in `salon.arrange.test.ts`. Change `'centers the cluster on the axis at the anchor height'` (line 158) to the visual centre: `expect(Math.abs(compositionCentreY(seated, null) - plan.anchorY)).toBeLessThanOrEqual(env.q)`.
- [ ] Failing test in `salon.layout.test.ts`, `'warns off-centerline when the frames cannot be centred'`. Zone `rect(0,0,100*IN,68*IN)`, anchorY 58", four 30"×30" frames:
  ```ts
  expect(r.warnings).toContainEqual(expect.objectContaining({ code: 'off-centerline' }));
  expect(r.warnings[0]!.distance!).toBeLessThanOrEqual(-336);
  ```
- [ ] Failing harness assertions:
  - "between-doors": `within1 ≥ 0.8` at 12 and 18; `within3 ≥ 0.7` at 24.
  - Every seed whose |offset| > 48 in "right-of-door" carries `off-centerline`, checked via `distributeAreas` per seed.
- [ ] Run `pnpm vitest run --project layout`. Expect the new tests to fail.
- [ ] Code:
  - `score.ts`: `height = unit(1 − |compositionCentreY − centreTarget| / CENTRE_REACH)`.
  - `cost.ts:102`: `offY` measured against `plan.anchorY` instead of the target mid.
  - `cleanup.ts`: `recenter` uses `compositionCentreY` on y. Keep the region-or-zone limit; it still validates every move.
  - `arrange.ts:254`: `seat` uses the same y.
  - `layout.ts`: add the warning when |offset| > `CENTRE_WARN`, with `distance` = offset.
- [ ] Run the layout project and the web project. Expect a pass.
  - `S1b-3` (`salon.walls.test.ts:162`) changes to the visual centre.
  - `symmetric.property.test.ts:97` and `symmetric.timing.test.ts:63` must accept an extra `off-centerline` after `symmetric-fallback`, if they hit it. Do not suppress the warning.
  - `salon-locked: the TV wall ... gives exactly what it gave as a plain obstacle` holds, because a short centerpiece counts the same either way.
- [ ] Render check: "right-of-door" at 6, 9 and 12 frames. If the frames pile under the ceiling, try `FOCAL_PIECE_WEIGHT = 0.5` and record the choice in tuning.ts.
- [ ] Commit: `Centre Salon arrangements on the centerline by their visual centre, and say so when they cannot be`

---

### Task 4: Low-piece penalty in placement and score

**Files:** `salon/cost.ts`, `salon/score.ts`, `salon/tuning.ts`. Tests: `salon.cost.test.ts`, `salon.score.test.ts`, `exampleRoom.test.ts`.

**Interfaces.** Produces `export function lowCost(env: Env, y: number, h: number): number` (`cost.ts`), and the score term `low` in `SCORE_WEIGHTS` and `BESIDE_WEIGHTS`.

Constants:
- `LOW_REACH = 288` (18"): the low line is anchorY − 18". Lower lets clusters hang lower.
- `COST_LOW = 2` per sixteenth of a frame's centre below the line. Equal to `COST_OUTSIDE`.
- `LOW_SHARE_ZERO = 0.5`: `low` scores 0 when half the frames are low.
- Weight of `low`: 4.

**Steps**
- [ ] Failing tests:
  ```ts
  // env anchorY 928
  expect(lowCost(env, 400, 160)).toBe(320);
  expect(lowCost(env, 640, 160)).toBe(0);
  // 'low: 1 less twice the share of frames centred under the low line'
  expect(scoreLayout(fourFramesOneLow, env, plan).low).toBe(0.5);
  ```
  Harness: 12 frames, `shareNoLow ≥ 0.9`.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.cost.test.ts packages/layout/test/salon.score.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures (undefined export or term; harness below target).
- [ ] Code:
  - `positionCost` adds `lowCost` (skipped for bottom-left fallbacks).
  - `low = unit(1 − share / LOW_SHARE_ZERO)`; added to `PERFECT` and the `weighted` terms.
- [ ] Run the layout project. Expect a pass. `'has a weight for every term'` updates by construction.
- [ ] Commit: `Charge Salon for frames centred below the low line, in placement and in the score`

---

### Task 5: Focal piece and gravity; remove low starts

**Files**
- Create `salon/focal.ts`.
- Modify `salon/cost.ts` (`reach`), `salon/board.ts` (`startPoint`, `probe`), `salon/variants.ts`, `salon/tuning.ts`, `test/salon.helpers.ts`.
- Tests: `salon.cost.test.ts`, `salon.board.test.ts`, `salon.variants.test.ts`, `exampleRoom.test.ts`.

**Interfaces**
- Produces `export function reachParts(board: Board, x: number, y: number, w: number, h: number): { ex: number; ey: number }`. `reach` becomes `norm(ex, ey, p)`.
- Distance is measured from the focal point: `board.startX`/`startY` in region plans; the keep-out of `plan.center` otherwise.
- `Variant.low` is deleted.

Constants:
- `GRAVITY_BELOW = 1.5`: the vertical distance below the focal point is multiplied by this. Higher builds upward, but tall clusters get top-heavy.
- `COST_FOCAL_ALIGNED = 48`: per edge or centre line shared with the focal piece by a frame touching it.
- `LOW_START_EVERY` is deleted.

**Steps**
- [ ] Failing tests:
  ```ts
  // target 800×800 at origin, piece 100×100 at x 350, centre 150 above vs 150 below
  expect(below.ey).toBeCloseTo(1.5 * above.ey, 9); expect(below.ex).toBe(above.ex);
  // centerpiece: 64 below the TV's bottom vs 64 above its top
  expect(partsBelow.ey).toBeCloseTo(1.5 * partsAbove.ey, 9);
  // board: 'starts the focal piece on the plan axis at the anchor height'
  expect(startPoint(v, GAP, plan)).toEqual({ x: plan.axisX, y: plan.anchorY });
  ```
  Harness: 18 frames, `meanCentreBelow40 ≤ 1.5`.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.cost.test.ts packages/layout/test/salon.board.test.ts packages/layout/test/salon.variants.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures.
- [ ] Code:
  - `startPoint(variant, gap, plan)`: the focal point is the axis at `plan.anchorY` clamped into the target. Keep the narrow-wall edge rule.
  - `reachParts` applies `GRAVITY_BELOW` to the below-side component in both plan kinds.
  - `probe` adds `COST_FOCAL_ALIGNED` (through `board.alignedFocal`) when the touching neighbour is `placed[0]` in a region plan, or `centerRef`.
  - Drop `low` from `makeVariants`, `fallbackVariants` and `variantOf`.
- [ ] Run the layout project. Expect a pass. Tests that change, by name:
  - `salon.board.test.ts:65` `'is on the bottom edge for a low variant'`: deleted, low starts are gone.
  - `salon.variants.test.ts:56` `'region plan: … start flags by index'`: drop the `low` array assertion.
  - `salon.board.test.ts:61` `'is the middle of the target'`: becomes the focal-point test above.
- [ ] Commit: `Grow Salon clusters from a focal piece on the eye line, more reluctantly downward; drop low-start variants`

---

### Task 6: Lines that run through, not accidental ones

**Files:** `salon/shape.ts` (`lines`), `salon/score.ts`, `salon/board.ts` (`probe`), `salon/cost.ts` (flush), `salon/tuning.ts`. Tests: `salon.shape.test.ts`, `salon.board.test.ts`, `salon.cost.test.ts`, `salon.score.test.ts`, `exampleRoom.test.ts`.

**Interfaces.** Produces:
- `export function lines(frames: readonly Box[], gap: number, q: number): number` (0..1).
- `export function flushCredit(board: Board, x: number, y: number, w: number, h: number): number`.
- `board.modalH`: the most common piece height; ties go to the larger.
- The score term `alignment` is renamed `lines`, weight 2 → 4.

How `lines` works:
- For each frame and axis, take the best credit among the lines it is on: +1 for a through-line or outer edge, span² for a partial run, −1 for an accidental bottom run, 0 for none.
- Horizontal lines count only for frames with a side-by-side neighbour, and vertical lines only for frames with a stacked neighbour.
- Mean over the counted axes and frames, clamped at 0.

Constant: `LINE_THROUGH = 0.8`.

**Steps**
- [ ] Failing tests (sixteenths, gap 32, q 2):
  ```ts
  expect(lines([b(0,0,160,160), b(192,0,160,160), b(384,0,160,160)], 32, 2)).toBe(1);
  expect(lines([b(0,96,160,160), b(192,96,160,224), b(384,96,160,320), b(576,0,160,480)], 32, 2)).toBe(0); // accidental bottom run
  expect(lines([b(0,176,160,160), b(192,144,160,224), b(384,96,160,320), b(576,16,160,480)], 32, 2)).toBe(1); // centre through-line
  // probe: a 160×160 piece beside a 160×320 neighbour, centres level → aligned 1 (was 0)
  expect(board.aligned).toBe(1);
  // target (0,0,400,400), modalH 160
  expect(flushCredit(board, 0, 0, 100, 120)).toBe(120);
  expect(flushCredit(board, 0, 0, 100, 160)).toBe(260);
  ```
  Harness: `accidentalShare ≤ 0.10` at 12, 18 and 24.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.shape.test.ts packages/layout/test/salon.board.test.ts packages/layout/test/salon.cost.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures.
- [ ] Code:
  - `probe`: `if (2*y + h === 2*p.y + p.h) aligned++` for side-by-side neighbours; the x analogue for stacked ones. The centerpiece within q.
  - `positionCost`: target and box flush on the bottom and top edges only when `h === board.modalH`.
  - `score.ts`: replace `alignment` with `lines(frames, gap, q)`.
- [ ] Run the layout project. Expect a pass. Tests that change: `salon.score.test.ts:54` `'marks down wide gaps and misaligned edges'` and `:168` read `lines` instead of `alignment`. `salon.cost.test.ts:100` `'rewards an edge on the target …'` uses a modal-height piece.
- [ ] Commit: `Score Salon's lines by how far they run, count centre alignment, and stop rewarding accidental shelves`

---

### Task 7: Above and beside a focal staying piece: let the score choose the line

**Files:** `salon/arrange.ts` (`arrangeAround`, `seatBeside`), `salon/banded.ts`, `salon/tuning.ts`. Tests: `salon.arrange.test.ts`, `areas.test.ts`, `exampleRoom.test.ts`.

**Interfaces**
- `arrangeAround(..., rowNear = false, rowAlign: -1 | 0 = -1)`.
- `BESIDE_LEVELS: [-1, 0, 1, 2]`. Level 2 puts the composition's centre (`compositionCentreY` with the piece) on `env.anchorY`, clamped into the zone.
- `banded.ts` builds both row aligns for centerpiece and beside jobs.

**Steps**
- [ ] Failing tests:
  ```ts
  // 'lays the row above centred on one line when rowAlign is 0'
  const ys = row.map((f) => 2*f.y + f.h); expect(new Set(ys).size).toBe(1);
  // 'level 2: the composition's centre on the centerline, held under the zone top' (salonRoomTvEight, two 16x20s stacked)
  expect(top(boundsOf(seated)!)).toBe(top(env.zone));
  ```
  Harness: "right-of-door" `within3 ≥ 0.6` at 12 and 18.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.arrange.test.ts packages/layout/test/areas.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures.
- [ ] Code: pass `rowAlign` to `layBand` for the row; add level 2 in `seatBeside`; loop both aligns in `banded.ts` jobs.
- [ ] Run the layout project. Expect a pass. Test that changes: `areas.test.ts:181` `'… share its bottom line (salon-locked)'` becomes "share one of its lines". Assert the block's bottom, middle or top matches the TV's within q, instead of `min y === tv.rect.y`.
- [ ] Commit: `Above or beside a staying piece, try the row bottom-on-keep-out and centred, and the block on the eye line; the score chooses`

---

### Task 8: Banded layouts get past small fixtures

**Files:** `salon/arrange.ts` (`seat`, `slideClear`), `salon/tuning.ts`. Tests: `salon.arrange.test.ts`, `exampleRoom.test.ts`.

**Interfaces**
- `slideClear(home, env, within, allowSideways: boolean)`.
- `seat` accepts a cluster up to `BAND_OVERFLOW` wider or taller than the region, provided it stays inside the zone.
- `BAND_OVERFLOW = 64` (4"): more rescues more banded layouts, but lets them leave their region.
- Moves are tried shortest first: up, down, left, right. Each is checked with `isValid` and must stay inside `grow(region, BAND_OVERFLOW) ∩ zone`.

**Steps**
- [ ] Failing tests:
  - Zone 2000², region (0, 400, 1000, 224), axis 500, anchor 512.
  - Frames 192×192 at (0, 0) and (224, 0).
  - Switch 44×72 at (480, 476), clearance 48.
  ```ts
  expect(boundsOf(seat(frames, env, plan)!)).toEqual({ x: 16, y: 416, w: 416, h: 192 });
  // region 412 wide, cluster 416 → seated
  expect(seat(frames, env, narrowPlan)).not.toBeNull();
  ```
  Harness: `bandedShare` ≥ 0.25 in each area at 12 frames; `structureSeed0 ≥ 0.5` at 12.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.arrange.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures (null; banded share 0).
- [ ] Code as in the interfaces; update the `arrange.ts` header.
- [ ] Run the layout project. Expect a pass. Test that changes: `salon.arrange.test.ts:183` `'gives up when neither way is clear, and never slides sideways'` becomes `'slides sideways when up and down are blocked; gives up when no direction is clear'`.
- [ ] Commit: `Let banded Salon layouts slide sideways round a switch and overflow their region slightly`

---

### Task 9: Plan by fit

**Files:** `salon/plan.ts` (`regionValue`, `basePlan`), `areas/room.ts`, `areas/split.ts`, `areas/tuning.ts`. Tests: `salon.plan.test.ts`, `areas.test.ts`.

**Interfaces**
- `regionValue(r, anchorY, maxW, maxH, need?: number)`. With `need`, area counts only up to `need`; regions that tie are then decided in `basePlan` by distance from the natural anchor.
- `export function fitCapacity(rect: Rect, blocks: readonly Box[], anchorY: number): number` (`room.ts`).
- `Room.fit: number`. `splitUnits` shares by `fit` instead of `capacity`; `holds` is unchanged.
- `AREA_FIT_BELOW = 384` (24"): wall below anchor − 24" does not count toward an area's share. Lower sends fewer pieces to areas that are mostly low wall.

**Steps**
- [ ] Failing tests:
  ```ts
  expect(regionValue(box(0,0,2000,2000), 1000, 100, 100, 1e6)).toBe(1e6);
  expect(regionValue(box(0,0,1500,1500), 750, 100, 100, 1e6)).toBe(1e6);
  expect(fitCapacity(rect(0,0,1600,1600), [], 800)).toBe(1600 * 1184);
  expect(fitCapacity(rect(0,0,1600,1600), [box(0,0,1600,480)], 800)).toBe(1600 * 1120);
  // 'an area that is mostly low wall gets no share of a set that fits the other': areas 100"×40" and 100"×100", anchor 58", ten 8x10s
  expect(split.byArea[0]).toEqual([]);
  ```
  Harness: fixed 18-frame mix, `lowestBottomFixed ≥ 20*IN`; 24 frames, `meanCentreBelow40 ≤ 4`.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.plan.test.ts packages/layout/test/areas.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures.
- [ ] Code: `basePlan` passes `haloArea / TARGET_FILLS[1]` as `need`; `roomOf` fills `fit`; `split.ts` uses `fit` in `share`. Symmetric calls `regionValue` without `need`, so it is unchanged.
- [ ] Run the layout project. Expect a pass. Watch `areas.test.ts:127` and `:138` (anchors and sets); they should hold, and if one changes, name it in the commit.
- [ ] Commit: `Plan Salon by fit: choose a region by whether the frames fit, and share pieces between areas by eye-level wall`

---

### Task 10: One group: no cut-off frames

**Files:** `salon/score.ts`, `salon/tuning.ts`. Tests: `salon.score.test.ts`, `exampleRoom.test.ts`.

**Interfaces**
- `together(frames, reach, connector?: Box)`: the connector joins groups it is within its clearance + reach of.
- `together` is scored for every plan. `SCORE_WEIGHTS.together = 6`; `BESIDE_WEIGHTS` keeps 10.

**Steps**
- [ ] Failing tests:
  ```ts
  expect(together([b(0,0,160,160), b(192,0,160,160), b(1000,1000,32,32)], 98)).toBeCloseTo(51200 / 52224, 9);
  expect(scoreLayout(framesBothSidesOfTv, env, centerpiecePlan).together).toBe(1);
  ```
  Harness: `maxCutOff === 0` at 12; `meanCutOff ≤ 1` at 18.
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.score.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures.
- [ ] Code: the union-find in `together` gains the connector node; the score passes `plan.center?.box` for piece or short-centre plans.
- [ ] Run the layout project. Expect a pass. Test that changes: `salon.score.test.ts:203` `'… its two beside terms 1'` becomes "relation 1"; `together` is now measured everywhere.
- [ ] Commit: `Score every Salon layout on holding together as one group, a staying piece joining it`

---

### Task 11: Pool diversity: families, look-alikes, extension

**Files:** `salon/pool.ts`, `salon/canonical.ts`, `salon/variants.ts`, `salon/tuning.ts`. Tests: `salon.pool.test.ts`, `salon.canonical.test.ts`, `salon.variants.test.ts`, `salon.walls.test.ts`, `exampleRoom.test.ts`.

**Interfaces**
- `export function interleave(layouts: readonly Ranked[]): Ranked[]`: pool[0] is the best overall; after that, families alternate in rank order while both have layouts left.
- `similarity` also tries the translation that lays a's largest frame onto each same-size frame of b, and takes the best of those and the bounding-box alignment.
- `export function extensionCount(n: number): number`: `variantCount(n)` if n ≤ `EXTEND_UNTIL`, else 0. When `distinct` yields fewer than `POOL_MIN_DISTINCT`, `rankAll` packs `makeVariants(..., k + extensionCount(n)).slice(k)` from the remaining `CALL_EVALUATIONS`. This is deterministic because variant i is fixed.
- Constants:
  - `POOL_MIN_DISTINCT = 8`.
  - `EXTEND_UNTIL = 24`: above this no extension runs, so the 30- and 60-frame timing tests are untouched.

**Steps**
- [ ] Failing tests:
  ```ts
  expect(interleave([B1, B2, B3, G1, G2]).map((l) => l.id)).toEqual(['B1','G1','B2','G2','B3']);
  // a and b equal but one 5x7 moved 20" off the cluster
  expect(similarity(a, b, tol)).toBeCloseTo((area - 35*256) / area, 9);
  expect([extensionCount(12), extensionCount(24), extensionCount(25)]).toEqual([48, 24, 0]);
  ```
  Harness at 12 frames, per area:
  ```ts
  expect(s.distinct[id]).toBeGreaterThanOrEqual(8);
  expect(bandedShare[id]).toBeGreaterThan(0); // and < 1
  ```
- [ ] Run `pnpm vitest run --project layout packages/layout/test/salon.pool.test.ts packages/layout/test/salon.canonical.test.ts packages/layout/test/salon.variants.test.ts packages/layout/test/exampleRoom.test.ts`. Expect failures.
- [ ] Code as in the interfaces; `buildPool` returns `interleave(distinct(...))`.
- [ ] Run the layout project and the timing tests: `pnpm vitest run --project layout packages/layout/test/salon.timing.test.ts packages/layout/test/areas.timing.test.ts`. Expect a pass.
  - Tests that change: `salon.walls.test.ts:292` (top five ≥ 4 banded) becomes ≥ 3, because of interleaving. `salon.pool.test.ts:73` `'keeps the first of each look…'` is re-checked against the new similarity.
  - Measure 12, 24 and 30 frames on a developer machine, plus 15 frames per area for `areas.timing`, and add them to docs/spikes/M1.10. If 24 frames exceeds 100 ms, lower `EXTEND_UNTIL` to 18 and say so.
- [ ] Commit: `Keep Salon's pool genuinely varied: alternate lined and organic, judge look-alikes on the anchor, and extend a thin pool`

---

### Task 12: Shuffle across layout areas walks combinations (app)

**Files**
- Create `apps/web/src/doc/shuffleCombos.ts` and `.test.ts`.
- Modify `apps/web/src/store/layoutSession.ts` (`areaSeedsFor`), `apps/web/src/doc/layoutMessages.ts` (`shuffleHints`), `layoutMessages.test.ts`.

**Interfaces**
```ts
export function comboCount(pools: readonly number[]): number; // product, each at least 1
export function comboSeeds(k: number, pools: readonly number[]): number[]; // i_1 = d_1; i_a = (d_a + i_{a-1}) mod p_a, d = mixed-radix digits of k
export function comboIndex(indices: readonly number[], pools: readonly number[]): number; // the inverse
```
- `areaSeedsFor`: on Shuffle, when every Salon area's pool is known from the result on show, it returns `comboSeeds((comboIndex(current, pools) + 1) % comboCount(pools), pools)`.
  - Areas with no pieces, or in Grid or Row, have pool 1.
  - Otherwise it falls back to today's per-area +1. That covers a reload, adjacent areas, or a changed assignment.
- `shuffleHints(overAreas)` shows `Layout ${k+1} of ${N}` instead of `SHUFFLE_STEPS_AREAS` when the combo count is known.

**Steps**
- [ ] Failing tests:
  ```ts
  expect([0,1,2,3,4,5].map((k) => comboSeeds(k, [3,2]))).toEqual([[0,0],[1,1],[2,0],[0,1],[1,0],[2,1]]);
  expect(comboCount([5,1,4])).toBe(20);
  for (let k = 0; k < 20; k++) expect(comboIndex(comboSeeds(k, [5,1,4]), [5,1,4])).toBe(k);
  expect(shuffleHints('wall', stored, shownWithAreas([[1,3],[1,2]]), never, true).layoutHint).toBe('Layout 2 of 6');
  ```
  Session test: three Shuffles on the example room give three different area-seed pairs.
- [ ] Run `pnpm vitest run --project web apps/web/src/doc/shuffleCombos.test.ts apps/web/src/doc/layoutMessages.test.ts`. Expect failures.
- [ ] Code as in the interfaces.
- [ ] Run `pnpm vitest run --project web`. Expect a pass. Test that changes: the `layoutMessages.test.ts` cases expecting `SHUFFLE_STEPS_AREAS` now expect the count; keep one case for the fallback.
- [ ] Commit: `Shuffle over layout areas steps through every combination, and counts them`

---

### Task 13: Final targets and documentation

**Files:** `exampleRoom.test.ts`, `docs/PLAN.md` (Salon section), new `docs/spikes/salon-arrange-quality.md` (harness numbers before and after, renders, the two revised targets with reasons).

**Steps**
- [ ] Set every target from the spec as an assertion, if not already. Run `pnpm vitest run` (all projects) and `pnpm typecheck`; expect a pass.
- [ ] Commit: `Pin the example-room targets for Salon and record the work in the plan and a spike note`

---

| Task | Model | Effort |
|---|---|---|
| T1 harness | sonnet | high |
| T2 canonical order | sonnet | medium |
| T3 centreline | opus | high |
| T4 low penalty | opus | high |
| T5 focal and gravity | opus | high |
| T6 lines | opus | high |
| T7 row and beside levels | opus | high |
| T8 banded past fixtures | opus | high |
| T9 fit | opus | high |
| T10 together | opus | high |
| T11 pool diversity | opus | high |
| T12 app combos | sonnet | high |
| T13 targets and docs | sonnet | medium |

### What I am least sure will work, and how the plan finds out early
1. **The composition centre counting the TV at full weight.** It may push small groups under the ceiling beside the TV, or fight the `relation` term. T3 ends with a render check of "right-of-door" at 6, 9 and 12 frames, with `FOCAL_PIECE_WEIGHT = 0.5` as the fallback. T7's harness target (within 3" in ≥ 60%) is where it shows numerically.
2. **≥ 8 distinct layouts in the beside-the-TV pool at 12 frames** (6 frames; it holds about 6 today). Beside plans have few truly different shapes. T1 prints per-area distinct counts. If they are still under 6 after T7 (more aligns and levels) and T8, T11's extension is the only lever left, and the target may have to be "≥ 8 at wall level" instead.
3. **The 18- and 24-frame low targets** rest on my capacity estimates. T1 prints need against the clear wall above 34" per area. If 1.5 or 4 is below that lower bound, T9 records the bound and moves the target before tuning further.
4. **Score rebalancing** (height 8, lines 4, low 4, together 6) may shift seed 0 on the eight fixture walls, whose tests are loose. Every engine task runs the full layout project and attaches renders (Review focus 1).
5. **Greedy may never make through-lines.** The `lines` term may only penalise greedy layouts without the packer producing deliberate lines, leaving the banded family as the only source. That is acceptable only if T8 really gets banded layouts into the pool, which is why T8's banded-share assertion comes before T11's diversity targets.

### Critical files for implementation
- /Users/nikwilliamson/Sites/gallery-wall/.claude/worktrees/visual-refresh/packages/layout/src/salon/score.ts
- /Users/nikwilliamson/Sites/gallery-wall/.claude/worktrees/visual-refresh/packages/layout/src/salon/cost.ts
- /Users/nikwilliamson/Sites/gallery-wall/.claude/worktrees/visual-refresh/packages/layout/src/salon/arrange.ts
- /Users/nikwilliamson/Sites/gallery-wall/.claude/worktrees/visual-refresh/packages/layout/src/salon/pool.ts
- /Users/nikwilliamson/Sites/gallery-wall/.claude/worktrees/visual-refresh/apps/web/src/store/layoutSession.ts

(The paths are in this worktree, but read them as main's versions via `git show main:<path>`; the working tree is mid-merge.)
