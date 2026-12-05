# Stair Walls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a person add stairs to a wall as a wall feature, keep frames off them, and have auto-arrange climb with the flight.

**Architecture:** A new `stairs` member of geometry's `Fixture` union, described by two pure functions (`stairProfile`, `pitchLine`) that feed a stepped keep-out. A climbing run is built flat: the doc layer maps the request into a frame where the nosing line is flat (`doc/stairsLayout.ts`). The engine runs unchanged, then a generic post-pass in the layout package (`tilt.ts`) lifts each placement by a piecewise-linear lift profile and repairs gaps against the real obstacles. The worker runs that post-pass and steps through seeds when a variant fails repair.

**Tech Stack:** TypeScript, React, zod, immer, Vitest (+ fast-check), Playwright. pnpm workspace: `packages/geometry`, `packages/layout`, `apps/web`.

**Spec:** `docs/superpowers/specs/2026-12-03-stair-walls-design.md`

**Where it runs (owner's call):** in the current checkout, no worktree or branch switch. The tree holds the owner's uncommitted work, some in files these tasks touch (`schema.ts`, `types.ts`, `limits.ts`), so **skip every Commit step**: leave all changes uncommitted, and never revert, stash or reformat the owner's existing edits.

**Execution:** one subagent per task, with the model and effort matched to the work:

| Task | Model | Effort |
| --- | --- | --- |
| 1 Stairs geometry | opus | high |
| 2 Tilt post-pass | opus | high |
| 3 Flatten request | opus | high |
| 4 Spike | sonnet | medium |
| 5 Doc, schema, commands | sonnet | medium |
| 6 Worker and session | opus | medium |
| 7 Canvas and inspector | sonnet | medium |
| 8 E2E and full run | sonnet | medium |

Keep tests few and high-value: the cases listed in each task, not one test per detail.

## Global Constraints

- Walls without stairs: byte-identical layout requests and results. Every existing test and snapshot passes unchanged.
- Units are sixteenths (`Sx`); build values with `inches()` from `@salon/geometry`. Placements land on `LAYOUT_QUANTUM`.
- Stairs defaults: rises right, x = ⅓ wall width (snapped to `POSITION_QUANTUM`), baseHeight 0, riser 7½", tread 10", nosing 1", 13 steps, no landings, skirt 9¼", rail 34".
- Limits: riser 4"–9", tread 7"–16", nosing 0–2", steps 1–40, landing depth ≥ tread depth, skirt 2"–16", rail 28"–42"; `baseHeight + steps × riser ≤ wall height − 12"`.
- At most one stairs fixture per wall.
- Stairs keep-out: obstacle kind `'trim'`, clearance `edgeMargin`, ids `stairs:<fixtureId>:<n>`.
- Canvas SVG styling via `theme.ts` attributes only, no CSS classes (PLAN §5).
- Climbing applies only to **row and salon** modes, in whole-wall runs with no usable layout areas and in selected-pieces runs, when `zone.followStairs !== false`. Grid and symmetric stay level (owner, after the spike). Fill, area, group and shelf runs stay flat.
- Schema `schemaVersion` 5 → 6, identity migration.
- Per the owner's standing preference: run only the test files a step names; run the full suites once, in the last task.

## Review Focus

1. **Stairs running off the wall edge** (x near the right edge, or rising left from near x = 0): the profile, keep-out and lift must clip to the wall width without throwing or making zero-width obstacles. Pinned in Task 1.
2. **A wall too short for any climb** (the lift cap is 0, or the band above the stairs is shorter than the smallest piece): the run must fail with the stairs message and leave the doc unchanged, never commit pieces into the no-zone. Pinned in Tasks 3 and 6.
3. **Pieces that stay put** (locked, or outside the selection) on a stairs wall: they're obstacles in both frames, and the repair must never move them. Pinned in Task 2.
4. **Editing the stairs after arranging** (more steps, or a rail added): existing pieces now in the no-zone get the collision warning. Nothing moves them automatically. Pinned in Task 5.
5. **Loading a v6 stairs wall in an old build, and a v5 wall in this build:** the old build refuses it with "saved by a newer version"; a v5 wall loads unchanged with no stairs. Pinned in Task 5.

---

### Task 1: Stairs geometry and keep-out

**Files:**
- Modify: `packages/geometry/src/wall.ts` (add `StairsFixture`, extend `Fixture`)
- Create: `packages/geometry/src/stairs.ts`, `packages/geometry/src/stairs.test.ts`
- Modify: `packages/geometry/src/keepout.ts` (`fixtureRect`, `keepOuts`), `packages/geometry/src/keepout.test.ts`
- Modify: `packages/geometry/src/index.ts` (export)

**Interfaces:**
- Produces:
  - `StairsFixture` exactly as in the spec's Data section (`type: 'stairs'`, `rises`, `x`, `baseHeight`, `riserHeight`, `treadDepth`, `nosing`, `steps`, `landings`, `skirt`, `rail`).
  - `stairProfile(f: StairsFixture, wallWidth: Sx): Pt[]`: the stepped outline from the lower floor at the wall edge behind the flight to the upper floor at the far wall edge, clipped to `0..wallWidth`.
  - `pitchLine(f: StairsFixture, wallWidth: Sx): Pt[]`: the nosing line's vertices (lower floor, each tread's front edge, landing ends, upper floor), sorted by x, clipped to `0..wallWidth`.
  - `heightOn(line: readonly Pt[], x: number): number`: piecewise-linear interpolation, flat beyond the ends.
  - `stairsBandAbove(f: StairsFixture): Sx`: `max(skirt?.height ?? 0, rail?.height ?? 0)`.
  - `stairsSpan(f: StairsFixture, wallWidth: Sx): { x0: Sx; x1: Sx }`: first riser to last riser, clipped.
  - `stairsTopHeight(f): Sx` = `baseHeight + steps × riserHeight`.
  - `stairsObstacles(f, wallWidth, clearance): Obstacle[]`: one rect per tread, landing, lower-floor and upper-floor column, from y 0 to the highest of tread top and `heightOn(pitchLine) + stairsBandAbove` in the column.
  - `fixtureRect(stairs)`: the bounding box of `stairsObstacles` (used by halos, the off-wall check and selection).

- [ ] **Step 1: Write failing tests** in `stairs.test.ts`. Fixture `f13`: rises right, x 40", base 0, 13 × 7½/10, nosing 1", no landings, skirt 9¼", rail null, on a 200" wall.
  - `pitchLine(f13, 200")` starts `{x:0,y:0}`, contains `{x: 40", y: 7½"}` (first nosing at the first riser's top), ends `{x: 200", y: 97½"}`, and every segment between consecutive tread vertices has slope 7.5/10.
  - with `landings: [{afterStep: 6, depth: 36"}]`, `heightOn` is constant at 45" across the 36" landing.
  - `rises: 'left'` mirrors: `heightOn(pitchLine(fLeft), w − x) === heightOn(pitchLine(fRight), x)` for x on a 1" grid (fast-check).
  - `stairsObstacles(f13, 200", inches(3))` has every rect inside `0..200"` with w > 0; the column over tread 5 has top ≥ 5 × 7½" + 9¼"; ids are `stairs:<id>:0..n`.
  - Review Focus 1: `x = 190"` on a 200" wall gives one or two clipped columns and no zero-width rect; `rises: 'left'` with `x = 5"` likewise.
- [ ] **Step 2: Run** `pnpm vitest run packages/geometry/src/stairs.test.ts` and confirm it fails (module missing).
- [ ] **Step 3: Implement** `stairs.ts` and the type in `wall.ts`. Build for `rises: 'right'`, then mirror x about `wallWidth` for `'left'`. Landings are flat runs inserted after riser `afterStep`.
- [ ] **Step 4: Extend `keepOuts`**: a stairs fixture contributes `stairsObstacles(f, wall.width, c.edgeMargin)` in place of the single fixture obstacle, still at the fixture's input position. `fixtureRect` gets a `'stairs'` case. Add a `keepout.test.ts` case: a wall with `f13` gets n stair obstacles of kind `'trim'` and no `opening` obstacle for it.
- [ ] **Step 5: Run** `pnpm vitest run packages/geometry/src/stairs.test.ts packages/geometry/src/keepout.test.ts` and confirm both pass. Run `pnpm -r typecheck` and expect errors only in apps/web's exhaustive fixture switches. Those are fixed in Task 5, so leave them for now and list them in the commit body.
- [ ] **Step 6: Commit** `feat(geometry): stairs fixture, nosing line and stepped keep-out`.

### Task 2: Tilt post-pass in the layout package

**Files:**
- Create: `packages/layout/src/tilt.ts`, `packages/layout/src/tilt.test.ts`
- Modify: `packages/layout/src/types.ts` (`LayoutFailure.reason` gains `'stairs'`), `packages/layout/src/index.ts`

**Interfaces:**
- Produces:
  - `type LiftProfile = ReadonlyArray<readonly [x: number, lift: number]>` (sorted by x; plain data, survives structured clone).
  - `interface TiltSpec { readonly profile: LiftProfile; readonly obstacles: readonly Obstacle[]; readonly zone: Rect; readonly gap: Sx; readonly quantum: Sx }`: the real-frame check.
  - `liftAt(profile: LiftProfile, x: number): number`.
  - `applyTilt(items: readonly LayoutItem[], flat: readonly Placement[], tilt: TiltSpec): Placement[] | null`.

- [ ] **Step 1: Write failing tests** in `tilt.test.ts`:
  - `liftAt([[0,0],[100,75]], 40) === 30`; flat beyond both ends.
  - Two side-by-side 20×20 pieces at flat y 50, centres at x 30 and x 70, profile slope 0.75: lifted y are `50 + round(22.5)` and `50 + round(52.5)` on the quantum, and pass `validatePlacements`.
  - Two stacked pieces, a 40-wide one below and a 10-wide one above, with offset centres so the raw lift closes their gap to below `gap`: the result restores exactly `gap` by raising the upper piece, with x unchanged for both.
  - Review Focus 3: a staying piece in `tilt.obstacles` directly above the upper piece blocks the raise. The repair lowers the lower piece instead, or returns `null` when that hits the zone bottom. The obstacle itself never appears in the output.
  - Every non-null result has `validatePlacements(items, out, tilt.obstacles, tilt.zone, tilt.gap)` empty (fast-check over random small layouts and slopes 0–0.9).
- [ ] **Step 2: Run** `pnpm vitest run packages/layout/src/tilt.test.ts` and confirm it fails.
- [ ] **Step 3: Implement `applyTilt`.** The repair algorithm isn't determined by the tests, so here it is:
  ```
  lifted = flat.map(p => ({...p, y: snap(p.y + liftAt(profile, p.x + w/2))}))
  order pieces by lifted bottom y, ascending
  for each piece P in order:
    for each already-settled piece Q that P now violates (gap, x-ranges overlapping within gap):
      need = Q.top + gap − P.y
      if raising P by need keeps P inside zone and clear of obstacles: raise P
      else if lowering Q by need keeps Q valid against zone, obstacles and its own settled neighbours: lower Q
      else return null
  return validatePlacements(...) is empty ? lifted : null
  ```
  Snap each move up to the quantum.
- [ ] **Step 4: Run** the test file again and confirm it passes.
- [ ] **Step 5: Commit** `feat(layout): tilt post-pass that lifts a flat layout along a profile and repairs gaps`.

### Task 3: Flatten a layout request for a stairs wall

**Files:**
- Create: `apps/web/src/doc/stairsLayout.ts`, `apps/web/src/doc/stairsLayout.test.ts`
- Modify: `apps/web/src/doc/toLayoutRequest.ts` (`BuiltLayoutRequest.tilt?`, call at the end of `buildLayoutRequest`)

**Interfaces:**
- Consumes: Task 1's `pitchLine`, `heightOn`, `stairsBandAbove`, `stairsSpan`; Task 2's `LiftProfile`, `TiltSpec`.
- Produces:
  - `stairsOf(doc: WallDoc): StairsFixture | null`.
  - `followsStairs(doc: WallDoc, scope: LayoutScope, usableAreaCount: number): boolean`: true when there are stairs, `doc.zone.followStairs !== false`, and the scope is `wall` with 0 usable areas, or `items`.
  - `liftProfile(doc: WallDoc, stairs: StairsFixture): LiftProfile`: `pitchLine − baseHeight`, capped at `maxLift` as defined in the spec ("The lift is capped"). Empty list if `maxLift ≤ 0`.
  - `flattenRequest(doc: WallDoc, request: BuiltLayoutRequest & { ok: true }): BuiltLayoutRequest`: returns the request in the flat frame with `tilt: TiltSpec` holding the real obstacles, zone and `minItemGap`.
  - `BuiltLayoutRequest` gains `readonly tilt?: TiltSpec`.

- [ ] **Step 1: Write failing tests** in `stairsLayout.test.ts`. Start from `createSampleDoc()`, set the wall to 200" × 216", and add `f13` (from Task 1) to its fixtures.
  - `followsStairs` is false for a doc without stairs, for `followStairs: false`, for an area or group scope, and for a wall scope with one usable area. It's true for wall and items scopes.
  - `liftProfile` on the 216" wall is uncapped (last lift 97½"). On a 144" wall it's capped: its maximum equals the cap from the spec formula, and `heightOn` stays continuous.
  - `flattenRequest`: `opts.anchorY === baseHeight + centerlineHeight`. No obstacle id starts with `stairs:` without its flat top at `baseHeight + band` (± quantum) inside the flight span. A door at x 0–36" maps unchanged (lift 0 there). The zone is centred on the midpoint of `stairsSpan`, narrowed symmetrically as needed to stay inside the real zone (this replaces the spec's optional `anchorX`, so the engine is unchanged). Stepped `'void'` obstacles cap the flat zone top at `zoneTop − lift(column)`.
  - `buildLayoutRequest` on the sample doc without stairs deep-equals today's result, with no `tilt` key (Global Constraint).
  - Review Focus 2: on a 110" wall with `f13` there's no usable band, and `buildLayoutRequest` returns `{ ok: false, reason: 'stairs-no-room' }`. Add that reason to `LayoutRequestResult`.
- [ ] **Step 2: Run** `pnpm vitest run apps/web/src/doc/stairsLayout.test.ts` and confirm it fails.
- [ ] **Step 3: Implement.** Map non-stairs obstacles conservatively: `y′0 = y − max lift over x0..x1`, `y′1 = y + h − min lift over x0..x1`. Replace the stairs' own obstacles by evaluating `pitch + band − lift` at every vertex of either line inside each column, taking the max as the column top. `buildLayoutRequest` calls `flattenRequest` as its last step when `followsStairs` is true.
- [ ] **Step 4: Run** `pnpm vitest run apps/web/src/doc/stairsLayout.test.ts apps/web/src/doc/toLayoutRequest.test.ts` and confirm both pass.
- [ ] **Step 5: Commit** `feat(doc): flatten a layout request along the stairs`.

### Task 4: Spike gate (throwaway, owner decides)

**Files:** none committed. A script under the session scratchpad.

- [ ] **Step 1:** Write a Vitest-run or `tsx` script that builds the spec's two walls, 216" and 144" tall, each with 8–12 typical frames. For each of grid, row, salon and symmetric and seeds 0–15, it runs `buildLayoutRequest` → `distribute` → `applyTilt` and writes one HTML file of SVG thumbnails with pass/fail per seed. Use the existing `debug/WallView` drawing logic if it's easy to import, otherwise plain rects.
- [ ] **Step 2: Check the bar:** at least 14 of 16 salon seeds pass on both walls, and grid, row and symmetric pass every seed.
- [ ] **Step 3:** Send the HTML to the owner. **Stop until they say salon looks right.** If the bar is missed, report which modes fail and why, and don't continue to Task 5. The spec's fallback is to revisit approach B for salon only.

### Task 5: Doc model, schema v6 and stairs editing commands

**Files:**
- Modify: `apps/web/src/doc/types.ts` (`schemaVersion: 6`; `LayoutZone.followStairs?: boolean`), `schema.ts` (stairs member, `FIXTURE_TYPES`, literal 6, `followStairs` optional), `migrations.ts` (`{ from: 5, migrate: (raw) => raw }` + doc comment), `defaults.ts`, `limits.ts` (stairs ranges as named constants), `validate.ts`
- Modify: `presets.ts` (`WallFeatureId` gains `'stairs'`; `STAIRS_DEFAULTS`; `createStairs(x, overrides)`; entry in `WALL_FEATURES` named "Stairs"), `fixtures.ts` (every `switch (f.type)`: `fixtureBody` = `fixtureRect`, `withOrigin` moves `x` only, `createWallFeature('stairs')`), `offWall.ts`, `suggestAreas.ts` if it switches on type
- Modify: `apps/web/src/store/actions/fixtures.ts` (`addWallFeature` refuses a second stairs with reason copy "This wall already has stairs.")
- Test: `toFillRequest.test.ts`, `schema.test.ts`, `migrations` tests (wherever v4 → v5 is tested), `fixtures.test.ts`, `store/actions/fixtures` test, `collisions.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `createStairs(x: Sx, overrides?: Partial<Omit<StairsFixture, 'type'>>): StairsFixture`; `STAIRS_LIMITS` (the ranges above); `clampStairs(f: StairsFixture, wallHeight: Sx): StairsFixture`.

- [ ] **Step 1: Write failing tests:**
  - A v6 doc with `f13` round-trips through `serialize`/parse.
  - Review Focus 5: a v5 doc migrates to v6 deep-equal except for the version number. A doc with `schemaVersion: 7` is refused with the existing "saved by a newer version" message.
  - `addWallFeature(store, ui, 'stairs')` adds stairs at x ⅓ width with the defaults. A second call returns null, leaves the doc unchanged and surfaces "This wall already has stairs."
  - `clampStairs` clamps each field to `STAIRS_LIMITS`, and reduces `steps` until `stairsTopHeight ≤ wallHeight − 12"`.
  - Fill on a stairs wall (`toFillRequest.test.ts`): the request's obstacles include every `stairs:<id>:n` keep-out, and there's no `tilt`.
  - Review Focus 4: a frame at y 20" over tread 3 has a collision warning, and raising `steps` or adding a rail on a stairs wall shows new warnings without moving any piece.
- [ ] **Step 2: Run** the named test files and confirm they fail.
- [ ] **Step 3: Implement.** Then run `pnpm -r typecheck` and fix every exhaustive-switch error Task 1 left behind.
- [ ] **Step 4: Run** the named test files plus `pnpm -r typecheck` and confirm both pass.
- [ ] **Step 5: Commit** `feat(doc): stairs wall feature, schema v6`.

### Task 6: Run climbing layouts through the worker and session

**Files:**
- Modify: `apps/web/src/worker/protocol.ts` (`ZoneJob.tilt?: TiltSpec`), `handleRequest.ts`, `handleRequest` test
- Modify: `apps/web/src/store/layoutSession.ts` (pass `request.tilt` into the job; validate the result against `tilt.obstacles`/`tilt.zone`/`tilt.gap` when present; message for `'stairs'` and `'stairs-no-room'`), `layoutSession` test
- Modify: `apps/web/src/panels/inspector/AutoArrangeSection.tsx` (Follow the stairs switch), `apps/web/src/store/actions/` wherever zone settings are set (`setFollowStairs(store, on: boolean)`)

**Interfaces:**
- Consumes: Task 2 `applyTilt`, `TiltSpec`; Task 3 `BuiltLayoutRequest.tilt`.
- Produces: `setFollowStairs(store: DocStore, on: boolean): void`.

- [ ] **Step 0 (already done before this task, by the Task 3 follow-up):** `followsStairs` takes the mode; only row and salon climb.
- [ ] **Step 1: Write failing tests:**
  - `handleRequest` with a `tilt` job and a stub engine whose seed-0 result fails `applyTilt` but seed-1 passes returns seed 1's tilted placements with `variants.index === 1`. A stub where every seed fails returns `{ ok: false, reason: 'stairs', ... }` with empty suggestion fields. A grid stub with no `variants` is tried once.
  - The session commits a climbing salon run on the 216" stairs doc in one undo step. Every committed piece's bottom is above `heightOn(pitchLine) + band` under it.
  - Review Focus 2: on the 144" wall with 20 large frames the run reports the stairs message, "There isn't enough room above the stairs for these pieces.", and the doc is unchanged.
  - The switch appears only when the wall has stairs. Turning it off makes the next run's request have no `tilt`.
- [ ] **Step 2: Run** the named test files and confirm they fail.
- [ ] **Step 3: Implement.** The worker loop tries `seed, seed+1, …` up to `variants.count` (once without variants). "Layout N of M" keeps the engine's `count` as M; failing variants are skipped, not removed from the count (plan-level simplification of the spec's "counts only passing").
- [ ] **Step 4: Run** the named test files and confirm they pass.
- [ ] **Step 5: Commit** `feat: auto-arrange climbs with the stairs`.

### Task 7: Draw and edit the stairs

**Files:**
- Modify: `apps/web/src/canvas/layers/FixturesLayer.tsx` (a `Stairs` renderer), `apps/web/src/canvas/theme.ts` (stairs fill/stroke tokens)
- Modify: `apps/web/src/canvas/layers/CenterlineLayer.tsx` (optional `liftProfile` prop: a polyline at `centerline + lift(x)`), and its caller
- Create: `apps/web/src/panels/inspector/StairsFields.tsx`; Modify: `FixtureInspector.tsx` (kind name "Stairs", render `StairsFields`)
- Modify: `apps/web/src/panels/library/WallFeatures.tsx` (stairs tile; disabled with the reason when one exists)
- Test: an RTL test beside `FixtureInspector`, and the existing layer tests pattern (`RoomLayer.test.tsx`)

**Interfaces:**
- Consumes: Task 1 `stairProfile`, `pitchLine`; Task 3 `liftProfile`, `followsStairs`; Task 5 `createStairs`, `clampStairs`, `updateFixture`.

- [ ] **Step 1: Write failing tests:**
  - FixturesLayer renders `data-type="stairs"` with a `<path>` whose points match `stairProfile`, one nosing mark per tread, a skirt band when set, and a rail `<polyline>` only when `rail` isn't null.
  - The centreline renders a `polyline` (not a `line`) when given a profile.
  - `StairsFields`: changing steps from 13 to 15 calls `updateFixture` once with `steps: 15`. Typing riser 12" clamps to 9". The rail toggle off sets `rail: null`, and back on restores 34". Adding a landing defaults to `afterStep = floor(steps/2)` and depth = tread depth.
- [ ] **Step 2: Run** the named test files and confirm they fail.
- [ ] **Step 3: Implement**, following `FixtureFields.tsx` for fields and units. Dragging moves `x` only (from `withOrigin`, Task 5).
- [ ] **Step 4: Run** the named test files and confirm they pass.
- [ ] **Step 5: Commit** `feat(ui): draw stairs and edit them in the inspector`.

### Task 8: End-to-end and full verification

**Files:**
- Create: `apps/web/e2e/stairs.spec.ts`

- [ ] **Step 1: Write** `stairs.spec.ts`:
  - Add Stairs from Wall features. Set steps 14 and add a landing after 7. Add 10 frames. Arrange in each of grid, row, salon and symmetric. After each run: no collision warnings, and every frame's bottom is above the drawn nosing line plus skirt. Grid and symmetric frames share level rows (equal bottoms within a row); row and salon frames rise left to right with the stairs.
  - Turn Follow the stairs off and arrange: the run succeeds and frames still avoid the stairs.
  - The Stairs tile is disabled once stairs exist.
- [ ] **Step 2: Run** `pnpm --filter @salon/web e2e e2e/stairs.spec.ts` and confirm it passes.
- [ ] **Step 3: Run the full suites once:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e`. Everything should pass with no snapshot updates (Global Constraint: walls without stairs unchanged).
- [ ] **Step 4: Commit** `test(e2e): stair walls journey`.
