# One Look for the Wall: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Style, Layout, Size and Density become the wall's look, saved on the doc and followed by both Fill and Arrange. Arrange gains Mixed and Organic, which rearrange exactly the pieces on the wall in the fill's look, and every Layout gets a counted Shuffle.

**Architecture:** In the engine (`packages/layout`), a new `look/` folder holds the panel sharing that Fill-like layouts use (`share.ts`), a generic pool walk (`pool.ts`), and the Mixed and Organic arrangers. Grid and Row gain pools and, for Grid, panel sharing. In the app, the doc gains `look` (schema 8). A Look section in the inspector edits it, Arrange runs `look.layout`, and Fill reads the look instead of its own answers.

**Tech Stack:** TypeScript, React 19, zustand stores, zod schema, vitest, Playwright, pnpm monorepo.

**Spec:** `docs/superpowers/specs/2026-12-03-wall-look-arrange-design.md`

## Global Constraints

- Work in the current checkout. No worktree. **Leave every change uncommitted**: wherever a task would commit, it stops instead.
- After each task, run only the test files that cover it, plus `pnpm -s typecheck` and `pnpm -s lint` from the repo root. Run the full suites (`pnpm -s test`, then `cd apps/web && npx playwright test`) once, in Task 10.
- Lengths are sixteenths of an inch (`Sx`). Placements are on the quantum grid (default 2). Every engine success must pass `validatePlacements`.
- The engine stays pure and deterministic. The same pieces, wall and seed give the same layout in any input order: sort with `canonicalOrder` (`salon/canonical.ts`) first.
- Layout list, in order: Grid, Mixed, Organic, Row, Symmetric. Salon leaves the UI. A stored `salon` reads as `organic`.
- Density gaps: airy 6", balanced 4", packed 2" (`FILL_DENSITY_GAP`). No look gap is ever set under `constraints.minGap`.
- Schema goes 7 → 8.
- **Files gallery-wall-81 just changed** (`apps/web/src/doc/fillMix.ts`, `store/fillSession.ts`, `store/actions/fill.ts`, `app/fillSession.ts`, `doc/lookPresets.ts`) are touched only in Task 9, built on that session's versions. Never copy a whole file over shared code; use targeted edits. Other sessions may be working in this checkout: check `ListAgents` before editing shared files.

## Review Focus

1. **A wall with no movable pieces, or only locked ones,** in Mixed or Organic gives the existing "There are no unlocked pieces to arrange." message, not a crash or an empty commit. Test: Task 7.
2. **A piece too big for any panel but fitting the zone** (a 36×48 mirror between a door and a window) is still placed: sharing falls back to the whole region. Test: Task 1.
3. **An old wall whose zone, an area or a group stores `salon`** opens as `organic` and arranges. Test: Task 5.
4. **A typed gap under `constraints.minGap`** is raised to it, and the Gap field says so. Test: Task 6.
5. **A whole-wall Mixed run on a wall with layout areas** arranges each area in its own mode, or else the wall's Layout, and the hint still counts. Test: Task 7.

---

### Task 1: Panel sharing and the pool walk (engine)

**Files:**
- Create: `packages/layout/src/look/share.ts`
- Create: `packages/layout/src/look/pool.ts`
- Modify: `packages/layout/src/fill/pool.ts` (`rankPool` walks with `walkPool`)
- Test: `packages/layout/test/look.share.test.ts`, `packages/layout/test/look.pool.test.ts`

**Interfaces:**
- Produces:
  - `sharePieces(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, gap: Sx): Share`
  - `type Share = { readonly kind: 'one'; readonly region: Rect } | { readonly kind: 'spread'; readonly panels: readonly Rect[]; readonly shares: readonly (readonly LayoutItem[])[] }`
  - `walkPool<T>(ranked: readonly T[], moved: (from: T, to: T) => number, among?: number): T[]` (`among` defaults to `POOL_WALK_FROM = 4`; moved from `fill/pool.ts`)

