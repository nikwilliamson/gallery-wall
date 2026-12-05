# UX Restructure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn setup into a guided, docked seven-step flow with eight prebuilt rooms, quiet the planner to a library on the left and one selection-driven panel on the right, flatten the header, and give owned pieces a "My frames" list.

**Architecture:** Grow the existing mode machine in `wallEdit/wallEditStore.ts` (planning / edit / onboarding) so its steps are the seven setup steps and "edit" means one step open alone. Each step is a self-contained body component rendered by one frame component. The doc gains `setup` (schema 9) and `unplaced` (schema 10). Everything else is moving existing controls between panels.

**Tech Stack:** React 19, TypeScript, zustand (vanilla stores), immer, zod, Tailwind 4, Radix/shadcn components in `@/components/ui`, pnpm workspace. All paths below are under `apps/web/src/` unless they start with `docs/` or `packages/`.

**Spec:** `docs/superpowers/specs/2026-12-04-ux-restructure-design.md`. Read it before any task; this plan does not repeat its reasoning or its sidebar sketch.

## Global Constraints

- **No tests.** Do not write, update for behaviour, or run unit or e2e tests (`vitest`, `playwright`). The owner tests everything in one pass later.
  - A test file that stops **compiling** because of your change gets the smallest edit that compiles (delete it if its module is deleted; otherwise wrap the broken block in `describe.skip` and leave the body). Never make it pass, never run it.
  - Every test file you delete, skip, or know to be behaviourally stale goes on the list in `docs/superpowers/plans/2026-12-04-ux-restructure-stale-tests.md` (path, one line on why).
- **Checks for every task:** from the repo root, `pnpm typecheck` and `pnpm lint`. Compare against the baseline from Task 0: no new errors. At the end of each stage also `pnpm build`, and look at the change in the browser (`pnpm --filter @salon/web dev`).
- **Shared checkout.** ~235 uncommitted files from four other sessions are in this tree. Targeted edits only; never replace, `cp` over, `git checkout`, `git stash` or `git restore` a file. Do not commit. Before editing a file, if its mtime is under ten minutes old and you did not touch it, stop and report.
- **Preserve:** the Look section and one-button Arrange in `panels/inspector/AutoArrangeSection.tsx`; its "Follow the stairs" `CheckField` (label exactly `Follow the stairs`, shown only when `followStairsSwitch(doc) !== null`); `ObjectThumb` thumbnails for objects wherever objects are listed; everything in `app/FillSetupDialog.tsx` and `panels/library/{CatalogFilters,ProductBrowser,ProductList}.tsx` except what a task names.
- **Scan import is untouched:** `addScannedFrames` keeps placing frames on the wall, owned.
- **Copy rules** (spec, "Copy"): the person's words, one idea per line, name the consequence, verb buttons, no filler, no exclamation marks. British spelling, as the existing strings ("colour", "centre").
- **Conventions:** every doc change is a store action in `store/actions/`; panel state lives in `wallEditStore` / `uiStore`, never the doc; no layout-engine calls anywhere in this plan; comments in the existing voice (what and why, plain sentences).
- Keep existing `data-testid`, `data-part`, `aria-label` values on anything that moves, unless a task says otherwise.

## Review Focus

No task has tests, so each line is a browser check owned by the task named.

1. **A wall saved before this change** (schema 8) opens as set up, with an empty My frames apart from pieces already marked owned, and saves as schema 10. (Tasks 9, 13)
2. **Reload mid-onboarding** returns to onboarding with the wall intact, never to a planner with no Fill button. (Task 9)
3. **Undo across steps:** a size edit in step 1 undoes in step 1; a feature edit undoes in step 2; an area edit undoes in step 2 and in planning; no tooltip mentions "Edit wall". (Task 8)
4. **Keyboard only:** with Layers gone, every piece and area can be reached, named by a screen reader, moved and deleted from the canvas. (Task 3)
5. **Deleting an owned shelf with pieces on it, or an owned piece in a locked group,** leaves each owned piece in My frames as not placed and deletes nothing owned. (Task 13)

## File map

Created:

- `app/HeaderActions.tsx`: New wall, Open ▾, Import, Export ▾ (replaces `app/FileMenu.tsx`).
- `app/fileProblem.tsx`: the "what went wrong" dialog and its tiny store, shared by header and sidebar.
- `interaction/canvasFocus.ts`: reading-order list of what Tab steps through on the canvas.
- `featureArt/art.ts`, `featureArt/FeatureGlyph.tsx`: wall-feature illustrations.
- `panels/inspector/WallView.tsx`, `panels/inspector/WallActions.tsx`: the nothing-selected view; rename / duplicate / delete.
- `wallEdit/steps.ts`: step ids, titles, intros, order.
- `wallEdit/SetupPanel.tsx`: the one frame for onboarding and single-step edit (replaces `OnboardingPanel.tsx` and `EditWallPanel.tsx`).
- `wallEdit/steps/{StartStep,BasicsStep,FeaturesStep,LookStep,ImportStep,PiecesStep,DoneStep}.tsx`.
- `doc/rooms/index.ts` and one module per room.
- `doc/myFrames.ts`, `doc/placeBeside.ts`, `store/actions/owned.ts`.
- `panels/library/MyFrames.tsx`.
- `docs/superpowers/plans/2026-12-04-ux-restructure-stale-tests.md`.

