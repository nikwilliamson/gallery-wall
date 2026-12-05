# Gallery Wall Planner — PRD

Dec 1, 2026 · Nik Williamson · Source: https://claude.ai/artifact/HqcryEF2H7N4md3RNuyZhC

## Summary

The tool is a browser-based, to-scale 2D planner. You model a real wall, arrange frames, shelves, a TV and objects on it, and get exact nail positions to hang from. Working name: **Salon**, after salon-style hanging.

The problem: gallery walls fail at the measuring stage, not the taste stage. People lay out paper templates on the floor, forget the light switch, and put 14 holes in drywall to fix one row. Existing tools are either mood-board apps with no real dimensions or full room planners where the wall is an afterthought.

v1 is a personal tool. Once it has worked on a real wall, it ships as a free static app on GitHub Pages for anyone planning one wall with 5–30 pieces. Designers and framers can use it the same way, with a share link instead of accounts.

## Goals, non-goals, success criteria

The v1 bar: a user can model a wall that has a door, a switch and a vent, lay out 12 frames around them, and hang them from the printed guide. Nothing should end up more than 1/8" off the plan.

**Goals**

- Dimensional truth: every object has real-world size, and every position is in real units from a real datum.
- Fast arrangement: auto-distribute gets you to a good starting layout in one click, and manual tweaks never fight the engine.
- Hangable output: the plan turns into nail positions measured from landmarks you can find with a tape measure.

**Non-goals for v1**

- 3D room view, multiple walls or corners. One flat wall at a time.
- Photo-realistic rendering, AR or camera-based wall measuring.
- A marketplace or buying frames in the app.
- Accounts and collaboration. Local-first, with share by link or export.

**Success criteria**

- Time from blank to first complete layout: under 10 minutes for 10 pieces.
- Hang-guide accuracy: positions computed to 1/16", displayed rounded to 1/8".
- No silent overlaps: every collision with an obstruction or another piece is flagged.

## Core concepts and data model

Everything on the wall is a rectangle, or a shape with a rectangular bounding box, in wall coordinates. The origin is the bottom-left corner of the wall at floor level, units are inches internally, and +y points up. All objects fall into three classes with different rules.

| Class | Examples | Movable | Counts in auto-distribute | Collision behavior |
| --- | --- | --- | --- | --- |
| Wall | Width, ceiling height, baseboard, crown, chair rail | No (edited in wall settings) | Defines bounds | Hard boundary |
| Fixture | Door, window, outlet, switch, thermostat, vent, sconce | Yes, but not part of the layout | No | Hard keep-out plus clearance margin |
| Gallery item | Frame, canvas, mirror, TV, shelf, sculpture, generic shape | Yes | Yes, unless locked | Soft: warns on overlap, never blocks |

**Shared item fields:** `id`, `type`, `x`, `y` (center), `width`, `height`, `rotation` (0/90 only in v1), `locked`, `groupId`, `label`, `zIndex`.

**Hanging-hardware fields** on gallery items: `hangPoints[]`. Each one is an offset from the item's top edge: one centered wire point (with wire drop), two D-rings, a French cleat, or a keyhole. This is what makes the nail guide correct, because a 16" frame on wire hangs 2–3" lower than its top edge suggests.

**Groups** are a first-class entity: `{ id, name, memberIds, locked, layoutMode }`. A group has its own bounding box and can be moved, locked and auto-distributed as a unit or internally.