- [ ] **Step 1: Write the failing tests**

  `look.share.test.ts`:
  - `'keeps a few pieces as one group in the largest clear panel'`: on the harness `window` wall (`FILL_WALLS`), 4 pieces of 16×20" give `kind: 'one'`, with `region` the largest panel `choosePanels` returns.
  - `'spreads pieces that need the whole wall over its panels, in proportion to clear area'`: the example room (`FILL_WALLS` `example-room`, plus its TV as a `piece` obstacle at `rect(2936, 462, 778, 446)`, clearance `sx(96)`) with 40 pieces of mixed sizes 8×10" to 24×30" gives `kind: 'spread'`. Every piece is in exactly one share. Each panel's share of piece area is within 15 points of its share of clear area, and every piece fits its panel at the gap.
  - `'sends a piece too large for every panel to the whole region'` (Review Focus 2): on the example room, a 36×48" piece that fits no panel but fits the zone ends up in a share whose panel is the whole zone. `sharePieces` never returns a piece unshared.
  - `'is the same for the same pieces in any order'`: the results for an array and for its reverse are deep-equal.

  `look.pool.test.ts`:
  - `'walks the best first, then the most-moved of the next four'`: for numbers `[10, 9, 8, 7, 6]` with `moved = (a, b) => Math.abs(a - b)`, `walkPool` gives `[10, 6, 9, 7, 8]`. Check the expected walk by hand: from 10, the best four left are 9, 8, 7, 6, and the farthest is 6; and so on.

- [ ] **Step 2: Run them to make sure they fail**

  Run: `cd packages/layout && npx vitest run test/look.share.test.ts test/look.pool.test.ts`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement `share.ts` and `pool.ts`; switch `rankPool` to `walkPool`**

  - Panels are `choosePanels(zone, obstacles, minSide, gap)`, with `minSide` the smallest piece's short side plus `2 * gap`.
  - "Holds them all" is a capacity test: the panel's area at least the sum over pieces of `(w + gap) * (h + gap)`, and the largest piece fits it.
  - When it doesn't, share greedily, largest piece first. Each piece goes to the panel with the most unclaimed clear area that it fits; a piece fitting none goes to a whole-zone share.
  - `rankPool`'s ordering moves into `walkPool` unchanged. `fill.pool.test.ts` must still pass.

- [ ] **Step 4: Run the tests to make sure they pass**

  Run: `cd packages/layout && npx vitest run test/look.share.test.ts test/look.pool.test.ts test/fill.pool.test.ts test/fill`
  Expected: PASS.

### Task 2: Arrange in Mixed (engine)