Deleted by the end: `app/FileMenu.tsx`, `panels/layers/*`, `panels/inspector/WallSummary.tsx`, `wallEdit/OnboardingPanel.tsx`, `wallEdit/EditWallPanel.tsx`, `wallEdit/FramePicker.tsx`, `doc/framePicker.ts`.

---

## Stage 1: header and left side

### Task 0: Baseline

- [ ] **Step 1:** From the repo root run `pnpm typecheck 2>&1 | tail -40` and `pnpm lint 2>&1 | tail -40`. Save both outputs to the session scratchpad as the baseline. Later "no new errors" means against these.
- [ ] **Step 2:** Create `docs/superpowers/plans/2026-12-04-ux-restructure-stale-tests.md` with a heading and one entry: `apps/web/e2e/fill.spec.ts:160` (failing before this work: Layout radios moved into the Look section).

### Task 1: Header buttons

**Files:** Create `app/HeaderActions.tsx`, `app/fileProblem.tsx`. Modify `app/TopBar.tsx`, `app/PlannerPage.tsx`. Delete `app/FileMenu.tsx` (after moving its logic).

**Interfaces — produces:**
- `fileProblem.tsx`: `reportProblem(p: { title: string; lead: string; errors: readonly string[] }): void`; `reportResult(title: string, lead: string): (r: WallResult) => void`; `<FileProblemDialog />` (keeps `data-testid="file-problem"`, the eight-error cap and the scrolling list from `FileMenu.tsx`).
- `HeaderActions.tsx`: `<HeaderActions />`; `export const WALL_NAME_FIELD_ID = 'wall-name'` moves to `panels/inspector/WallActions.tsx` in Task 5 (leave it exported from `TopBar.tsx` until then).

- [ ] **Step 1:** Move the problem dialog and `report` helper out of `FileMenu.tsx` into `fileProblem.tsx` as a module-level store (same pattern as `openFillSetup` in `FillSetupDialog.tsx`). Mount `<FileProblemDialog />` once in `PlannerPage.tsx` beside `<ShortcutsDialog />`.
- [ ] **Step 2:** Build `HeaderActions` from `FileMenu`'s handlers, unchanged in behaviour:
  - **New wall**: `Button variant="ghost"`; `walls().newWall()`.
  - **Open ▾**: dropdown of the recent walls (the radio group, the "changed at" text and `data-wall` as today; refreshed on open).
  - **Import**: opens the hidden file input (`data-testid="import-file"`, same `accept`); `importFile` unchanged, including the scan branch.
  - **Export ▾**: dropdown with exactly three items: `Wall file (JSON)`, `Image (PNG)`, `Shopping list…`.
  - Dropdowns stay `modal={false}` and return focus to their trigger.
- [ ] **Step 3:** In `TopBar.tsx`: render `Salon · <HeaderActions /> · spacer · SaveStatus · History · UnitToggle · shortcuts button`. The shortcuts button is a ghost icon button, `aria-label="Keyboard shortcuts"`, `aria-keyshortcuts="?"`, lucide `Keyboard`, calling `uiStore.getState().setShortcutsOpen(true)`. Delete `ArrangeButton` and its `AUTO_ARRANGE_ID` import. Leave `WallName` and `EditWall` in place for now (Tasks 5 and 8 remove them).
- [ ] **Step 4:** Rename, Duplicate wall and Delete wall have no home until Task 5: keep them temporarily as a small `⋯` dropdown beside the wall name in `TopBar.tsx`, with the delete confirm dialog moved there verbatim. Delete `FileMenu.tsx`.
- [ ] **Step 5:** Checks. Stale list: `e2e/*` specs that open the File menu (grep `'File'` in `apps/web/e2e`).

### Task 2: Wall-feature illustrations

**Files:** Create `featureArt/art.ts`, `featureArt/FeatureGlyph.tsx`. Modify `panels/library/WallFeatures.tsx`, `wallEdit/WallControls.tsx`.

**Interfaces — produces:**
- `art.ts`: `FEATURE_ART: Readonly<Record<WallFeatureId, ObjectArt>>` (types from `objectArt/types.ts`; `WallFeatureId` from `doc/presets.ts`); `featureIdOf(f: Fixture): WallFeatureId` (door by `style`, window, stairs, small fixture by `preset`, custom by `shape`).
- `FeatureGlyph.tsx`: `<FeatureGlyph feature={WallFeatureId} className? />`, `aria-hidden`, drawn in `currentColor` hairline at a 20px box by default.

