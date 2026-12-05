# UX restructure: guided setup, a quieter planner, My frames

Date: 2026-12-04. Status: approved by the owner, 2026-12-04, with the changes folded in below.

## Intent

The planner has grown by accretion: a File menu, an Edit wall mode, a two-step onboarding, a Layers list, and an inspector that stacks the Look, areas, Arrange and Fill above whatever is selected. The owner's words: "the UX on this project is getting out of control already."

This change gives the app one shape:

1. **Setup is a guided flow** that ends with a confirmed room.
2. **The planner is quiet**: the library on the left, one panel on the right that shows only what the current selection calls for, a flat header.
3. **"Fill the wall" is the one primary action** once a room is set up.
4. **The frames a person owns are a list of their own** ("My frames"), whether or not they are hung.

## Goals

- Onboarding in steps 0–6 (below), docked beside the live canvas.
- Eight prebuilt rooms, used by onboarding and as test fixtures.
- After setup, every setup step can be reopened alone from the right sidebar, with no step counter.
- Left sidebar: the library only. Right sidebar: wall view / one item / several items, nothing stacked.
- The Layers panel is gone, with no loss of keyboard access to what is on the wall.
- The File menu becomes header buttons and dropdown buttons.
- A "My frames" library tab listing every owned piece once each, marked placed or not placed.
- Every wall feature has an illustration, as the room objects do.
- Copy that tells a person what each thing is, in few words (see Copy).

## Non-goals

- Importing frames inside onboarding (step 4 is a "coming soon" placeholder). The existing scan import stays, in the header, doing exactly what it does today (its frames go on the wall, owned); it is not working yet and is handled separately.
- Tests. The owner is mid-way through engine work with known failures and will test everything in one pass afterwards: this work writes, updates and runs no unit or e2e tests. Typecheck, lint and a build are the checks, plus looking at it in the browser.
- Changes to the fill or arrange engines, the Look's settings, or the Fill wizard's questions.
- Editing a wall feature from the planner by selecting it. Features are changed only in the wall-features step.
- A phone or narrow layout. The planner keeps its 900px minimum.

## Anti-goals