**Files:**
- Create: `packages/layout/src/look/mixed.ts`
- Create: `packages/layout/src/look/score.ts` (look scoring shared by Mixed, Organic and Grid's pool)
- Modify: `packages/layout/src/types.ts` (`LayoutMode` adds `'mixed' | 'organic'`; `LayoutOptions.spread?: boolean`), `packages/layout/src/distribute.ts` (dispatch `mixed`)
- Test: `packages/layout/test/look.mixed.test.ts`

**Interfaces:**
- Consumes: `sharePieces`, `walkPool` (Task 1).
- Produces:
  - `layoutMixed: LayoutFn`
  - `scoreLook(placed: readonly Rect[], gap: Sx, anchorY: Sx, region: Rect): number`, higher is better. Its terms are even gaps, few columns lining up through rows (`lines`, as `fill/score.ts`), twins in line, the largest piece near `anchorY`, and coverage of the region. Weights live in `look/tuning.ts`.
  - `LayoutOptions.spread`: share among panels (`sharePieces`) before laying out. Absent or false: one group in `zone`, as a selection run wants.

- [ ] **Step 1: Write the failing tests** (`look.mixed.test.ts`)

  The pieces are the 25 frames, 4 canvases and 2 mirrors a default fill places on the example room. Take them from `runFill(fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK))` with `look: 'mixed'` and `gap: sx(64)`, as `LayoutItem`s.
  - `'places every piece once, validly, with nothing added'`: `distribute(items, obstacles, zone, { mode: 'mixed', gap: sx(64), seed: 0, spread: true, anchorY: sx(928) })` is ok. Placement ids equal item ids, as a set, and `validatePlacements` gives no violations.
  - `'hangs on both sides of the door, as the fill did'`: some placements lie left of the door obstacle and some right of it.
  - `'reads as rows that do not line up'`: at least 3 distinct row heights, and `gridness` (`test/fillMetrics.ts`) under 0.5.
  - `'has a counted pool, and Shuffle moves most pieces'`: `variants.count >= 8`. Over seeds 0 to 6, consecutive results move at least half the pieces on average.
  - `'with spread off, keeps the pieces together in the zone'`: every placement is inside the zone, and the bounding box of the placements is under half the zone's width.

- [ ] **Step 2: Run to make sure it fails**

  Run: `cd packages/layout && npx vitest run test/look.mixed.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `layoutMixed`**

  Per region (one, or each panel of a spread):
  - Pick a row count k, from 2 to `ceil(sqrt(n)) + 2`. Partition the canonical-ordered pieces into k rows whose width sums are as even as possible (the linear-partition DP over a few seeded orders).
  - Order each row so neighbours differ in size and its joints miss the row below's joints by at least `gap`.
  - Close each row to the region's width by stretching its gaps up to `LOOSE_STRETCH.mixed`. Past that, centre the row and leave it short.
  - Rows stack at `gap`, each piece centred vertically in its row. The block centres across the region and on `anchorY` as far as the region allows.
  - Drop invalid candidates (`isValid` as `salon/arrange.ts`). Score with `scoreLook`, keep the 16 best distinct ones (look-alikes are dropped as `canonical.ts similarity` does), order them with `walkPool`, and pick `seed mod count`.
  - Failure follows `fit.ts`, as the other modes: never partial.

- [ ] **Step 4: Run to make sure it passes, and that the timing budget holds**

  Run: `cd packages/layout && npx vitest run test/look.mixed.test.ts test/fill.timing.test.ts`
  Expected: PASS. Also add a case to the timing test: a 60-piece Mixed run under the Salon budget it already pins.

### Task 3: Arrange in Organic (engine)

**Files:**
- Create: `packages/layout/src/look/organic.ts`
- Modify: `packages/layout/src/distribute.ts` (dispatch `organic`)
- Test: `packages/layout/test/look.organic.test.ts`

**Interfaces:**
- Consumes: `sharePieces`, `walkPool`, `scoreLook`, and `toPieces` from `salon/blocks.ts` (blocks of small frames).
- Produces: `layoutOrganic: LayoutFn`.

- [ ] **Step 1: Write the failing tests**

  Use the same pieces and assertions as Task 2's first, second and fourth tests, with `mode: 'organic'`. Then:
  - `'is not rows across the wall'`: no horizontal line through the gaps runs across more than 60% of any panel's placed width, and `gridness` is under 0.35.
  - `'puts the largest piece of a panel nearest its centre'`: in each panel, the largest piece's centre is the nearest of all its pieces to the panel's centre on the centerline.

- [ ] **Step 2: Run to make sure it fails**

  Run: `cd packages/layout && npx vitest run test/look.organic.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `layoutOrganic`**

  Per region:
  - The one or two largest pieces are anchors near the centre.
  - The rest go into blocks (`toPieces`: stacks and short rows) set beside and around the anchors in tiers, each tier's block joints staggered from the tier below.
  - Pool, walk and failure as in Task 2.

- [ ] **Step 4: Run to make sure it passes**

  Run: `cd packages/layout && npx vitest run test/look.organic.test.ts test/look.mixed.test.ts`
  Expected: PASS.

### Task 4: Grid by panel, and pools for Grid and Row (engine)

**Files:**
- Modify: `packages/layout/src/grid.ts`, `packages/layout/src/row.ts`
- Test: `packages/layout/test/look.grid.test.ts`, plus the existing grid and row tests

**Interfaces:**
- Consumes: `sharePieces`, `walkPool`, `scoreLook`.
- Produces: `layoutGrid` and `layoutRow` results carry `variants`. Grid honours `spread`.

- [ ] **Step 1: Write the failing tests** (`look.grid.test.ts`)
  - `'Grid with spread hangs on both sides of the door'`: on Task 2's pieces, Grid with `spread: true` places every piece validly, on both sides of the door.
  - `'Grid has a pool that varies which pieces share a row'`: `variants.count >= 4`, and seeds 0 and 1 differ in at least a quarter of the placements.
  - `'Row has a pool that varies the order'`: for 6 pieces, `variants.count >= 4`, and seeds 0 and 1 differ in left-to-right order.
  - `'seed 0 is today's layout'`: with `spread` absent, Grid and Row at seed 0 equal their current output on the existing tests' fixtures. The existing grid and row tests pass unchanged.

- [ ] **Step 2: Run to make sure it fails**

  Run: `cd packages/layout && npx vitest run test/look.grid.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - Grid's pool: today's choice first. Then other orderings of the pieces into cells (by height bands, by area, seeded shuffles), kept when valid and distinct, scored by `scoreLook`, walked.
  - Row's pool: today's order first, then seeded orders that alternate sizes.
  - Grid with `spread`: `sharePieces`, then today's grid per panel.

- [ ] **Step 4: Run to make sure it passes**

  Run: `cd packages/layout && npx vitest run test/look.grid.test.ts test/grid test/row`. Use the existing grid and row test file names (`ls test | grep -i -E "grid|row"`).
  Expected: PASS.

### Task 5: The wall's look on the doc (schema 8)

**Files:**
- Modify: `apps/web/src/doc/types.ts`, `apps/web/src/doc/schema.ts`, `apps/web/src/doc/migrations.ts`, `apps/web/src/doc/defaults.ts`
- Create: `apps/web/src/doc/look.ts`
- Test: `apps/web/src/doc/look.test.ts`, `apps/web/src/doc/migrations.test.ts` (add cases), `apps/web/src/doc/schema.test.ts`

**Interfaces:**
- Produces:
  - `type WallLayout = 'grid' | 'mixed' | 'organic' | 'row' | 'symmetric'`
  - `type WallDensity = 'airy' | 'balanced' | 'packed'`
  - `interface WallLook { styleId: LookId | null; layout: WallLayout; size: SizePreference; density: WallDensity | null; gap: Sx }`
  - `WallDoc.look: WallLook`, and `schemaVersion: 8`.
  - In `doc/look.ts`:
    - `densityGap(d: WallDensity): Sx`
    - `densityOf(gap: Sx): WallDensity | null`
    - `lookGap(look: WallLook, minGap: Sx): Sx` (never under `minGap`)
    - `DEFAULT_LOOK: WallLook = { styleId: null, layout: 'mixed', size: 'larger', density: 'balanced', gap: inches(4) }`
  - The doc's `LayoutMode` (zone, areas, groups) adds `'mixed' | 'organic'`. `'salon'` stays readable in the schema, and the 7 → 8 migration rewrites it to `'organic'`.

- [ ] **Step 1: Write the failing tests**
  - `migrations.test.ts`, `'7 → 8 adds the look from the last mode and the minimum gap'`:
    - `zone.lastMode: 'salon'` with `minGap: inches(2)` gives `look: { styleId: null, layout: 'organic', size: 'larger', density: 'packed', gap: inches(2) }`.
    - `lastMode: null` gives `layout: 'mixed'`.
    - A `minGap` of 3" gives `density: null, gap: inches(3)`.
  - `'7 → 8 rewrites salon in the zone, areas and groups to organic'` (Review Focus 3).
  - `look.test.ts`:
    - `densityGap('airy') === inches(6)`
    - `densityOf(inches(4)) === 'balanced'`
    - `densityOf(inches(3)) === null`
    - `lookGap({ ...DEFAULT_LOOK, gap: inches(1) }, inches(2)) === inches(2)`
  - `schema.test.ts`: a v8 doc with `look` parses. A v8 doc without `look` fails.

- [ ] **Step 2: Run to make sure they fail**

  Run: `cd apps/web && npx vitest run src/doc/look.test.ts src/doc/migrations.test.ts src/doc/schema.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the types, schema, migration step `{ from: 7, migrate: addWallLook }`, defaults, and `doc/look.ts`.** Set `CURRENT_SCHEMA_VERSION = 8`.

- [ ] **Step 4: Run the tests, and every doc test pinning a schema version**

  Run: `cd apps/web && npx vitest run src/doc src/persistence`
  Expected: PASS. Update every fixture that pins `schemaVersion: 7` to 8 with `look: DEFAULT_LOOK`.

### Task 6: Look actions

**Files:**
- Create: `apps/web/src/store/actions/look.ts`
- Test: `apps/web/src/store/actions/look.test.ts`

**Interfaces:**
- Consumes: `WallLook`, `densityGap`, `densityOf`, `lookGap` (Task 5). `presetOf` and `LOOK_PRESETS` from `doc/lookPresets.ts`, read only: their `layout`, `density` and `sizePreference` fields.
- Produces:
  - `setLook(store: DocStore, change: Partial<Omit<WallLook, 'gap' | 'density'>>): void`: one undo step.
  - `setDensity(store: DocStore, density: WallDensity): void`: sets `density` and `gap = lookGap(...)`.
  - `setLookGap(store: DocStore, gap: Sx): { gap: Sx; raised: boolean }`: sets `gap = max(gap, minGap)` and `density = densityOf(gap)`.
  - `chooseLookStyle(store: DocStore, id: LookId | null): void`: sets `styleId`, and with a preset its `layout`, `size` and `density` (and gap). `null` sets only `styleId`.
  - `lookEdited(look: WallLook): boolean`: a style is set and its layout, size or density differs from the preset.

- [ ] **Step 1: Write the failing tests**
  - `'setLook is one undo step'`: after `setLook(store, { layout: 'grid' })`, one `undo()` restores the look.
  - `'setDensity sets the gap'`: `setDensity(store, 'airy')` gives `gap === inches(6)`.
  - `'setLookGap raises a gap under the minimum, and says so'` (Review Focus 4): with `minGap` 2", `setLookGap(store, inches(1))` returns `{ gap: inches(2), raised: true }`, and `density` is `'packed'`.
  - `'chooseLookStyle sets the style's layout, size and density'`: `'minimal'` gives `layout: 'grid', size: 'medium', density: 'balanced'`.
  - `'lookEdited'`: true after `chooseLookStyle('minimal')` then `setLook({ layout: 'mixed' })`; false straight after `chooseLookStyle`.

- [ ] **Step 2: Run to make sure they fail**

  Run: `cd apps/web && npx vitest run src/store/actions/look.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement, committing through `commitDoc` as `store/actions/wall.ts` does.**

- [ ] **Step 4: Run to make sure they pass**

  Run: `cd apps/web && npx vitest run src/store/actions/look.test.ts`
  Expected: PASS.

### Task 7: Arrange follows the look

**Files:**
- Modify:
  - `apps/web/src/doc/toLayoutRequest.ts`: the region is `selectLayoutArea` for spread runs and `selectArrangeArea` otherwise. Set `spread: true` for whole-wall and area runs in grid, mixed and organic. Treat `salon` as `organic` in the `byId` test.
  - `apps/web/src/store/layoutSession.ts`: the gap comes from `lookGap(doc.look, doc.constraints.minGap)`, not `ui.layoutGap`. The pool size is read for any mode with `variants`.
  - `apps/web/src/doc/layoutMessages.ts`: `shuffleHints` takes the wall's layout. `shuffleMode` is `look.layout`. The hint counts for every mode with `variants`. `shuffleBlockedReason` blocks only for a pool of 1, with "These pieces have one layout in Grid.", with that mode's name.
  - `apps/web/src/doc/stairsLayout.ts`: `followsStairs` allows `row` and `organic`.
  - `apps/web/src/store/actions/onboarding.ts`: runs `'organic'`, not `'salon'`.
  - `apps/web/src/debug/Controls.tsx`: offers the five layouts.
- Test: `apps/web/src/doc/toLayoutRequest.test.ts`, `apps/web/src/store/layoutSession.test.ts`, `apps/web/src/doc/layoutMessages.test.ts`, `apps/web/src/doc/stairsLayout.test.ts`, `apps/web/src/store/actions/onboarding.test.ts`

**Interfaces:**
- Consumes: the engine modes (Tasks 2 to 4), `WallLook` and `lookGap` (Task 5).
- Produces: `runAutoLayout(session, ui, scope, mode, options)` is unchanged in signature. Callers pass `doc.look.layout` as `mode`, or the area's own mode.

- [ ] **Step 1: Write the failing tests**
  - `toLayoutRequest.test.ts`, `'a whole-wall Mixed run spreads, in the layout area, and a selection run does not'`.
  - `layoutSession.test.ts`:
    - `'arranges at the look's gap'`: `look.gap` 6" gives a request `gap` of `inches(6)`.
    - `'Mixed with nothing movable says there is nothing to arrange'` (Review Focus 1): `NOTHING_TO_ARRANGE`.
    - `'a whole-wall Mixed run over layout areas runs each area in its own mode, or the wall's layout'` (Review Focus 5).
  - `layoutMessages.test.ts`:
    - `'Shuffle follows the wall's layout and counts for Grid'`: with a Grid result of `variants { index: 1, count: 5 }`, the hint is "Layout 2 of 5" and `shuffleMode` is `'grid'`.
    - `'blocks Shuffle only for a pool of one'`.
  - `stairsLayout.test.ts`: Organic follows the stairs; Mixed does not.
  - `onboarding.test.ts`: the three `toBe('salon')` expectations become `'organic'`.

- [ ] **Step 2: Run to make sure they fail**

  Run: `cd apps/web && npx vitest run src/doc/toLayoutRequest.test.ts src/store/layoutSession.test.ts src/doc/layoutMessages.test.ts src/doc/stairsLayout.test.ts src/store/actions/onboarding.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the edits listed under Files.**

- [ ] **Step 4: Run to make sure they pass, with every layout test**

  Run: `cd apps/web && npx vitest run src/doc src/store`
  Expected: PASS.

### Task 8: The Look section, and Arrange's one button

**Files:**
- Create: `apps/web/src/panels/inspector/LookSection.tsx`
- Modify:
  - `apps/web/src/panels/inspector/AutoArrangeSection.tsx`: drop the four mode buttons, Gap and "Straight lines". Add one **Arrange** button running `doc.look.layout`, beside Shuffle. Show "Row lines up by" only while the layout is Row. Grid's different gaps stay, under Grid.
  - `apps/web/src/panels/inspector/LayoutRunStatus.tsx`: `LAYOUT_MODES` lists the five layouts.
  - `apps/web/src/panels/inspector/AreaInspector.tsx`: the area's own layout offers the five, plus "The wall's layout".
  - The inspector's wall view: put `LookSection` above Arrange automatically.
  - `apps/web/src/app/fillOptions.ts`: add `WALL_LAYOUTS` (the five, with help lines; Row and Symmetric say how Fill hangs them: "Fill hangs Row as one Mixed row, and Symmetric as Grid.").
  - `apps/web/src/panels/inspector/FillControls.tsx`: remove its Style, Size, Layout and Density rows (they move to the Look section).
- Test: `apps/web/e2e/look.spec.ts` (new), plus updates in `e2e/a11y.spec.ts` and every e2e spec that clicks the old mode buttons (`grep -l "name: 'Salon'\|name: 'Grid'\|name: 'Row'\|name: 'Symmetric'" apps/web/e2e/*.ts`)

**Interfaces:**
- Consumes: the look actions (Task 6), `WALL_LAYOUTS`, `SIZES`, `DENSITIES`, `STYLES`.
- Produces: `LookSection({ onChanged }: { onChanged: () => void })`. It calls `onChanged` after any look edit, so a run on show is redone (Task 9 wires Fill; this task wires Arrange).

- [ ] **Step 1: Write the failing e2e tests** (`look.spec.ts`)
  - `'the Look section sets the wall's layout, and Arrange follows it'`: on the example room with a few frames, pick Layout "Organic", press Arrange, and see the hint read "Layout 1 of N". Pick "Grid" and the arrangement on show is replaced (one undo returns to before the first Arrange).
  - `'Arrange's Shuffle counts in Grid'`.
  - `'Density sets the gap, and a typed gap under the minimum is raised'`.
  - `'the look is saved with the wall'`: reload, and the Look section shows the same answers.

- [ ] **Step 2: Run to make sure they fail**

  Run: `cd apps/web && npx playwright test e2e/look.spec.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement.** Use the inspector's existing patterns: `FieldRow` and `SELECT_CLASS` for Style, and stacked segmented rows (as `AnswerRow` in `FillControls.tsx`) for the others. Layout takes two rows: Grid, Mixed, Organic, then Row, Symmetric. The Size row's help line reads "Used by Fill the wall." When an arrangement is on show, `onChanged` re-runs Arrange in its place, as Shuffle replaces it.

- [ ] **Step 4: Run to make sure they pass, with the specs that touched the mode buttons and the accessibility audit**

  Run: `cd apps/web && npx playwright test e2e/look.spec.ts e2e/a11y.spec.ts <the grep's files>`
  Expected: PASS, and axe clean.

### Task 9: Fill reads the wall's look

**gallery-wall-81 finished its fill change on 2026-12-03, so these files are free. Re-read every file below before editing it: `chooseOtherPieces` now takes an optional `source`, `OtherPiece` carries `entry?`, `store/fillSession.ts` has a `loadWallObjects` dep, and `store/actions/fill.ts` makes catalogue objects. Keep all of that.**

**Files:**
- Modify:
  - `apps/web/src/doc/toFillRequest.ts`: `FillAnswers` drops `look`, `sizePreference`, `density` and `styleId`. `buildFillRequest` reads `doc.look`: Row becomes `look: 'mixed'` with `maxRows: 1`, Symmetric becomes `'grid'`. The gap is `fillGap(lookGap(doc.look, minGap), density ?? densityOf(gap) ?? 'balanced')`. For an area scope whose area has its own `layoutMode`, that mode is the layout (design call 4).
  - `apps/web/src/store/fillPrefs.ts`: v4 drops the four fields. On reading a v3 prefs record, return its four fields as `adopt: Partial<WallLook>` too.
  - `apps/web/src/doc/lookPresets.ts`: `presetAnswers` sets only Fill's answers (contents, colours, mirrors, objects). `isEdited` compares those plus `lookEdited` of the wall's look. `engineExtras` takes the look's style and layout.
  - `apps/web/src/store/fillSession.ts`: the object source's look is `doc.look.styleId`, where it was `presetOf(answers.styleId)?.id`. The `refill` option stays.
  - `apps/web/src/app/FillSetupDialog.tsx`: the Style, Size, Layout and Density questions write the wall's look through the Task 6 actions, and the wizard's own answers keep the rest. On open, if `readFillPrefs` returned `adopt` and the doc's look is still the migration's, apply it with `setLook` once.
  - `apps/web/src/panels/inspector/LookSection.tsx` wiring: `onChanged` refills when a fill is on show (`fillSession.run(scope, { refill: true })`).
  - `apps/web/src/doc/fillMessages.ts`: `describeFillAnswers` takes the look.
- Test: `src/doc/toFillRequest.test.ts`, `src/store/fillPrefs.test.ts`, `src/doc/lookPresets.test.ts`, `src/store/fillSession.test.ts`, `src/doc/fillMessages.test.ts`, `e2e/fill.spec.ts`

**Interfaces:**
- Consumes: `WallLook`, `lookGap`, `densityOf` (Task 5), the look actions (Task 6), `LookSection` (Task 8).
- Produces: none for later tasks.

- [ ] **Step 1: Write the failing tests**
  - `toFillRequest.test.ts`:
    - `'reads the wall's look: Row fills one Mixed row, Symmetric fills as Grid'`
    - `'the gap is the look's, never under the density's floor'`
    - `'an area with its own layout fills in that layout'`
  - `fillPrefs.test.ts`: `'a v3 record gives its style, size, layout and density to adopt'`.
  - `lookPresets.test.ts`: `presetAnswers` no longer sets layout, size or density; it does set mirrors and objects (keep gallery-wall-81's test).
  - `fill.spec.ts`:
    - `'changing the Look's layout refills the fill on show'`: the existing sidebar-answers test, moved to the Look section.
    - `'the wizard's Layout question changes the wall's Look'`.

- [ ] **Step 2: Run to make sure they fail**

  Run: `cd apps/web && npx vitest run src/doc/toFillRequest.test.ts src/store/fillPrefs.test.ts src/doc/lookPresets.test.ts src/store/fillSession.test.ts src/doc/fillMessages.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the edits listed under Files.**

- [ ] **Step 4: Run to make sure they pass, with the fill e2e**

  Run: `cd apps/web && npx vitest run src/doc src/store src/app && npx playwright test e2e/fill.spec.ts e2e/look.spec.ts`
  Expected: PASS.

### Task 10: The owner's case end to end, and the full suites

**Files:**
- Modify: `apps/web/e2e/look.spec.ts`
- Test: everything

- [ ] **Step 1: Write the acceptance test**

  `'fill, delete three frames, add two frames and an object, then Arrange's Shuffle rearranges exactly those pieces in the fill's look'`:
  - Fill the example room at the defaults.
  - Delete three added frames. Add two frames from the Library and one object.
  - Press Arrange's Shuffle.
  - Expect:
    - the same piece ids as before Shuffle, each placed once;
    - nothing added or removed;
    - no overlaps;
    - the TV and any locked piece unmoved;
    - pieces on both sides of the door;
    - the hint reads "Layout N of M", with M ≥ 8;
    - a second Shuffle moves at least half the pieces.

- [ ] **Step 2: Run it**

  Run: `cd apps/web && npx playwright test e2e/look.spec.ts`
  Expected: PASS. If it fails, fix in the owning task's files.

- [ ] **Step 3: Run the full suites once**

  Run, from the repo root: `pnpm -s typecheck && pnpm -s lint && pnpm -s test`. Then `cd apps/web && npx playwright test`.
  Expected: all pass. Report any failure with its output; don't skip it.