- [ ] **Step 1:** Read `objectArt/types.ts`, one art module (e.g. `objectArt/clocks.ts`) and `canvas/items/ObjectThumb.tsx` to learn the part format and how it is rendered. Reuse that renderer; do not write a second one.
- [ ] **Step 2:** Draw one `ObjectArt` per entry of `WALL_FEATURES` (every door style, window, stairs, each `FIXTURE_PRESETS` id, both custom shapes). Front elevations, recognisable at 20px: a door shows its leaf and handle, folding doors their panels, a switch its plate and toggle, a vent its louvres. `satisfies Record<WallFeatureId, ObjectArt>` so a new preset fails typecheck until drawn.
- [ ] **Step 3:** Show the glyph before the name on each `WallFeatures` library entry and each row of `WallFeatureList` in `WallControls.tsx`.
- [ ] **Step 4:** Checks.

### Task 3: Keyboard selection on the canvas

**Files:** Create `interaction/canvasFocus.ts`. Modify `canvas/Canvas.tsx`, `interaction/keymap.ts` only if a chord table entry is needed, `app/ShortcutsDialog.tsx`.

**Interfaces — produces:** `canvasTabOrder(doc: WallDoc, access: WallEditAccess, enteredGroupId: string | null): string[]`: top-level pieces and groups, then areas, in reading order (top row first, left to right, by bounding-box centre); fixtures appended only when `canEditFixtures(access)`. `accessibleName(doc: WallDoc, id: string): string`: what the Layers row called it (read `panels/layers/ItemLayers.tsx`, `AreaLayers.tsx`, `FixtureLayers.tsx` for the naming rules before they are deleted).

- [ ] **Step 1:** In `Canvas.tsx` (the element with `tabIndex={0}` at ~line 213): on Tab / Shift+Tab with the canvas focused, select the next / previous id in `canvasTabOrder`; from nothing selected, Tab selects the first. Past either end, do not `preventDefault`, so focus leaves the canvas. Escape with a selection clears it (existing command) and keeps focus on the canvas.
- [ ] **Step 2:** Announce the selection: a visually hidden `aria-live="polite"` region inside the canvas `<main>` reading `accessibleName` plus "locked" / collision words as the Layers row's dot did (`DOT_SPOKEN` in `ItemLayers.tsx`; move that constant to `canvasFocus.ts`).
- [ ] **Step 3:** Add a "On the wall" group to `ShortcutsDialog.tsx`: Tab / Shift+Tab "Next / previous piece".
- [ ] **Step 4:** Checks, plus Review Focus 4 by keyboard alone.

### Task 4: Remove Layers; library full height

**Files:** Modify `panels/LeftPanel.tsx`, `panels/inspector/ItemInspector.tsx`, `panels/inspector/GroupInspector.tsx`, `interaction/selection.ts` (drop `layerClick` if unused), `store/actions/selection.ts` (drop `moveItemToLayerRow` if unused). Delete `panels/layers/*`.

- [ ] **Step 1:** Inventory what a Layers row offered and confirm each has another home; add what is missing to the inspector:
  - Lock: `ItemInspector` already imports `setItemsLocked`; confirm a visible lock control exists for an item and for a group.
  - Rename a piece or group: confirm a name field in `ItemInspector` / `GroupInspector`; add a `Name` text field (commit on blur/Enter, same draft pattern as `WallName`) if absent.
  - Order: `bringSelectionToFront` / `sendSelectionToBack` commands exist; add "Bring to front" / "Send to back" buttons to the item and group inspectors if there is no visible control.
  - Collision dot: `ItemInspector`'s `Warnings` covers it.
- [ ] **Step 2:** In `LeftPanel.tsx` remove the Layers section, its `rowKeys`, and the `h-[70%]`: the library section becomes `flex-1`. `aria-label` of the aside becomes `Library`. Fix the header comment.
- [ ] **Step 3:** Delete `panels/layers/` (including its tests; list them as stale-deleted). Remove now-unused exports found by typecheck/lint.
- [ ] **Step 4:** Checks and `pnpm build`. Stale list: e2e specs using the `Layers` region (grep `Layers` in `apps/web/e2e`).

---

## Stage 2: right sidebar

### Task 5: Wall view

**Files:** Create `panels/inspector/WallView.tsx`, `panels/inspector/WallActions.tsx`. Modify `panels/inspector/Inspector.tsx`, `panels/inspector/AutoArrangeSection.tsx`, `app/TopBar.tsx`. Delete `panels/inspector/WallSummary.tsx`.

**Interfaces — produces:**
- `WallActions.tsx`: `<WallActions />` (the name as a heading-sized inline field, id `WALL_NAME_FIELD_ID`, plus a `⋯` menu: Rename (focuses the field), Duplicate wall, Delete wall… with its confirm). Exports `WALL_NAME_FIELD_ID`.
- `WallView.tsx`: `<WallView />`, laid out as the spec's sketch; `SummaryRow({ title, summary, action, onAction })`.
- `AutoArrangeSection.tsx`: props become `{ initialScope?: 'wall' | 'selection' }`; `collapsible` is removed.