- Two places to change the same thing (the reason Edit wall and the inspector's Look fold into the steps).
- A right sidebar that again stacks wall-level controls above a selected item.
- Losing a frame the person owns because they took it off the wall.
- Breaking the uncommitted work of the other sessions on this branch (see Constraints).

## Constraints

- Built on branch `look-led-fill-and-stair-walls`, in the current checkout, on top of ~235 uncommitted files from four other sessions. No whole-file replacements of shared files; targeted edits only. Changes stay uncommitted unless the owner asks.
- Finished, uncommitted work to preserve:
  - `panels/inspector/Inspector.tsx`, `AutoArrangeSection.tsx`: the wall Look section; Arrange as one button plus Shuffle.
  - `AutoArrangeSection.tsx`: the "Follow the stairs" switch, shown only when `followStairsSwitch(doc) !== null`; `e2e/stairs.spec.ts` finds it by that label. It must survive wherever Arrange lands.
  - `panels/layers/ItemLayers.tsx`: object thumbnails via `ObjectThumb`. The file goes with Layers; the thumbnail must be used wherever objects are listed afterwards (My frames, the library).
  - `FillSetupDialog.tsx`, library browser files (`CatalogFilters`, `ProductBrowser`, `ProductList`), and the e2e specs `fill`, `real-frames`, `shopping`, `a11y`.
- `e2e/fill.spec.ts:160` fails today (Layout radios moved into the Look section). Known, and left for the owner's test pass.
- Project conventions hold: every doc change is a store action and an undo step where it is one today; panels' own state (`wallEditStore`) is never in the doc or the undo history; accessibility as the a11y spec checks it.

## Approaches

- **A. Grow the existing mode machine (chosen).** `wallEdit/wallEditStore.ts` already switches the right-hand column between planning, Edit wall and onboarding with the canvas live. Extend its steps to 0–6, make each step a self-contained panel, and let "edit" mean "one step open alone". Ships in stages; each leaves the app working.
- **B. A separate full-screen wizard.** Simpler to build and test, but the owner chose docked, and the wall-features step needs the live wall to drag on.
- **C. Rebuild the three panels in one pass.** Fewest total edits, most likely to collide with four sessions' uncommitted work and to leave the e2e suite red for a long stretch.

The owner left the how to me; A is my call.

## The design

### Modes and steps

`wallEditStore` keeps `mode: 'planning' | 'edit' | 'onboarding'` and gains the steps:

| # | id | Title | Notes |
|---|----|-------|-------|
| 0 | `start` | Start | Onboarding only |
| 1 | `basics` | Set up your room | Name, size, colour, trim, spacing |
| 2 | `features` | Wall features and areas | Features, keep-clear areas, layout areas |
| 3 | `look` | Set up your look | Style, layout, size, density |
| 4 | `import` | Import your frames (optional) | "Coming soon" placeholder |
| 5 | `pieces` | Add your gallery pieces | The add-a-piece workflow, repeated |
| 6 | `done` | Your room is ready | Confirm |

- In `onboarding`, the panel shows "Step n of 6" (step 0 is uncounted), Back and Next. There is **no Skip**. On steps 1 and 2 a quiet **Start with a prebuilt room** link takes its place: it opens step 0's room grid.
- In `edit`, `step` says which one step is open. The panel shows that step's body under its title with **Done** only: no counter, no Back/Next. Steps 1, 2, 3 and 5 can be opened this way; 0, 4 and 6 cannot.
- Two separate rules, where today there is one (`open`):
  - **Features editable** (`canEditFixtures`): only while step 2 is open, in either mode.
  - **Wall history open** (what `store/historyModes.ts` reads): while step 1 or step 2 is open, in either mode. So a size, trim or spacing edit made in step 1 can be undone in step 1.
- Area edits are undoable both in planning and while step 2 is open (today they are planning-only, `historyModes.ts:65-66`), since areas are edited in both places.
- The refusal tooltips that say "Open Edit wall" name the sidebar's Room or Wall features Edit instead.
- All steps are docked in the right-hand column (340px, as Edit wall and onboarding are today). None is a modal.
- A reload during onboarding comes back to onboarding (see "Set up or not").

### Step 0: start

Two choices, in this order of weight:

- **Create your room** (primary): a blank 12′ × 8′ wall; goes to step 1.
- **Start with a prebuilt room**: a grid of the eight rooms (name, size, a small drawing). Picking one replaces the wall with it and goes to **step 3**; steps 1–2 are skipped but reachable with Back.

The current "example room / blank wall" pair and its start-again confirm go; coming Back to step 0 after changing the wall asks before replacing it, as today.

### Prebuilt rooms

Eight rooms in `doc/rooms/` (one module each plus an index), each a function returning a fresh `WallDoc` with wall, trim, constraints, features, areas and a Look, and **no gallery pieces to hang**. A room may hold the things a wall is planned around that are items in the doc today (a TV, shelves), pre-placed and locked, as the Living room's TV is. Furniture the doc has no type for (sofa, headboard, console, sideboard) is a **keep-clear area named for it**; no new fixture type is added (my call). `createDefaultWall` becomes the Living room. Between them they must cover every feature type and area kind, since tests use them:

1. Living room: today's example (two doors incl. folding, switch, thermostat, vent, TV, two layout areas).
2. Above the sofa: a keep-clear "Sofa" area, one layout area over it.
3. Bedroom: a keep-clear "Headboard" area, two windows.
4. Stair wall: a stairs wall (the stair-walls work).
5. Long hallway: long and low, several doors, a row-friendly Look.
6. Dining wall: wide windows, a keep-clear area over a sideboard.
7. Office: shelves, a TV/monitor, outlets and switches.
8. Entry: folding doors, a keep-clear "Console" area, another by the door swing.

Exact dimensions and Looks are the builder's, written out as `defaultRoom.ts` does today. They are written to be usable as test fixtures later (pure functions, exported by name and as a list); `createDefaultWall` stays exported as the Living room so existing callers keep working.

### Step 1: room basics

Wall name, then today's Size (width, height, colour), Trim and Spacing sections from `WallControls`, unchanged in behaviour.

### Step 2: wall features and areas

- **Illustrations.** Every wall feature (each door style, window, stairs, and each small-fixture preset: switches, outlets, thermostat, vents and the rest) has a small line illustration, in the manner of `src/objectArt/*`, shown on its entry in the wall-features library and on its row in this step's list. One drawing per kind/preset, keyed the way the library keys them; a new preset without a drawing falls back to a plain outline of its shape.
- The features list from `WallControls` (select to unfold fields, Remove), plus the areas: the list of keep-clear and layout areas, "Add layout area", "Add keep-clear area", "Suggest areas" (moved from `AutoArrangeSection`).
- While this step is open, **the left sidebar shows the wall-features library in place of the frame library**, in onboarding and in edit alike (my call for onboarding; the owner specified it for edit).
- Areas stay selectable and editable from the planner too (`AreaInspector`), per the owner, "for now".

### Step 3: look

`LookSection`'s Style, Layout, Size and Density, as they are. Changing one re-runs what is on show, as today.

### Step 4: import (placeholder)

A short "Coming soon" panel: what it will do, and that scanned frames can be imported from the header's Import button meanwhile. Next and Back only.

### Step 5: add your gallery pieces

A loop, one piece at a time, replacing `FramePicker` in onboarding:

1. **Brand**: the catalogue's retailers, plus **Other**.
2. **Piece**: that brand's products (reusing the product browser's rows, search and finish choice). For Other: a details form for anything: type (frame, canvas, mirror, object), size, and the type's own fields (moulding, mat, colour), using the inspector's existing field components.
3. **Quantity** (1 to `PICKER_MAX_QUANTITY`) and **Add**. Adding makes that many separate owned pieces.
4. Back to a running list of what has been added (thumb, name, size, remove), with "Add another piece" and Next / Done.