**Constraints** sit on the wall document: `minGap` (default 2"), `edgeMargin`, `fixtureClearance` (default 3"), `centerlineHeight` (default 57").

## Functional requirements

### Wall setup

- Set the wall width and ceiling height. The ceiling height can be measured at the left and right edges, which handles sloped and vaulted ceilings in v1.5.
- Set the wall color, for contrast preview only.
- Trim: baseboard height, an optional crown molding depth, and an optional chair rail or wainscot height. Trim zones count as keep-out by default.
- Units are imperial (fractional inches) or metric. The display unit switches globally, and storage stays in a single canonical unit.

### Doors and windows

- Door: width, height and x position. It always sits on the floor, and has an optional casing width. A swing-side setting that warns about frames in the door's swing arc is a later add.
- Window: width, height, sill height and x position, with an optional casing width.
- Both render with their casing and count as hard keep-outs plus `fixtureClearance`.

### Fixtures (not part of the gallery)

- Presets with real default sizes: single or double switch plate, outlet, thermostat, HVAC supply and return vents, sconce, smoke detector, doorbell chime. Each one is editable.
- A custom fixture is any rectangle or circle with a name.
- Fixtures are excluded from selection-all and auto-distribute, and render visually subdued.

### Gallery item types

| Type | Key properties | Notes |
| --- | --- | --- |
| Frame | Outer W×H, frame width, frame color, mat color, mat width (uniform or top/side/bottom), optional label | Opening = outer size minus frame minus mat; show it computed |
| Canvas or unframed | W×H, depth, optional floater frame | Same as frame with mat off |
| Mirror | W×H or diameter, frame color | Rect, round or oval |
| TV | Diagonal size → W×H by aspect, bezel, mount type (flat or tilt), outlet or cable box location | Presets for 43–85". A gallery item like any other; lock it once it's placed |
| Shelf | Length, depth, bracket positions, optional items on top | Items on a shelf are children of it and move with it |
| Sculpture or object | Shape (rect, circle, ellipse, rounded rect, polygon, arch, capsule, sunburst, freeform), W×H, projection depth | Real pieces come from `items/wall-objects.json`; depth matters for shelves and hallway clearance |

### Framing presets

- A frame color palette (black, white, natural oak, walnut, gold, silver, custom hex) and a mat palette (bright white, off-white, black, custom).
- A library of standard sizes (5×7 through 24×36 and A-series) with common mat openings.
- Bulk edit: select N frames and set the frame color, mat color or mat width at once. This matters most for a uniform grid.

## Layout tools

### Auto-distribute

This is the feature that makes or breaks the product, so it gets a real spec. Auto-distribute arranges the unlocked items in a selection or group inside a **layout zone**, treating locked items and fixtures as obstacles.

- **Layout zone:** by default, the largest clear rectangle centered on `centerlineHeight`, between the trim and fixture keep-outs. The user can draw or resize it. The zone is what people actually mean by "the gallery area".
- **Modes** (pick one per run):
  - **Grid:** rows and columns with uniform gaps. Best for same-size frames. Snaps to the closest rows×cols that fits the zone's aspect.
  - **Salon:** packed, mixed sizes, with a uniform gap between neighbors. Largest piece anchors near the zone center, and the outer edge is kept roughly even.
  - **Row:** a single line aligned by center, top or bottom. Covers the shelf-ledge and over-the-sofa cases.
  - **Symmetric:** mirror pairs across a vertical axis, with a center anchor piece. Needs pieces in matching pairs and falls back to Salon with a warning.
- **Gap:** one `minGap` value is used everywhere, because consistent gaps read as intentional. Grid can override it per axis.
- **Determinism:** the same input gives the same output. **Shuffle** re-runs Salon with a new seed, and the last 10 results can be undone.
- **Fit failure:** if the pieces can't fit, show how much they overflow and suggest a smaller gap or a bigger zone. Never place items on top of fixtures to make them fit.
- **Scope:** run it on the whole wall, a selection or a group. Running it on a group lays out only that group's internals, and the group's bounding box stays where it is.

### Grouping

- Cmd/Ctrl+G groups and Shift+Cmd/Ctrl+G ungroups. Groups can be named and nested one level deep in v1.
- Clicking selects the group and double-clicking enters it to edit a member. This is the Figma model, and users already know it.
- A group can carry its own layout mode, so "sofa cluster = Salon, hallway row = Row" can live on the same wall.

### Locking

- Lock pins position and size. A locked item can't be dragged, nudged or auto-distributed, and still accepts style edits (frame color, mat).
- A lock icon shows on hover and in the layers list. Locking a group locks its members' relative positions too.
- Items with a fixed mount (an existing anchor, a cleat already on the wall) default to locked. Everything else, the TV included, starts unlocked.

### Selection and direct manipulation

- **Drag and drop everything:** frames, shelves, the TV, sculptures, groups and fixtures all move by dragging on the canvas. Locked items can be selected but not dragged.
- **Drag from the library:** dropping a frame size, TV preset or fixture onto the wall adds it at the cursor, already snapped.
- **Multi-select:** Shift-click adds or removes an item, a marquee drag on empty wall selects what it touches, and Cmd/Ctrl+A selects every unlocked gallery item. Fixtures only join a selection when clicked directly, so a marquee never grabs a light switch.
- **Moving a selection:** a multi-selection drags as one unit with a combined bounding box and a live readout of its size and position. The inspector shows shared values and "Mixed" where they differ, which is how bulk frame and mat edits work.
- **Resize:** handles on a single selection, aspect ratio locked by default for frames, mirrors and TVs. Snaps to the standard-size library while dragging.
- **Duplicate:** Alt/Option-drag copies the selection, and Cmd/Ctrl+D repeats the last offset. That makes a uniform grid a two-step job.
- **Implementation:** pointer events, so mouse, trackpad and touch all work. Each drag commits a single undo step.

### Snapping and alignment

- Smart guides snap to edges and centers of neighbors, the wall centerline, the zone center, fixture edges and `centerlineHeight`.
- Live gap readout between the selected item and its nearest neighbors on all four sides.
- Align and distribute act on the current multi-selection. Align left, center, right, top, middle or bottom, either to the selection bounds or to a key object (the last item clicked, as in Illustrator). Distribute horizontally or vertically by equal gaps (the default, since gaps are what the eye reads) or by equal centers. Align also works on a single item against the wall or the layout zone.
- Arrow keys nudge by 1/8", and Shift+arrow by 1".

## Outputs

The hang guide is the actual product. The canvas is just how you get there.

- **Hang guide view:** toggle the canvas to show only nail or anchor points, each one labeled with its distance from the floor and from the nearest reference edge. A reference edge can be the left wall edge, a door casing or a window casing. The user picks the reference, because "14 3/8" right of the door casing" beats "87 1/4" from the left wall" when furniture is in the way.
- **Hang order:** a suggested sequence that starts with the anchor piece and works outward, so a mistake doesn't cascade.
- **Printable PDF:** a full-wall overview plus one row per item (thumbnail, size, hardware, nail coordinates). Letter and A4.
- **1:1 paper templates:** tiled PDF pages per item at true scale, with the nail point marked, for the tape-it-to-the-wall method.
- **Shopping list:** frames by size and color, mats, and hardware counts by type.
- **Export and share:** PNG image of the wall, a JSON document for backup and import, and a read-only share link that encodes the document in the URL fragment so it needs no backend.

## UX and technical approach

Recommendation: a local-first React + TypeScript SPA with an SVG canvas, shadcn/ui for the panels, a pure layout engine in a Web Worker, and Zustand + Immer for document state. No backend in v1.

**UX**

- Three-pane layout: a left panel for the library and layers, the center canvas, and a right panel for the inspector.
- Onboarding is a wall wizard (width, height, trim, then "add the doors, windows and switches on this wall"). An empty wall with no fixtures is how bad plans get made.
- Visual layering, from back to front: wall, trim, fixtures (subdued), layout zone (dashed), gallery items, then guides and measurements.
- Collision states are visible at all times: amber for under `minGap`, red for overlapping a fixture or trim.
- A real-world scale cue, such as a 6' person silhouette or a sofa outline, can be toggled on. It's cheap to build and it fixes the most common mistake, which is art that's too small for the wall.

**Technical**

| Concern | Choice | Why |
| --- | --- | --- |
| Rendering | SVG via React | Dozens of objects, not thousands. SVG gives crisp print, hit-testing, text and accessibility for free. Canvas or R3F is overkill here |
| State | Zustand + Immer, with patches recorded for undo/redo | Cheap undo history and easy serialization |
| Units | Store as integer 1/16" (or 0.5 mm), and format at the edge | No float drift, so the hang guide stays exact |
| Layout engine | Pure TS functions `(items, obstacles, zone, opts) => placements` in a Worker | Testable with Vitest, deterministic, never blocks drag |
| Salon algorithm | Skyline or maxrects bin packing seeded from the center, then a few relaxation passes to even the gaps | Good enough, fast, and explainable. Skip physics sims |
| Persistence | IndexedDB autosave plus JSON import/export | Local-first; accounts can come later |
| PDF | Generated client-side from the same SVG | One source of truth for screen and print |

The layout engine and the geometry/units module should be headless packages with their own tests. They hold all the real logic, and they'd survive a UI rewrite or a move to a native app. Hosting is a Vite static build deployed to GitHub Pages by a GitHub Action. Set Vite's base to the repo path, use hash routing, and keep share links in the URL fragment so nothing needs a server.

## Phasing

v1 ships when a real wall hangs within 1/8" of the plan.

1. **v0 · Engine** — units + geometry, Grid and Row modes, Vitest suite, debug UI only.
   - **Gate:** 12 items placed around 3 fixtures with 0 overlaps.
2. **v1 · Planner** — wall wizard and trim, fixtures and all item types, framing + bulk edit, selection / align / group / lock / snap, Salon + Symmetric modes, hang guide + PDF.
   - **Gate:** a real wall hung within 1/8" of the plan.
3. **v1.5 · Polish** — artwork photos, 1:1 paper templates, shopping list, share link, sloped ceilings.
4. **v2 · Expand** — stair walls, multiple walls, accounts and sync.

Build the engine headless first, because auto-distribute is the riskiest part and the easiest to test without a UI. v1 is everything listed above. Photos, templates and sharing follow once the core loop is proven on a real wall.

## Decisions

Everything that shapes the architecture is settled, so v0 can start.

- **Audience:** a personal tool first. Once it works on a real wall, it ships as a free static app on GitHub Pages. That means no accounts and no backend.
- **Scope:** one flat wall per document in v1. Stair walls stay in v2.
- **TV:** a gallery item like any other, which can be locked. Auto-distribute never moves a TV, locked or not: it arranges around it and keeps 6" clear of it.
- **Artwork images:** not in v1. Frames show the mat opening as a neutral fill with an optional text label. Photo upload stays a later add.
- **Shelves:** containers. Items placed on a shelf become its children, sit on its top surface and move with it. Row mode lays them out along the shelf with their own gap. At wall level, a shelf and its contents count as one unit in auto-distribute.
- **Weight and anchors:** out of scope. The tool tracks hanging hardware type and position but doesn't recommend anchors.
- **Photo of the wall as a backdrop:** out of scope. The wall wizard is the only way to model the wall.
- **UI kit:** shadcn/ui (Radix + Tailwind) for panels, the inspector, menus and dialogs. The canvas is custom SVG. It's quick to build, accessible by default, and the code is yours to restyle.