- [ ] **Step 1:** `WallActions`: move `WallName` and the temporary `⋯` menu out of `TopBar.tsx`. Report failures through `reportResult`.
- [ ] **Step 2:** `WallView`: four `SummaryRow`s, read-only, each one line of summary:
  - **Room** · `23′ 4″ × 8′ 3″ · baseboard 6″ · 4″ apart` (size, the trims that are on, min gap) · **Edit**
  - **Wall features and areas** · `6 features · 2 layout areas · 1 keep-clear` · **Edit**
  - **Look** · style name (or `No style`) · layout · density (or the gap) · **Edit**
  - **Gallery pieces** · `12 yours · 9 on the wall` (owned count, placed count; until Task 13, owned pieces on the wall) · **Add**
  For this task all four actions call `wallEditStore.getState().openEdit()` (Task 8 points them at their steps). Keep `data-testid="wall-summary"` on the Room row's section and the `data-part` values `size`, `features`.
- [ ] **Step 3:** Split `AutoArrangeSection`: the Look (`<LookSection>`) and `AreaButtons` no longer render here (they are still exported for Tasks 8–9; mount `LookSection` and `AreaButtons` temporarily at the bottom of `WallView` under a `Look and areas` heading so nothing is lost before Stage 3). What remains is Arrange: the Whole wall / Selected pieces tabs, Arrange, Shuffle, run status, "Follow the stairs". Remove the fold. With no selection the Selected pieces tab is disabled, `title="Select two or more pieces first"`.
- [ ] **Step 4:** Under Arrange, the Fill block: `FillControls` for the whole wall, with **Fill the wall** as the panel's only `variant="default"` button, full width.
- [ ] **Step 5:** Checks.

### Task 6: One view per selection

**Files:** Modify `panels/inspector/Inspector.tsx`, `panels/inspector/SelectionSummary.tsx`, `panels/inspector/FixtureInspector.tsx`.

- [ ] **Step 1:** `Inspector.tsx` renders exactly one of: `WallView` (nothing live selected); `ItemInspector` / `GroupInspector` / `AreaInspector` (one); `<AutoArrangeSection initialScope="selection" />` then `SelectionSummary` (several). `AutoArrangeSection` no longer renders above a single selection. The panel heading reads `Wall`, the item's type name, or `n selected`. Rewrite the file's doc comment and drop the stale fold comments.
- [ ] **Step 2:** `AutoArrangeSection`'s settings and last result must still outlive a selection change: confirm they live in `layoutSession` / `uiStore`, not component state; move any that do not.
- [ ] **Step 3:** A single fixture selected in planning: `FixtureInspector` shows its name, kind and one line, `Wall features are changed in Wall features and areas.`, with a button **Edit wall features** (→ `openEdit()` for now).
- [ ] **Step 4:** Checks, `pnpm build`, browser pass over the three views. Stale list: `e2e/{selection,autolayout,areas,fill,stairs,edit-wall}.spec.ts` where they reach through the old inspector.

---

## Stage 3: steps

### Task 7: Prebuilt rooms

**Files:** Create `doc/rooms/index.ts`, `doc/rooms/{livingRoom,aboveSofa,bedroom,stairWall,hallway,dining,office,entry}.ts`. Modify `doc/defaultRoom.ts` (becomes a re-export).

**Interfaces — produces:**
```ts
export type RoomId = 'living-room' | 'above-sofa' | 'bedroom' | 'stair-wall' | 'hallway' | 'dining' | 'office' | 'entry';
export interface PrebuiltRoom {
  readonly id: RoomId;
  readonly name: string;   // "Living room"
  readonly blurb: string;  // one line, Copy rules
  create(opts?: EmptyDocOptions): WallDoc;
}
export const PREBUILT_ROOMS: readonly PrebuiltRoom[]; // the eight, in the spec's order
export function prebuiltRoom(id: RoomId): PrebuiltRoom;
```

- [ ] **Step 1:** Move the body of `createDefaultWall` to `rooms/livingRoom.ts`; `defaultRoom.ts` re-exports it and its constants so no caller changes.
- [ ] **Step 2:** Write the other seven as `livingRoom.ts` is written: every dimension literal, in sixteenths via `sx()` / `inches()`, with a comment giving the real-world size. Per the spec's list: furniture is a keep-clear area named for it (`createArea` with kind `clear`); TVs and shelves are items with `locked: true`; each room sets `look`; the stair wall uses `createStairs`. Between them use every `WALL_FEATURES` id at least once and both area kinds. No gallery frames, canvases, mirrors or objects.
- [ ] **Step 3:** Sanity by eye, not by test: temporarily render each room (dev console `docStore.getState().replaceDoc(prebuiltRoom(id).create())` or the equivalent) and confirm nothing is off the wall or overlapping. Remove any scaffolding.
- [ ] **Step 4:** Checks.

### Task 8: Step machine and the setup frame

**Files:** Create `wallEdit/steps.ts`, `wallEdit/SetupPanel.tsx`, `wallEdit/steps/{BasicsStep,FeaturesStep,LookStep,ImportStep,DoneStep}.tsx`. Modify `wallEdit/wallEditStore.ts`, `interaction/selection.ts`, `store/historyModes.ts`, `store/commands.ts`, `app/PlannerPage.tsx`, `app/TopBar.tsx`, `panels/LeftPanel.tsx`, `panels/inspector/{WallView,FixtureInspector,AutoArrangeSection}.tsx`, `wallEdit/WallControls.tsx`. Delete `wallEdit/EditWallPanel.tsx`.