Each piece is owned (`owned: true`) and **goes onto the wall as soon as it is added**, in onboarding and in edit mode alike. The layout engine is not used and nothing already on the wall moves: the first piece goes at the left of the wall on the centerline; each next one goes beside the last one added, a spacing apart; when the wall's width runs out, the run starts again on a line below (or above, if below is the trim). Overlaps with features are allowed and flagged as any overlap is. One Add is one undo step.

(Choosing from imported frames, which the owner's outline has here, waits for step 4 to be real.)

### Step 6: done

A summary (room size, features, areas, look, pieces) and **Finish**. Finish marks the wall set up and returns to planning.

### Set up or not

The wall doc gains `setup: 'pending' | 'done'`, as **schema 9** (stage 3), each doc addition taking a version of its own as `doc/migrations.ts` requires. Walls saved before this change, and imported walls without the field, read as `done`. A new wall is `pending` until Finish. Finish is not an undo step.

- `done`: the right sidebar's wall view shows **Fill the wall** (primary).
- `pending`: the wall opens in onboarding, on load as well as when made: at step 1, or at step 3 if nothing but a prebuilt room's contents is on it. There is no skipping, so there is no planner state for a wall that is not set up, and no "Finish setup" button.

### My frames

Owned pieces are kept whether or not they are on the wall.

- The doc gains an `unplaced` collection, as **schema 10** (stage 4) with a migration (existing walls: empty). An entry is a whole item of any type, as it would be on the wall, its `rect` keeping the size with the origin at 0,0; it has no group, shelf parent or lock. An owned piece is in exactly one of `items` (placed) or `unplaced`.
- **Removing an owned piece from the wall unplaces it** (my call), whatever its type: it moves to `unplaced`, one undo step, and leaves its group. Removing a shelf unplaces the shelf and each owned piece on it separately; pieces that are not owned are deleted as today. "Delete from My frames" on the tab removes a piece for good, with a confirm when it is placed.
- A piece becomes owned by: step 5; scan import; ticking "I have this frame" on a piece. Unticking it on a placed piece makes it an ordinary piece to buy again.
- **Library tabs**: My frames, Real frames, Other pieces. My frames lists every owned piece individually (six identical frames are six rows), each with a thumb (frames as today, objects via `ObjectThumb`), name, size, and a **Placed** / **Not placed** mark. Not-placed rows drag onto the wall like any library entry (and then leave `unplaced`); placed rows select the piece on the wall when clicked. Empty state points at "Add gallery pieces".
- Fill the wall, for the whole wall or an area, also uses every **unplaced owned frame** (today: the owned frames on the wall). The engine is unchanged: `doc/toFillRequest.ts` passes each as a must-use frame with a home at the centre of the fill's scope. With "keep layout", they go in around what is kept. One that does not fit stays unplaced, and the fill's result says how many were left. Unplaced pieces that are not frames are left alone, as Fill leaves placed ones. The Fill wizard's "frames you have" list reads from both.
- The shopping list keeps excluding owned pieces.

### Left sidebar

One section, full height: the library with its three tabs. While step 2 is open it shows the wall-features library instead. No Layers.

### Removing Layers

`panels/layers/*` goes. What it did moves:

- **Keyboard access** (the reason it existed): the canvas becomes the route. With the canvas focused, Tab / Shift+Tab step through the pieces and areas in reading order (features too while step 2 is open); Enter or the arrow keys then act on the selection as today; Escape lets go. Each piece exposes its name to assistive tech as the Layers rows did. Exact key handling is the builder's, within `interaction/keymap.ts`.
- **Any per-row control Layers alone offered** (lock, hide, reorder, if present) must first be found in the inspector or moved there. The builder checks `ItemLayers.tsx` before deleting and lists what moved.
- e2e specs that select through Layers go on the stale-tests list.

### Right sidebar

Exactly one of three views, by selection.

**Nothing selected: the wall.**

```
Wall name                      [⋯]   ← Rename, Duplicate wall, Delete wall…
───────────────────────────────────
Room                         [Edit]  → step 1
  Size 23′ 4″ × 8′ 3″ · Trim · Spacing
Wall features and areas      [Edit]  → step 2
  6 features · 2 layout areas · 1 keep clear
Look                         [Edit]  → step 3
  Modern · Mixed · Balanced
Gallery pieces               [Add]   → step 5
  12 owned · 9 placed
───────────────────────────────────
Arrange   [ Whole wall | Selected pieces ]
  [Arrange] [Shuffle]   Follow the stairs ☐
───────────────────────────────────
[        Fill the wall        ]      ← primary
```

- All room details are read-only here. Rename edits the name in place; Duplicate and Delete behave as the File menu's do today (Delete keeps its confirm).
- Arrange keeps `AutoArrangeSection`'s Whole wall / Selected pieces tabs, run status and "Follow the stairs" (only on stair walls). Its Look and area buttons leave for steps 3 and 2. The same section also heads the several-selected view, where it opens on "Selected pieces"; here, with nothing selected, that tab is disabled with its reason.
- Fill's own controls (`FillControls`: scope, shuffle through fills, status) sit with the Fill button.
- The sketch's last line is always Fill the wall: a wall in planning is always set up.

**One thing selected:** that thing's editable details and nothing else: `ItemInspector`, `GroupInspector`, `AreaInspector`. A selected wall feature (possible only while step 2 is open) is edited in the step's list, as today.

**Several selected:** the Arrange section (on "Selected pieces"), then `SelectionSummary`: the summary, bulk fields, align/distribute.

### Header

Left to right: **Salon** · **New wall** · **Open ▾** (recent walls) · **Import** (wall JSON or a scan file, as today) · **Export ▾** (JSON, Image (PNG), Shopping list…) · spacer · save status · Undo / Redo · units · **?** (keyboard shortcuts).

Gone from the header: the File menu, the wall name field, the Edit wall button, "Arrange automatically". The problem dialog and file picker from `FileMenu.tsx` stay, behind the new buttons.

## Copy

Every string this work adds or moves is written to tell a person what the thing is and what it is for: intentional, sharp, short. The rules:

- Say what it is in the person's words, not the app's: "Keep-clear area: nothing gets hung here", not "Exclusion zone".
- One idea per line. A step's intro is one sentence; a field's help is a clause.
- Name the consequence when there is one ("Pieces are arranged around doors and switches").
- Buttons are verbs that say what happens ("Add to my frames", not "OK").
- No filler ("simply", "just", "please note"), no exclamation marks.

Places that need it, at least: each step's title and one-line intro; step 0's two choices and each room's name and one-line description; layout area versus keep-clear area; each Look setting; My frames' Placed / Not placed and its empty state; the step 4 placeholder; the sidebar's four summary rows; the Export items; the tooltips on disabled controls.

## Stages

Each stage leaves the app working: it typechecks, lints, builds, and has been looked at in the browser. No tests are written, changed or run (see Non-goals). Each stage ends with a note of the test files it has made stale, kept in one list for the owner's test pass.

1. **Header and left side.** File menu to buttons; remove "Arrange automatically" and Layers; canvas keyboard selection; library full height; wall-feature illustrations.
2. **Right sidebar.** The three views; wall name, duplicate, delete; Arrange and Fill as above; per-section Edit opening the existing Edit wall panel for now.
3. **Steps.** The step framework, steps 0–3 and 6, single-step edit, the eight rooms, `setup`.
4. **My frames.** `unplaced`, schema 9, the tab, unplace-on-remove, Fill reading both.
5. **Steps 4 and 5.** The placeholder and the add-a-piece workflow; `FramePicker` retires. A last pass over all copy.

## Left to the builder

- Component and file names; how the step panels share a frame.
- Room dimensions, feature positions and Looks for rooms 2–8.
- Canvas keyboard details and the accessible names of pieces.
- The drawings themselves, in objectArt's manner.
- The exact strings, within the Copy rules.

## Decisions the owner confirmed (2026-12-04)

- Step 2's features library replaces the left sidebar during onboarding as well as in edit.
- Removing an owned piece from the wall keeps it in My frames as not placed.
- Added pieces go straight onto the wall beside the last one; no engine arrange.
- No Skip in onboarding; "Start with a prebuilt room" is the way out of building a room. Old walls count as set up.
- Step 0 replaces the example/blank starting-point choice.
- The eight rooms, with furniture as named keep-clear areas and TVs/shelves as locked items.
- Steps 1 and 2 both open the wall's undo history; only step 2 opens features. Area edits undo in both places.
- Fill uses unplaced owned frames; ones that do not fit stay unplaced.
- `setup` is schema 9 and `unplaced` schema 10; Finish is not an undo step.
- Scan import is left exactly as it is.
- No tests in this work.

## Mine, not yet seen by the owner

- "Add" after setup places pieces on the wall the same simple way as onboarding (the owner had agreed to leaving them not placed, when the alternative was an engine arrange; with no engine there is no reason for the two to differ).
- A wall that is not set up reopens in onboarding on load, since nothing can skip it.