**Interfaces — produces:**
```ts
// wallEdit/steps.ts
export type SetupStep = 'start' | 'basics' | 'features' | 'look' | 'import' | 'pieces' | 'done';
export type EditableStep = 'basics' | 'features' | 'look' | 'pieces';
export const STEP_ORDER: readonly SetupStep[];            // the seven, in order
export const STEP_COPY: Record<SetupStep, { title: string; intro: string }>;
export const stepNumber: (s: SetupStep) => number;         // start → 0 … done → 6

// wallEditStore.ts (state)
mode: 'planning' | 'edit' | 'onboarding';
step: SetupStep;
open: boolean;       // wall history open: step is basics or features, in edit or onboarding
features: boolean;   // wall features editable: step is features, in edit or onboarding
openEdit(step: EditableStep): void;
startOnboarding(at?: 'start' | 'basics' | 'look'): void;  // default 'start'
showStep(step: SetupStep): void;                           // onboarding only
close(): void;

// interaction/selection.ts
export interface WallEditAccess { readonly open: boolean; readonly features: boolean }
// PLANNING = { open: false, features: false }; EDITING_WALL = { open: true, features: true }
// canEditFixtures(setup) returns setup.features
```
Leave `startingPoint`, `picker`, `arrange` and their setters on the store until Tasks 10 and 15 remove them.

- [ ] **Step 1:** Change the store and `selection.ts` as above. Fix every `WallEditAccess` literal and every `openEdit()` caller typecheck reports.
- [ ] **Step 2:** `store/historyModes.ts`: `FIELD_MODES.areas` and `areaOrder` become `'either'`. Replace the two refusal strings that say "Open Edit wall" with `Open Room or Wall features to undo changes to the wall.` and the planning-side counterpart in the same shape. Update the file's doc comment.
- [ ] **Step 3:** `SetupPanel.tsx`: one `<aside>` (340px column, as today), `aria-label` `Set up your wall` in onboarding and the step's title in edit.
  - Onboarding chrome: `PanelHeading` with `Step n of 6` (hidden on `start`), the step's `h3` title and intro from `STEP_COPY`, focus the title and scroll to top on step change; footer Back (not on `start`/`basics`→ goes to `start`) and Next (`Finish` on `done`). On `basics` and `features`, a link-style button **Start with a prebuilt room** → `showStep('start')`. No Skip.
  - Edit chrome: the step title as `PanelHeading`, footer **Done** only → `close()`; on unmount, focus returns to the sidebar button that opened it (the old `EDIT_WALL_BUTTON_ID` logic, pointed at the row's button).
  - Next and Done refuse to leave while `firstInvalidField(panel)` finds one, as today.
- [ ] **Step 4:** Step bodies (bodies only, no chrome):
  - `BasicsStep`: a `Name` field (the `WallName` draft pattern), then `WallControls`' Size, Trim and Spacing sections.
  - `FeaturesStep`: `WallControls`' Wall features section, then an **Areas** section: the wall's areas as rows (glyph, name, kind, Remove; selecting one selects it on the wall), and `AreaButtons` (moved here from `AutoArrangeSection`). Split `WallControls.tsx` into exported `RoomSections` and `FeatureSection` to serve both steps; delete `WallControls` itself.
  - `LookStep`: `<LookSection onChanged=…>` with the same `onChanged` wiring `AutoArrangeSection` has today (move that handler to a shared function in `store/actions/look.ts` if it is inline).
  - `ImportStep`: placeholder copy only: title `Import your frames`, a `Coming soon` badge, two sentences.
  - `DoneStep`: the four summary lines (reuse `SummaryRow` without its action).
- [ ] **Step 5:** `PlannerPage.tsx`: right column is `<SetupPanel />` when `mode !== 'planning'`, else `<Inspector />`. `LeftPanel.tsx`: while `features` is true, render only the wall-features library (heading `Wall features`, `<WallFeatures />`) in place of the tabs; remove the "wall setup" tab-switching effect and the `LibraryGroup` for features. `TopBar.tsx`: delete `EditWall`.
- [ ] **Step 6:** Point the sidebar at the steps: `WallView` rows → `openEdit('basics' | 'features' | 'look' | 'pieces')` (`pieces` renders the old frame picker body until Task 15: mount `FramePicker` in a temporary `PiecesStep`); `FixtureInspector`'s button → `openEdit('features')`. Remove the temporary Look-and-areas block from `WallView`.
- [ ] **Step 7:** `store/commands.ts` (Escape closes Edit wall at ~line 88): keep for `mode === 'edit'`; in onboarding Escape does nothing to the mode.
- [ ] **Step 8:** Checks and Review Focus 3 in the browser.

### Task 9: `setup`, step 0, and finishing

**Files:** Create `wallEdit/steps/StartStep.tsx`. Modify `doc/types.ts`, `doc/schema.ts`, `doc/migrations.ts`, `doc/defaults.ts`, `store/historyModes.ts`, `store/docStore.ts`, `store/actions/onboarding.ts`, `app/session.ts`, `wallEdit/SetupPanel.tsx`, `panels/inspector/WallView.tsx`. Delete `wallEdit/OnboardingPanel.tsx`.

**Interfaces — produces:**
```ts
// doc/types.ts, on WallDoc
setup: 'pending' | 'done';
// store/docStore.ts
amend(recipe: (draft: Draft<WallDoc>) => void): void;   // changes the doc, saved as usual, no history entry
// store/actions/onboarding.ts
export function startFromRoom(stores: { doc: DocStore; ui: UiStore; wallEdit: WallEditStore }, room: RoomId | 'blank'): void;
export function wallIsUntouched(doc: WallDoc): boolean;  // replaces startingPointNeedsConfirm, inverted
export function finishSetup(stores: { doc: DocStore; wallEdit: WallEditStore }): void;
export function resumeStep(doc: WallDoc): 'basics' | 'look';  // 'look' when the wall has any feature or area
```

- [ ] **Step 1:** Schema 9: `CURRENT_SCHEMA_VERSION = 9`; step `{ from: 8 }` sets `setup: 'done'`; add its paragraph to the migrations comment. `docShape` gets `schemaVersion: z.literal(9)` and `setup: z.enum(['pending', 'done'])`. `createEmptyDoc` takes `setup` in `EmptyDocOptions`, default `'pending'`; every room passes it through. `FIELD_MODES.setup = 'either'`. If the docStore already has a no-history write, use it instead of adding `amend`.
- [ ] **Step 2:** `StartStep`: two blocks.
  - **Create your room** (primary button): `Measure your wall and add what is on it.` → `startFromRoom(…, 'blank')`, `showStep('basics')`.
  - **Start with a prebuilt room**: `Pick a room and see what Salon can do.` then a two-column grid of `PREBUILT_ROOMS` as buttons (a small scale drawing of the wall outline with its features, name, size, blurb) → `startFromRoom(…, id)`, `showStep('look')`.
  - If `!wallIsUntouched(doc)`, either choice asks first, with the existing start-again `AlertDialog` copy adjusted to name the room.
  `startFromRoom` keeps the doc's `id`, `name` (unless still `DEFAULT_DOC_NAME`, then the room's name) and `createdAt`, as `startingDoc` does today; delete `startingDoc`, `restartWall`, `StartingPoint` and the store's `startingPoint`.
- [ ] **Step 3:** `finishSetup`: `doc.amend(d => { d.setup = 'done' })`, then `wallEdit.close()`. Wire `DoneStep`'s Finish.
- [ ] **Step 4:** `app/session.ts`: a new wall (`boot.source === 'created'`, `how === 'new'`) starts as a blank `pending` doc and `startOnboarding('start')`; any other opened wall with `setup === 'pending'` calls `startOnboarding(resumeStep(doc))`; `done` walls `close()`. `walls().newWall()` must create a blank wall, not the example room: find where it builds the doc and switch it.
- [ ] **Step 5:** `WallView`: no branch for `pending` is needed (planning implies done); assert nothing renders Fill while `mode !== 'planning'`.
- [ ] **Step 6:** Delete `OnboardingPanel.tsx`. Checks, `pnpm build`, Review Focus 1 (open a schema-8 export from before today) and 2.

---

## Stage 4: My frames

### Task 10: `unplaced` in the doc

**Files:** Modify `doc/types.ts`, `doc/schema.ts`, `doc/migrations.ts`, `doc/defaults.ts`, `store/historyModes.ts`, `doc/limits.ts`. Create `doc/myFrames.ts`.

**Interfaces — produces:**
```ts
// WallDoc
unplaced: Record<ItemId, GalleryItem>;
unplacedOrder: ItemId[];
// doc/myFrames.ts
export interface OwnedPiece { readonly item: GalleryItem; readonly placed: boolean }
export function ownedPieces(doc: WallDoc): OwnedPiece[];      // placed (itemOrder) first, then unplacedOrder; shelves' and groups' owned members included individually
export function unplacedFrames(doc: WallDoc): FrameItem[];
export function asUnplaced(item: GalleryItem): GalleryItem;    // rect origin 0,0; locked false; no parentId/group link; childIds emptied
```

- [ ] **Step 1:** Schema 10: bump, step `{ from: 9 }` adds `unplaced: {}`, `unplacedOrder: []`, comment paragraph. Schema: both fields, with a refinement that no id is in both `items` and `unplaced` and that every unplaced item has `owned: true`. `MAX_ITEMS` counts `items` plus `unplaced` (`addingProblem` in `doc/limits.ts`). `FIELD_MODES`: both `'either'`. `createEmptyDoc` and every room start empty.
- [ ] **Step 2:** `doc/myFrames.ts` as above.
- [ ] **Step 3:** Checks.

### Task 11: Owned actions; unplace on remove

**Files:** Create `store/actions/owned.ts`. Modify `store/actions/items.ts`, `store/actions/selection.ts`, `panels/inspector/ItemInspector.tsx`.

**Interfaces — produces:**
```ts
export function unplaceIntoDraft(draft: Draft<WallDoc>, id: ItemId): void;  // move one owned item from items to unplaced (asUnplaced), cleaning group/shelf/order/positionRefs links the way removeItemFromDraft does
export function placeUnplaced(store: DocStore, ui: UiStore, id: ItemId, at: Pt): boolean;  // unplaced → items at `at` (top-left), selected; label "Place piece"
export function deleteOwned(store: DocStore, ui: UiStore, id: ItemId): void;             // gone for good, placed or not; label "Delete piece"
```

- [ ] **Step 1:** `removeItemFromDraft` (`items.ts:386`): if the item is `owned`, call `unplaceIntoDraft` instead of deleting. For a shelf: owned children are unplaced one by one, others deleted; then the shelf itself by the same rule. Group membership is dropped; a group left with fewer than two members dissolves as it does today on delete. `deleteSelection`, `removeItem` and the Fill "removes" path all go through this function already; confirm by grep and route any that do not. **Exception:** Fill never removes owned pieces (`fillRemoves`), so its path is unaffected.
- [ ] **Step 2:** `setOwned(store, ids, false)` on a placed piece is unchanged. Label the inspector's checkbox `I have this` (was "Already on the wall" or similar; keep its `data-testid`), with help `Yours already. It stays in My frames and off the shopping list.`
- [ ] **Step 3:** The delete undo label for an owned piece reads `Take down piece`.
- [ ] **Step 4:** Checks, Review Focus 5.

### Task 12: Library tab

**Files:** Create `panels/library/MyFrames.tsx`. Modify `panels/LeftPanel.tsx`, `store/uiStore.ts`, `panels/library/useLibraryDrag.ts`.

**Interfaces — consumes:** `ownedPieces`, `placeUnplaced`, `deleteOwned`, `ObjectThumb`, `ui/PieceThumb`.

- [ ] **Step 1:** `uiStore.libraryFrameTab` becomes `'mine' | 'real' | 'any'` (default stays `'real'`; `'mine'` when the wall has any owned piece on open is not needed). Tabs in order: **My frames**, **Real frames**, **Other pieces**; the tab shows its count.
- [ ] **Step 2:** `MyFrames`: one row per `OwnedPiece`: thumb, name (product name or type), size in the doc's unit, and a mark: `On the wall` (muted) or `Not placed` (emphasised). Identical pieces are separate rows.
  - Not placed: draggable onto the wall through `useLibraryDrag` (add a drag source kind for an unplaced id that ends in `placeUnplaced`); Enter/click places it at the next free spot (`nextSpot`, Task 14; until then the wall centre).
  - On the wall: click selects it on the canvas.
  - Each row has a `⋯` with **Delete** (`deleteOwned`; confirm when placed: `Delete this piece? It comes off the wall and out of My frames.`).
  - Empty state: `Nothing here yet. Add the pieces you own, and Fill the wall will work around them.` with a button **Add gallery pieces** → `openEdit('pieces')`.
- [ ] **Step 3:** `WallView`'s Gallery pieces row reads from `ownedPieces`.
- [ ] **Step 4:** Checks.

### Task 13: Fill uses unplaced frames

**Files:** Modify `doc/toFillRequest.ts`, `store/actions/fill.ts`, `app/FillSetupDialog.tsx` (`framesIn`, ~line 136, only), `doc/layoutMessages.ts` or wherever fill results are worded.

- [ ] **Step 1:** Read `buildFillRequest` and `packages/layout/src/fill/types.ts:40-45`. For each `unplacedFrames(doc)` add a must-use frame exactly as a placed owned frame is added, with `home` a rect of the frame's size centred on the scope's bounds. Do not change the engine.
- [ ] **Step 2:** Applying a fill result (`store/actions/fill.ts`): an unplaced frame the result placed moves from `unplaced` to `items` at its slot, in the fill's single undo step; one the result did not place stays unplaced. Shuffling to another fill and undoing must restore `unplaced` exactly (the step is one immer commit, so confirm rather than build).
- [ ] **Step 3:** When any were left out, the fill's status line adds `n of your frames did not fit. They are still in My frames.`
- [ ] **Step 4:** `framesIn` in `FillSetupDialog.tsx` includes unplaced frames for any scope.
- [ ] **Step 5:** Checks, `pnpm build`, Review Focus 1.

---

## Stage 5: steps 4–5 and copy

### Task 14: Place beside the last

**Files:** Create `doc/placeBeside.ts`. Modify `store/actions/owned.ts`.

**Interfaces — produces:**
```ts
export function nextSpot(doc: WallDoc, size: { w: Sx; h: Sx }, after: ItemId | null): Pt;  // top-left
export function addOwnedPieces(store: DocStore, ui: UiStore, items: readonly GalleryItem[], label: string): ItemId[];
```

- [ ] **Step 1:** `nextSpot`, no engine: with `after === null` or missing, the piece's centre sits on `constraints.centerlineHeight`, left edge at `edgeMargin` from the wall's left. Otherwise left edge = `after`'s right edge + `constraints.minGap`, same centre line as `after`. If its right edge would pass the wall's right edge less `edgeMargin`, start a new run at the left, one row below: top = lowest bottom of the previous run + `minGap`; if that would cross the baseboard/floor margin, put the run above the first run instead. Snap with `snapToQuantum`. Overlaps with features are allowed.
- [ ] **Step 2:** `addOwnedPieces`: one commit; each item `owned: true`, placed by `nextSpot` chaining from the most recently added owned piece on the wall (the last id in `itemOrder` that is owned), selects what it added. Respect `addingProblem`; return `[]` and set the ui notice with its sentence when full.
- [ ] **Step 3:** Point `MyFrames`' click-to-place at `nextSpot`. Checks.

### Task 15: Add-a-piece workflow

**Files:** Rewrite `wallEdit/steps/PiecesStep.tsx`. Modify `wallEdit/wallEditStore.ts`, `store/actions/onboarding.ts`. Delete `wallEdit/FramePicker.tsx`, `doc/framePicker.ts`.

**Interfaces — consumes:** `useCatalog` (`app/useCatalog.ts`), the catalogue's retailer grouping (`doc/catalog.ts`), `ProductBrowser` rows, the inspector field components (`FrameFields`, `CanvasFields`, `MirrorFields`, `ObjectFields`, `LengthField`), `createFrame` / `createCanvas` / `createMirror` / `createObject`, `addOwnedPieces`.

- [ ] **Step 1:** `PiecesStep` holds one piece of local state: `{ at: 'list' } | { at: 'brand' } | { at: 'product'; brand: string } | { at: 'details'; draft: GalleryItem } | { at: 'quantity'; draft: GalleryItem }`. It starts at `brand` when the wall has no owned pieces, else `list`. Each screen has a `← Back` to the one before and moves focus to its heading.
  - **list**: `ownedPieces` added so far, as `MyFrames` rows without drag; **Add another piece**.
  - **brand**: `Who made it?` A list of the catalogue's retailers (name, product count), then **Other** (`Not listed, or not a frame`).
  - **product**: that retailer's products with search and finish choice, reusing `ProductBrowser` scoped to the retailer (add a `retailer?: string` prop if it has no way to scope; one-line change, keep the rest). Picking one builds the item with the catalogue's own item builder (as `placeLibraryPiece` does) → `quantity`.
  - **details** (Other): `What is it?` segmented Frame / Canvas / Mirror / Object; width and height; then that type's own fields, rendered by the inspector's field components against the draft (give them an `onChange`-to-draft path if they only write to the store: wrap, do not fork). **Next** → `quantity`.
  - **quantity**: `How many?` a stepper 1–20 (move `PICKER_MAX_QUANTITY = 20` and `clampQuantity` into `PiecesStep` before deleting `doc/framePicker.ts`), and **Add to wall** → `addOwnedPieces(…, n copies with fresh ids, n === 1 ? 'Add piece' : \`Add ${n} pieces\`)` → `list`.
- [ ] **Step 2:** Remove `picker`, `arrange`, their setters, `addPickedPieces`, `addPiecesLabel` and `AddPickedResult`. In onboarding, Next on `pieces` just goes to `done`. Delete `FramePicker.tsx` and `doc/framePicker.ts` and whatever typecheck shows only they used (`BrowseProvider`'s onboarding source stays if `PiecesStep` uses it).
- [ ] **Step 3:** Checks. Stale list: `e2e/{planner,persistence,real-frames,wall-setup}.spec.ts` and any spec using `helpers.ts` onboarding helpers; `doc/framePicker` and `store/actions/onboarding` unit tests.

### Task 16: Copy pass

**Files:** `wallEdit/steps.ts`, every file under `wallEdit/steps/`, `panels/inspector/{WallView,WallActions,AutoArrangeSection,AreaInspector,LookSection,FixtureInspector}.tsx`, `panels/library/MyFrames.tsx`, `app/HeaderActions.tsx`, `doc/rooms/*` (names and blurbs).

- [ ] **Step 1:** Read every user-facing string this plan added or moved, in the running app, in order of the flow. Rewrite against the Copy rules. Required explanations, each one line where the thing is first met:
  - Layout area: `A part of the wall to arrange as one cluster.` Keep-clear area: `Nothing gets hung here.`
  - Trim, Spacing, Centerline: what each changes about where pieces go.
  - Each Look setting (Style, Layout, Size, Density): what it changes on the wall.
  - `I have this`, `On the wall`, `Not placed`.
  - Each step's intro in `STEP_COPY`; each room's blurb; the step 4 placeholder; every disabled control's `title`.
- [ ] **Step 2:** Remove strings that still say "Edit wall", "File", "Layers", "Skip" or "example room" (grep the `src` tree, comments included).
- [ ] **Step 3:** Final checks: `pnpm typecheck`, `pnpm lint`, `pnpm build`; walk the whole flow in the browser: new wall → Create your room → all six steps → Finish → Fill; new wall → prebuilt room → Finish; each sidebar Edit; Review Focus 1–5. Hand the owner the stale-tests list.

---

## Notes for whoever runs this

- Tasks within a stage are in dependency order; stages are too. Task 2 and Task 7 depend on nothing and can run alongside their neighbours.
- One small departure from the spec, for the owner: a wall that is not set up resumes at the Look step when it already has features or areas, otherwise at step 1 (the doc cannot tell a prebuilt room from a hand-built one).
