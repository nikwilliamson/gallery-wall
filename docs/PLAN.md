# Salon — implementation plan for v0 (Engine), v1 (Planner) and v1.1 (Hang guide)

## Context

`docs/PRD.md` specifies Salon, a to-scale gallery wall planner whose real product is a hang guide accurate to 1/8". The repo is empty apart from `docs/` (no git, no code; pnpm is not installed locally). This plan covers v0 and v1 only. v1.5 and v2 appear only where a choice made now would make them expensive.

**Scope change, 2026-12-01:** the whole hang guide (hang hardware, hang guide view, hang order, PDF) and the real-wall gate move out of v1 into a follow-on phase, **v1.1 · Hang guide**, which runs before the PRD's v1.5. This overrides the PRD's v1 gate. v1 now ends at a working planner; section 3 has the new gate.

**Scope change, 2026-12-01 (2):** the layout zone is removed. Frames can and should go around doors. This overrides the PRD's "Layout zone" and the parts of this plan built on it:

- There is no drawn or user-editable zone. LAYOUT-1 and LAYOUT-2 are dropped, and A-6 no longer applies.
- Auto-distribute works on the **layout area**: the wall inset by `edgeMargin` and by keep-out trim. Doors and windows are obstacles like any other fixture, so pieces can be placed above and beside them.
- The engine's `zone` argument stays; the app passes the layout area (or a group's bounding box for a group-scope run, A-15). The "use the wall zone instead" fallback in A-15 becomes "use the whole wall".
- Snapping targets (SNAP-1) and single-item align (SNAP-3) use the wall and the layout area in place of the zone. M1.9 loses its zone-drawing tool and "grow zone" action; a fit failure suggests a smaller gap or fewer pieces.
- `doc.zone` stays in the schema, unused, to avoid a migration. `defaultZone` stays in `packages/geometry`, unused by the app.
- Open consequence for Salon: a door-height obstacle splits the area, so packing must treat "beside the door" and "above the door" as usable space. The S1 spike assumed a zone that excluded the door.

**Scope changes, 2026-12-01 (3):** requested during the build.

- **Wall features are locked outside wall setup.** Doors, windows and fixtures can only be added, moved, edited or removed while the Wall setup panel is open; in planning they are read-only and the library shows gallery pieces only. This overrides FIX-4 and SEL-1 for fixtures.
- **Position references.** Every piece and wall feature is positioned by an edge by default (left edge from the left wall, bottom edge from the floor) and can be switched per object to the opposite edge or the center. The choice is saved in the optional `WallDoc.positionRefs`; no schema version bump.
- **Folding doors.** Doors have an optional `style`: hinged, folding, or double-folding. Additive; no schema version bump.
- **TV pulled forward** from M1.12. M1.12 now covers shelves and sculpture/object pieces only.

**Scope changes, 2026-12-02 (4):** requested by the owner after the first real use.

- **The default centerline is 58".** `DEFAULT_CONSTRAINTS.centerlineHeight` is 58" (928 sixteenths). This overrides the PRD's 57" wherever it is given as the default. Walls already saved keep the value they were saved with: there is no migration. The engine's own fixtures and tests that pass 57" explicitly are not "the default" and are unchanged.
- **A new wall is the example room.** The first run and File → New wall start from `createDefaultWall()` (`apps/web/src/doc/defaultRoom.ts`): a 280" × 99" wall with a 6" baseboard, two doors (one of them double folding), a switch, a thermostat, a return vent and a mounted TV, locked, as its only piece. No frames. The room is written out in code; nothing is loaded at run time. `createEmptyDoc()` is still the blank 12' × 8' wall, which onboarding offers as "Start from a blank wall" and which the tests start from.
- **Edit wall is one panel, and onboarding has two steps.** This replaces the four-step wall wizard of M1.2 and WALL-5.
  - *Edit wall* (the top bar's button, and the button on the inspector's wall summary or on a selected wall feature) docks one panel in the inspector's place with every wall control in a single column: size and colour, trim, spacing, then the wall features, the selected one unfolded to all its fields. Done, the top bar's button and Escape close it. There are no steps. The planning inspector no longer has the wall's settings: with nothing selected it shows "Arrange automatically" and a read-only summary of the wall with an "Edit wall" button.
  - *Onboarding* runs for a wall made in this visit. Step 1, "Set up your room", is the Edit wall controls with two starting points above them (the example room, or a blank wall; swapping asks first once the wall has been changed). Step 2, "Choose your frames", is a picker: a quantity from 0 to 20 for every library piece, a portrait/landscape toggle on each frame size, custom frame sizes, a cap of 60 pieces, and "Arrange them on the wall for me". "Add to wall" makes the pieces and, with that ticked, runs Salon over the whole wall: one undo step for both. Either step can be skipped. A reload does not resume onboarding.
  - Wall features are still locked outside these two places (`canEditFixtures`, which reads the one wall-edit store: Edit wall, and onboarding's first step).
- **Distances are measured to everything, and wall features snap.** A gap readout goes to the nearest thing on each side whatever it is: a gallery piece, a wall feature (a door or window by its opening, as its position fields are) or the wall's edge. To a piece it is marked against the minimum gap, to a wall feature against the fixture clearance (kept from the casing, so the mark agrees with the collision warning), to a wall edge not at all. While the wall is open for editing, a dragged wall feature shows the same four readouts, and so does a selected one at rest; and it snaps like a piece does, to the other features' edges and centers, the pieces' edges, the wall's center, the layout area and the centerline. Doors snap across the wall only. There is no sticky standard gap between two wall features: nothing says how far apart they should be. This extends SNAP-1 and SNAP-2, which were written for pieces alone, and overrides the M1.6 note that fixtures never snap.
- A piece added by a click on the library (or by the picker with arranging off) now keeps the minimum gap from a **locked** piece, as it keeps the clearance from a wall feature: in the example room it would otherwise land on the TV.

**Interaction fixes, 2026-12-02 (5):** from a code review and a QA pass on the live site.

- **Undo history is partitioned by mode.** Every undo entry is tagged when it is committed: a WALL edit (made while the wall is open for editing, or changing the wall, its trim, the spacing rules or a wall feature) or a PLANNING edit (everything else; onboarding's "Add and arrange N pieces" is one). History stays one linear list, so nothing is reordered: Undo and Redo are simply refused while the next entry belongs to the other mode. In planning the button is disabled with "Open Edit wall to undo changes to the wall."; with the wall open, "Close Edit wall to undo changes to your pieces."; the keys say the same over the canvas. The tags live beside the document store, in `apps/web/src/store/historyModes.ts`. This overrides the earlier rule that undo steps back through wall-feature edits while planning.
- **A gesture works from the wall as it was when the pointer went down.** While a pointer gesture is in flight, keyboard commands that change the document or the selection wait, an auto-arrange result that lands is dropped (the panel goes back to idle; run it again), and if the document changes anyway the gesture is cancelled with nothing committed.
- **Space + drag pans wherever keyboard focus is.** Space is followed at the window. In a text field it still types a space and on a button, checkbox or radio it still works the control (the keystroke is not cancelled and the grab cursor is not armed), but a primary press on the canvas while the key is down always pans, and takes focus to the canvas.
- **Escape is Escape whatever modifiers are held**, so it cancels an Alt-drag copy, a Shift or Alt resize and a Cmd/Ctrl no-snap drag.
- **Shift- or Cmd/Ctrl-click on a wall feature only toggles it** in or out of the selection, on the canvas and in Layers: it no longer leaves an entered group or drops what is selected in it.
- **Wall features stay on the wall, casing included.** A typed position that would put one off the wall is refused with a reason, and a drag stops with the casing at the wall's end (it used to stop with the opening there). The wall can still be made smaller under what is on it: nothing is moved or deleted, each feature that no longer fits is flagged "Off the wall" in the Wall features list and on the canvas, and a line under Size counts the features and pieces outside. The wall's height is validated against its trim.
- **Hover-to-measure.** With something selected, hovering another piece or wall feature shows the distance between the two in place of the selection's four gap readouts: one line when they are side by side or one above the other, the gap across and the gap up for a diagonal pair (drawn from the selection's nearest corner, with dashed extensions back to the hovered object's corner), and an "Overlapping" tag when they overlap. A door or window is measured to its opening. `apps/web/src/interaction/measure.ts`.
- **Auto-arrange hints follow the scope.** Shuffle and "Layout N of M" are read from a result still on show from a run on that same scope (a selection run stores nothing on the wall); the whole wall falls back to its stored mode for Shuffle. With no such result (after an undo, or a reload) there is no layout count at all: "of up to 16" is no longer shown.
- **A piece added by a click looks beyond the centerline row.** When that row has no clear spot, the search goes on along the rows above and below it, nearest first, the piece's height plus the minimum gap apart. New pieces still step 1" along over unlocked pieces already there: that part of the rule is unchanged.

**Scope change, 2026-12-02 (6):** layout areas come back, as optional and plural. This overrides the 2026-12-01 (2) entry where it removes user-editable areas. That entry used "layout area" for the wall inset by `edgeMargin`. In the UI the name now belongs to the areas below; in code the inset is still `selectLayoutArea`, and the part of it automatic arranging may use is `selectArrangeArea`.

- **Layout areas and keep-clear areas.** A wall can hold several named layout areas and keep-clear areas. The entity is called an area in code and UI (`doc.areas`, `data-kind="area"`); "zone" keeps its existing meanings. With no areas a wall behaves as before.
- **Whole-wall arrange with areas.** On a wall with layout areas, a whole-wall arrange sends each piece to the area it fits best and arranges every area, as one undo step. A single area can also be arranged on its own, with its own mode, seed and gap. Overlapping layout areas are skipped with a warning.
- **Suggest areas** proposes areas from the clear stretches between doors and windows. The example room ships with two: "Between the doors" and "Right of the door".
- **Keep-clear areas** are obstacles to automatic arranging. A piece that overlaps one gets an amber warning. They are not wall features, and exports leave them out.
- **Schema version 3** adds `areas`, `areaOrder` and `constraints.ceilingMargin`. A saved wall migrates with `ceilingMargin` equal to its `edgeMargin`, so it arranges as before. A new wall defaults `ceilingMargin` to 12".
- **Ceiling margin** applies to automatic arranging only. Manual placement, snapping and readouts ignore it. This overrides the ceiling part of A-10, which put the ceiling under `edgeMargin`.
- **A TV keeps 6" from other pieces.**
- **Salon with a staying piece.** No frames go above a door-height centerpiece. A staying piece (locked, or outside the run) is composed with: it is the centerpiece when it sits on the zone's center line; otherwise the cluster stands beside it at its clearance and shares a line with it. Write-up: `docs/spikes/salon-locked.md`.
- **Salon arrangement quality (2026-12-02 and 03).** Arrangements are centred by the frames' visual centre (not their box, and not counting a staying TV) on the centerline; clusters grow from a focal piece (the largest frame, or a staying piece), more reluctantly downward; a frame centred under the low line (centreline less 18") is charged in placement and in the score, with no hard floor; lines that run through a cluster earn credit and an accidental bottom run costs; every pool holds a banded (lined) and a greedy (organic) family; the pool is a function of the set of pieces, not their order; pool rules (`centredFirst`, a thin-pool extension, `clearOfPiece`, `heldTogether`, look-alike removal, `cleanFirst`) shape what Shuffle walks; over layout areas Shuffle walks combinations and counts them honestly. Measured on the example room by `packages/layout/test/exampleRoom.test.ts`: of the plan's 22 target rows, 9 are met, 12 are not (among them no frame below 40" in 90% of 12-frame layouts, now 0.72; the 18-frame low mean, now 1.84 against 1.5; centring within 1" between the doors, now 0.59 against 0.8; 8 distinct layouts beside the TV, now 3) and 1 is met in a revised form. 24 frames exceed the example room's eye-level wall. Write-up, the target table, the engine as it is and its known limits: `docs/spikes/salon-arrange-quality.md`.
- **Considered and dropped after salon-r3:** anchoring off center, and scoring the outline as bottom plus one side. The banded layouts and the outline term from r3 cover the intent.
- **Not in this change:** furniture, a design-check panel, and a full-wall salon.

**Status, 2026-12-02:** v1 feature work is complete, pending the gate. M1.0–M1.4, M1.6–M1.13 and M1.15 are built (M1.5 and M1.14 moved to v1.1). What is left of v1 is the gate itself (`docs/gate-v1.md`): the Playwright journey passing on the **deployed** build, then the timed manual pass. The journey passes on the local build; against the site as deployed before M1.15 it passes up to the reload and stops at File → Export JSON, which that build does not have.

M1.15 added:

- **Scale cue (WALL-6).** A 6' person or an 84" × 34" sofa, switched on from the canvas controls, drawn behind the pieces. It drags along the floor, is never selected and never an obstacle, and is a per-wall preference in localStorage, not part of the document.
- **File menu (A-28, OUT-7).** New wall, Open recent, Rename, Duplicate wall, Delete wall, Import JSON, Export JSON. An import is always saved as a new wall with its own id. Undo history is per wall, per visit: it is cleared on a switch.
- **PNG export (OUT-6, the stretch item).** File → Export image: the wall, trim, wall features and pieces with no editing marks, 3000 px on the long side with a 2% white margin, capped at 16 megapixels.
- **Keyboard and accessibility.** The Layers panel is the keyboard's way to the pieces (arrows between rows, Enter selects, then the usual shortcuts act on it). A shortcuts dialog (`?`) generated from the keymap. Collisions are told apart by more than colour (solid red, dashed amber; a dot or a ring in Layers; in the row's accessible name). Contrast fixes, reduced motion, and an axe run in the e2e suite with no serious or critical finding.
- **First run.** A hint on an empty wall, the wall's name in the tab title, a favicon.
- **The gate.** `apps/web/e2e/gate.v1.spec.ts`, runnable against the deployed site with `pnpm --filter @salon/web e2e:deployed`.

Earlier notes. M1.11: a group with a locked piece in it is held whole (it moves rigidly or not at all); a piece is moved from one group to another by ungrouping and regrouping, not by dragging its Layers row; a group does not rotate or resize. Salon (M1.10) meets its engine contract and time budget, but by a strict count fewer than 3 of the top 5 layouts are hangable on five of the eight test walls; see `docs/spikes/M1.10-salon.md`.

**v1 gate closed, 2026-12-02.** The automated gate journey passes on the deployed build and the owner reported the manual pass as done ("works well"); see `docs/gate-v1.md`. The timing and piece count of the manual pass were not recorded. Also merged the same day: the third Salon quality round (`docs/spikes/salon-r3.md`), which trades some gap uniformity between rows for tidier rows and columns.

---

## 1. Spec audit

### 1.1 Requirement checklist

Phase column: the release that delivers it. `—` = out of scope for this plan.

| ID | Requirement | Phase |
| --- | --- | --- |
| **WALL-1** | Wall width and ceiling height; height stored per side (left/right) | v1 (sloped UI v1.5) |
| WALL-2 | Wall color for contrast preview | v1 |
| WALL-3 | Trim: baseboard height, optional crown depth, optional chair rail/wainscot height; keep-out by default | v1 |
| WALL-4 | Imperial fractional or metric display, switched globally; one canonical storage unit | v0 (lib), v1 (UI) |
| WALL-5 | Wall wizard onboarding: width, height, trim, then doors/windows/switches | v1 |
| WALL-6 | Toggleable scale cue (6' person, sofa outline) | v1 |
| **OPEN-1** | Door: width, height, x; on the floor; optional casing | v1 |
| OPEN-2 | Window: width, height, sill height, x; optional casing | v1 |
| OPEN-3 | Doors/windows render with casing; hard keep-out plus `fixtureClearance` | v1 |
| OPEN-4 | Door swing warning | — (later) |
| **FIX-1** | Fixture presets with real default sizes, each editable | v1 |
| FIX-2 | Custom fixture: named rect or circle | v1 |
| FIX-3 | Fixtures excluded from select-all and auto-distribute; rendered subdued | v1 |
| FIX-4 | Fixtures movable by drag; join a selection only by direct click | v1 |
| **ITEM-1** | Shared fields: id, type, position, size, rotation (0/90), locked, groupId, label, z-order | v1 |
| ITEM-2 | Frame: outer size, frame width/color, mat color/width (uniform or top/side/bottom), label; computed opening shown | v1 |
| ITEM-3 | Canvas/unframed: size, depth, optional floater frame | v1 |
| ITEM-4 | Mirror: rect, round or oval; frame color | v1 |
| ITEM-5 | TV: diagonal → W×H, bezel, mount type, outlet/cable box location; presets 43–85" | v1 |
| ITEM-6 | Shelf: length, depth, bracket positions; child items sit on top and move with it | v1 (brackets as hang marks v1.1) |
| ITEM-7 | Sculpture/object: rect, circle, ellipse, rounded rect, polygon; projection depth | v1 |
| ITEM-8 | `hangPoints[]`: wire (with drop), two D-rings, French cleat, keyhole | v1.1 |
| **FRAME-1** | Frame and mat color palettes plus custom hex | v1 |
| FRAME-2 | Standard size library (5×7 … 24×36, A-series) with common mat openings | v1 |
| FRAME-3 | Bulk edit frame color, mat color, mat width across a selection | v1 |
| **LAYOUT-1** | Default layout zone: largest clear rectangle centered on `centerlineHeight` | v0 |
| LAYOUT-2 | User can draw or resize the zone | v1 |
| LAYOUT-3 | Grid mode: rows × cols, uniform gaps, closest fit to zone aspect | v0 |
| LAYOUT-4 | Row mode: one line aligned center/top/bottom | v0 |
| LAYOUT-5 | Salon mode: packed mixed sizes, uniform gap, largest near center, even outer edge | v1 |
| LAYOUT-6 | Symmetric mode: mirrored pairs, center anchor, falls back to Salon with a warning | v1 |
| LAYOUT-7 | One `minGap` everywhere; Grid may override per axis | v0 |
| LAYOUT-8 | Deterministic; Shuffle re-seeds Salon; last 10 results undoable | v0 (determinism), v1 (Shuffle) |
| LAYOUT-9 | Fit failure reports overflow and suggests smaller gap or bigger zone; never places on fixtures | v0 |
| LAYOUT-10 | Scope: whole wall, selection, or group (group bbox stays put) | v1 |
| LAYOUT-11 | Locked items and fixtures are obstacles | v0 |
| LAYOUT-12 | Shelf plus contents is one unit at wall level; Row lays out children along the shelf with its own gap | v1 |
| LAYOUT-13 | Engine runs in a Web Worker and never blocks drag | v0 |
| **GROUP-1** | Cmd/Ctrl+G, Shift+Cmd/Ctrl+G; named; nested one level | v1 |
| GROUP-2 | Click selects the group, double-click enters it | v1 |
| GROUP-3 | Group carries its own layout mode | v1 |
| GROUP-4 | Group has a bbox; moves, locks and distributes as a unit | v1 |
| **LOCK-1** | Lock pins position and size; style edits still allowed | v1 |
| LOCK-2 | Lock icon on hover and in layers; group lock fixes members' relative positions | v1 |
| LOCK-3 | Fixed-mount items default to locked; everything else unlocked | v1 |
| **SEL-1** | Everything drags on the canvas; locked items select but don't drag | v1 |
| SEL-2 | Drag from library drops at the cursor, already snapped | v1 |
| SEL-3 | Shift-click toggle, marquee selects what it touches, Cmd/Ctrl+A = unlocked gallery items | v1 |
| SEL-4 | Multi-selection drags as one unit with a live size/position readout; inspector shows "Mixed" | v1 |
| SEL-5 | Resize handles on a single selection; aspect lock for frames/mirrors/TVs; snaps to size library | v1 |
| SEL-6 | Alt-drag duplicates; Cmd/Ctrl+D repeats the last offset | v1 |
| SEL-7 | Pointer events (mouse, trackpad, touch); one undo step per drag | v1 |
| **SNAP-1** | Smart guides: neighbor edges/centers, wall centerline, zone center, fixture edges, `centerlineHeight` | v1 |
| SNAP-2 | Live gap readout to nearest neighbors on four sides | v1 |
| SNAP-3 | Align ×6 to selection bounds or key object; single item aligns to wall or zone | v1 |
| SNAP-4 | Distribute H/V by equal gaps (default) or equal centers | v1 |
| SNAP-5 | Arrow nudge 1/8", Shift+arrow 1" | v1 |
| **OUT-1** | Hang guide view: nail points with distance from floor and from a user-picked reference edge | v1.1 |
| OUT-2 | Hang order from the anchor outward | v1.1 |
| OUT-3 | Printable PDF: wall overview plus one row per item; Letter and A4 | v1.1 |
| OUT-4 | 1:1 tiled paper templates | — (v1.5; spike in v1.1) |
| OUT-5 | Shopping list | — (v1.5) |
| OUT-6 | PNG export | see A-19 |
| OUT-7 | JSON export/import | v1 |
| OUT-8 | Share link in the URL fragment | — (v1.5) |
| **UX-1** | Three panes: library + layers, canvas, inspector | v1 |
| UX-2 | Layer order: wall, trim, fixtures, zone, items, guides | v1 |
| UX-3 | Collision states always visible: amber under `minGap`, red on fixture/trim | v1 |
| UX-4 | Undo/redo | v1 |
| **PLAT-1** | IndexedDB autosave | v1 |
| PLAT-2 | GitHub Pages via Actions, hash routing, Vite `base` | v0 |
| PLAT-3 | Headless packages with their own tests, zero React/DOM deps | v0 |
| PLAT-4 | Positions computed to 1/16", displayed rounded to 1/8" | v0 (lib), v1.1 (guide) |
| PLAT-5 | No silent overlaps: every collision flagged | v0 (engine), v1 (UI) |

### 1.2 Ambiguities, contradictions and proposed resolutions

Three of these change the data model (A-1, A-2, A-3). The rest are behavior choices the PRD leaves open.

| # | Issue | Resolution |
| --- | --- | --- |
| **A-1** | **Center position vs integer units.** PRD stores `x, y` as the center. With integer sixteenths, an item 81/16" wide centered on an integer has edges on half-units, so edges or centers must be fractional. | Store the **left/bottom corner plus width/height**, all integers. Center is derived. Center comparisons (snap, align) use doubled coordinates `2·x + w`, so they stay integer. A centered odd-width item can sit 1/32" off true center; that is below the 1/16" compute bar. |
| **A-2** | **Rotation and hang points.** A frame turned 90° keeps its hardware on what is now a side edge. | `rect` is always the as-hung bounding box; `rotation` only records content orientation. Rotating swaps w/h about the center and resets `hangPoints` to the type default with a "re-measure hardware" flag in the inspector (the reset and flag arrive with v1.1; in v1 `hangPoints` is always empty). Geometry and layout never see rotation. |
| **A-3** | **`hangPoints` is underspecified.** "Offset from the top edge" doesn't say what is measured. A picture hook's nail sits above where the wire rests; a cleat is a line, not a point; TVs and shelves hang from brackets. | Each hang point stores `x` from the item's left edge and `drop` from its top edge to the **bearing point** (where the hardware rests under load), plus `nailRise` for wall hardware whose nail is above the bearing point. Cleats add a `length` and produce a level line. Add kinds `sawtooth` (most common on off-the-shelf frames; costs nothing), `bracket` (shelf) and `mount` (TV plate). Wire drop is **measured by the user**, with an optional calculator from ring spacing and wire length. Confirmed by spike S2. Built in v1.1; v1 only carries the field. |
| A-4 | "Inches internally" (data model) vs "integer 1/16"" (technical table). | Sixteenths, per the locked stack. |
| A-5 | **Metric round-trip.** One sixteenth is 1.5875 mm, so typing 1001 mm stores 631 units and displays 1002 mm. | Confirmed: metric is a display mode with ±0.8 mm rounding, and the inspector shows the stored value after entry. All conversion goes through one module with a single `SX_PER_INCH` constant and the doc is versioned, so moving to a finer unit later is a multiply-everything migration. |
| A-6 | **Default zone.** "Largest clear rectangle … between fixture keep-outs" suggests the zone excludes fixtures, but auto-distribute "treats fixtures as obstacles", which means they can be inside it. | The default zone avoids **trim, edge margin and openings (doors/windows) with clearance**, and is vertically symmetric about `centerlineHeight`. Small fixtures (switch, outlet, vent, thermostat) stay inside it as obstacles. If the symmetric rectangle is under 24" on either side, drop the symmetry rule and take the largest clear rectangle that spans the centerline. Tie-break: area, then distance to wall center, then leftmost. |
| A-7 | "Hard keep-out" for fixtures vs "never blocks" for items. | Nothing ever blocks a manual drag. "Hard" binds only the engine, which never returns a placement inside a keep-out. |
| A-8 | Collision colors don't cover item-on-item overlap or being inside a clearance margin without touching the fixture. | **Red:** intersects another item, a fixture body, trim, or leaves the wall. **Amber:** closer than `minGap` to an item, inside `fixtureClearance`, or inside `edgeMargin`. |
| A-9 | "Gap" between diagonal neighbors is undefined. | One definition everywhere (engine, validator, UI): `separation = max(dx, dy)` of the axis gaps. Overlap when < 0; under-gap when < `minGap`. This is what inflating rectangles by half the gap enforces, so the engine and the warnings can't disagree. |
| A-10 | `edgeMargin` has no definition or default. | Minimum distance from gallery items to wall sides, ceiling/crown and trim. Default 3". |
| A-11 | Chair rail vs wainscot: one height field, two different keep-outs. | `mode: 'rail'` (a band, default 3" thick) or `'wainscot'` (everything below). Each trim has a `keepOut` toggle, default on. |
| A-12 | Shelf children: no `parentId` in the data model; no rule for how an item becomes a child. | `parentId` on the child, ordered `childIds` on the shelf. Dropping an item with its bottom edge within snap range of a shelf top adopts it; dragging it off releases it. Children store absolute rects and move in the same action as the shelf. Children have no hang points. Overhang past the shelf end is amber. |
| A-13 | "Nested one level" for groups. | A group may contain groups; those may not. `parentGroupId` on the group. |
| A-14 | Wall-level auto-distribute with an unlocked group: rigid unit or loose members? PRD says "as a unit or internally". | Confirmed: rigid unit (its bbox is one item), same as a shelf. "Internally" is the group-scope run. |
| A-15 | Group-scope run: "the bounding box stays where it is" but the result will have a different size. | Zone = the group's current bbox. Result is centered on the old bbox center. If it doesn't fit, the fit-failure dialog offers "use the wall zone instead". |
| A-16 | "Last 10 results can be undone": separate history or the normal stack? | Each run is one step on the normal undo stack (cap 200), which covers it. The seed is stored on the zone/group so a re-run reproduces. |
| A-17 | Grid with mixed sizes, a non-full last row, or a fixture inside the zone. | Cell = largest width × largest height, items centered in cells, last row centered. Cells that hit an obstacle are skipped; the rows×cols search prefers grids with no skipped cells. |
| A-18 | Symmetric: what "matching pairs" means and how pairs are arranged. | Pair = same as-hung W×H. At most one unpaired item, which becomes the anchor; otherwise fall back to Salon with a warning. Implementation: Salon-pack the anchor and one of each pair on the right half with the anchor on the axis, then mirror. If a fixture breaks the mirror, fall back. |
| A-19 | PNG export is in Outputs but in no phase. JSON export is also unphased; share link is in the stack list but phased v1.5. | JSON in v1 (it is the backup path and the test-fixture format). PNG is a stretch item in the last v1 milestone. Share link stays v1.5; v1 only reserves the fragment grammar (section 5). |
| A-20 | Hang reference: "nearest reference edge" and "the user picks". | Document default `auto` (nearest of left wall, right wall, casing edges), with a document-level override and a per-item override. Positions are always absolute from the reference, never chained, so display rounding can't accumulate. Built in v1.1. |
| A-21 | 1/16" compute vs 1/8" display loses up to 1/16" per number. | The engine quantizes placements to 1/8" (`quantum` option) and nudge is 1/8", so most positions display exactly. The hang guide (v1.1) has a 1/16" precision toggle. |
| A-22 | Zoom and pan aren't specified, and on touch a one-finger drag on empty wall is the marquee. | Fit-to-view by default. Wheel/pinch zooms, space-drag or two-finger drag pans, one-finger/primary drag on empty wall is the marquee. |
| A-23 | Round/oval/polygon shapes vs rectangle collision. | Collision and layout use the bounding box for every shape. Polygon in v1 is a regular n-gon or points normalized to the bbox, with no vertex editor. |
| A-24 | Depth ("hallway clearance") and TV outlet location have no behavior. | Stored and shown in the inspector; no logic in v1. |
| A-25 | "Fixed mount" has no field. | `mountFixed` toggle ("already on the wall") beside the lock control in v1; it moves next to the hardware fields in v1.1. Turning it on sets `locked`. |
| A-26 | `zIndex` per item invites ties. | The doc keeps an `itemOrder` array; z-order is the index. |
| A-27 | v0 is "debug UI only" but `main` must stay deployable. | The debug UI is the deployed app during v0 and stays at `#/debug` in v1. It doubles as the harness for the Salon spike. |
| A-28 | One wall per document, but nothing about several saved walls. | IndexedDB is keyed by doc id from the start; v1 UI is a File menu with New, recent walls, Import, Export. |
| A-29 | "PDF from the same SVG" doesn't name a mechanism. | Decided by spike S4 in v1.1. Either way, from v1 on, the canvas SVG uses presentation attributes from a theme object, not CSS classes, so it serializes cleanly to PDF and PNG. |

---

## 2. Architecture

### 2.1 Repo structure

```
gallery-wall/
├─ package.json  pnpm-workspace.yaml  tsconfig.base.json  eslint.config.js  vitest.workspace.ts
├─ .github/workflows/  ci.yml  deploy.yml
├─ docs/  PRD.md  PLAN.md  spikes/S1-salon.md … S4-pdf.md
├─ packages/
│  ├─ geometry/        @salon/geometry — tsconfig lib: ES2022 only (no DOM)
│  │  └─ src/  units.ts  parse.ts  format.ts  rect.ts  separation.ts  collision.ts
│  │           keepout.ts  zone.ts  snap.ts  align.ts  hang.ts  index.ts
│  └─ layout/          @salon/layout — depends on geometry only
│     └─ src/  types.ts  distribute.ts  row.ts  grid.ts  symmetric.ts  fit.ts
│              validate.ts  rng.ts  salon/{freeRects,place,relax,score,index}.ts
└─ apps/web/
   ├─ e2e/             Playwright smoke specs
   └─ src/
      ├─ doc/          types, zod schema, migrations, defaults, presets, selectors,
      │                toLayoutRequest.ts — pure TS, no React (lint-enforced)
      ├─ store/        docStore (commit/undo/redo), uiStore, transientStore, actions/
      ├─ worker/       layout.worker.ts, layoutClient.ts
      ├─ interaction/  machine.ts (pure reducer), tools/, keymap.ts
      ├─ canvas/       WallSvg, layers/, items/ (one renderer per item type), viewport.ts, theme.ts
      ├─ panels/       library/, layers/, inspector/
      ├─ wizard/  hangguide/  pdf/  persistence/  debug/  components/ui/ (shadcn)
      └─ main.tsx  routes.tsx
```

Dependency direction is one-way: `geometry ← layout ← apps/web`. It is enforced three ways: package `tsconfig` omits the DOM lib, ESLint `no-restricted-imports` bans `react*` in `packages/**` and in `apps/web/src/doc/**`, and each package's `package.json` lists no React dependency.

The document model lives in `apps/web/src/doc/` because the stack fixes three workspaces. It is kept React-free so that extracting it to `packages/doc` for a native app or v2 is a file move.

### 2.2 Core types

```ts
// ── packages/geometry ─────────────────────────────────────────────
declare const sxBrand: unique symbol;
/** Integer sixteenths of an inch. */
export type Sx = number & { readonly [sxBrand]: true };
export const SX_PER_INCH = 16;
export type UnitSystem = 'imperial' | 'metric';

export interface Pt   { readonly x: Sx; readonly y: Sx }
/** x, y = left, bottom corner. Origin = wall bottom-left at floor level, +y up. */
export interface Rect { readonly x: Sx; readonly y: Sx; readonly w: Sx; readonly h: Sx }

export type HangPoint =
  | { kind: 'wire' | 'sawtooth' | 'dring' | 'keyhole' | 'bracket';
      x: Sx;          // from the item's left edge
      drop: Sx;       // from the item's top edge down to the bearing point
      nailRise: Sx }  // nail hole above the bearing point (0 for a bare nail or screw)
  | { kind: 'cleat'; x: Sx; drop: Sx; length: Sx }            // x = cleat center; drop to wall-cleat top edge
  | { kind: 'mount'; x: Sx; drop: Sx; plateW: Sx; plateH: Sx }; // TV wall plate; drop to plate top

export type WallMark =
  | { kind: 'point'; at: Pt; source: HangPoint['kind'] }
  | { kind: 'line';  from: Pt; to: Pt; source: 'cleat' | 'mount' };

// ── apps/web/src/doc ──────────────────────────────────────────────
type Id<K extends string> = string & { readonly __id: K };
export type DocId = Id<'doc'>;   export type ItemId = Id<'item'>;
export type FixtureId = Id<'fixture'>;   export type GroupId = Id<'group'>;
export type LayoutMode = 'grid' | 'row' | 'salon' | 'symmetric';

export interface WallDoc {
  schemaVersion: 1;
  id: DocId;  name: string;  createdAt: string;  updatedAt: string;
  displayUnit: UnitSystem;
  wall: Wall;
  constraints: Constraints;
  fixtures: Record<FixtureId, Fixture>;
  items: Record<ItemId, GalleryItem>;
  itemOrder: ItemId[];                 // back to front
  groups: Record<GroupId, Group>;
  zone: LayoutZone;
  hangGuide: HangGuideSettings;
}

export interface Wall {
  width: Sx;
  heightLeft: Sx;  heightRight: Sx;    // equal in v1; sloped ceilings in v1.5
  color: string;
  trim: {
    baseboard: { height: Sx; keepOut: boolean } | null;
    crown:     { depth: Sx;  keepOut: boolean } | null;
    chairRail: { height: Sx; thickness: Sx; mode: 'rail' | 'wainscot'; keepOut: boolean } | null;
  };
}

export interface Constraints {
  minGap: Sx;             // default 2"
  edgeMargin: Sx;         // default 3"
  fixtureClearance: Sx;   // default 3"
  centerlineHeight: Sx;   // default 57"
}

export type Fixture =
  | { type: 'door';    id: FixtureId; label: string; x: Sx; width: Sx; height: Sx; casingWidth: Sx }
  | { type: 'window';  id: FixtureId; label: string; x: Sx; sillHeight: Sx; width: Sx; height: Sx; casingWidth: Sx }
  | { type: 'fixture'; id: FixtureId; label: string; preset: FixturePresetId | 'custom';
      shape: 'rect' | 'circle'; rect: Rect };

interface ItemBase {
  id: ItemId;
  rect: Rect;                 // as-hung bounding box
  rotation: 0 | 90;
  locked: boolean;
  mountFixed: boolean;
  groupId: GroupId | null;
  parentId: ItemId | null;    // the shelf this item sits on
  label: string;
  depth: Sx | null;
  hangPoints: HangPoint[];    // always [] in v1 (filled from v1.1); empty for shelf children
}
export interface MatSpec { color: string; top: Sx; side: Sx; bottom: Sx }

export interface FrameItem  extends ItemBase { type: 'frame';  frameWidth: Sx; frameColor: string;
                                               mat: MatSpec | null; sizePreset: string | null }
export interface CanvasItem extends ItemBase { type: 'canvas'; floater: { width: Sx; color: string } | null }
export interface MirrorItem extends ItemBase { type: 'mirror'; shape: 'rect' | 'round' | 'oval';
                                               frameWidth: Sx; frameColor: string }
export interface TvItem     extends ItemBase { type: 'tv';     diagonalInches: number; bezel: Sx;
                                               mount: 'flat' | 'tilt';
                                               utility: { kind: 'outlet' | 'cableBox'; offset: Rect } | null }
export interface ShelfItem  extends ItemBase { type: 'shelf';  childIds: ItemId[]; childGap: Sx }
export interface ObjectItem extends ItemBase { type: 'object';
                                               shape: 'rect' | 'circle' | 'ellipse' | 'roundedRect' | 'polygon';
                                               cornerRadius: Sx | null;
                                               points: ReadonlyArray<readonly [number, number]> | null } // 0..1 of bbox

export type GalleryItem = FrameItem | CanvasItem | MirrorItem | TvItem | ShelfItem | ObjectItem;

export interface Group {
  id: GroupId;  name: string;
  memberIds: Array<ItemId | GroupId>;
  parentGroupId: GroupId | null;      // one level of nesting
  locked: boolean;
  layoutMode: LayoutMode | null;
  layoutSeed: number;
}

export type LayoutZone = { source: 'auto' | 'manual'; rect: Rect | null;   // null while auto
                           lastMode: LayoutMode | null; seed: number;
                           gridGap: { x: Sx; y: Sx } | null };

export type ReferenceEdge = 'wall:left' | 'wall:right' | `${FixtureId}:casing-left` | `${FixtureId}:casing-right`;
export interface HangGuideSettings {
  reference: 'auto' | ReferenceEdge;
  overrides: Record<ItemId, ReferenceEdge>;
  precision: 8 | 16;                  // denominator shown in the guide
}

// ── packages/layout ───────────────────────────────────────────────
export interface LayoutItem { id: string; w: Sx; h: Sx; pairKey?: string }
export interface Obstacle   { id: string; rect: Rect; clearance: Sx }
export interface LayoutOptions {
  mode: LayoutMode;  gap: Sx;  gapX?: Sx;  gapY?: Sx;      // per-axis override is Grid only
  rowAlign?: 'center' | 'top' | 'bottom';
  anchorY?: Sx;                                             // centerlineHeight
  seed: number;  quantum: Sx;                               // default 2 (1/8")
}
export interface Placement  { id: string; x: Sx; y: Sx }
export type LayoutWarning = { code: 'symmetric-fallback' | 'cells-skipped' | 'off-centerline'; detail: string };
export type LayoutResult =
  | { ok: true;  placements: Placement[]; warnings: LayoutWarning[] }
  | { ok: false; reason: 'overflow'; overflowW: Sx; overflowH: Sx; unplaced: string[];
      suggestion: { gapThatFits: Sx | null; zoneGrowth: { w: Sx; h: Sx } | null } };
```

Key signatures (no bodies):

```ts
// geometry
parseLength(input: string, system: UnitSystem): { ok: true; value: Sx } | { ok: false; error: string }
formatLength(v: Sx, o: { system: UnitSystem; denominator: 8 | 16 }): string
separation(a: Rect, b: Rect): Sx                                   // A-9
findCollisions(items, obstacles, c: Constraints, wall: Rect): Collision[]
keepOuts(wall: Wall, fixtures: Fixture[], c: Constraints): Obstacle[]
defaultZone(wall: Rect, openings: Obstacle[], centerline: Sx, edgeMargin: Sx): Rect
buildSnapIndex(staticRects: Rect[], lines: { x: Sx[]; y: Sx[] }, gap: Sx): SnapIndex
snapMove(moving: Rect, index: SnapIndex, threshold: Sx): { dx: Sx; dy: Sx; guides: Guide[] }
align(rects: Rect[], edge: AlignEdge, to: Rect): Sx[]              // per-rect delta
distribute(rects: Rect[], axis: 'x' | 'y', by: 'gaps' | 'centers'): Sx[]
resolveHangMarks(item: Rect, hangPoints: HangPoint[]): WallMark[]
dimensionMark(mark: WallMark, refs: Array<{ id: string; x: Sx }>, pick: 'auto' | string): MarkDimension
wireDrop(o: { ringDrop: Sx; ringSpread: Sx; wireLength: Sx; hookSpread: Sx }): Sx

// layout
distribute(items: LayoutItem[], obstacles: Obstacle[], zone: Rect, opts: LayoutOptions): LayoutResult
validatePlacements(items, placements, obstacles, zone, gap): Violation[]   // empty = valid
```

`validatePlacements` states the engine's contract: every placement is inside the zone, any two are at least `gap` apart, and each is at least `clearance` from every obstacle. Tests assert it, and the store re-checks it on every worker result.

### 2.3 Store, worker and canvas

```
 pointer/keyboard ──▶ interaction/machine (pure reducer, wall coords)
                          │ preview                       │ commit(label, recipe)
                          ▼                               ▼
                   transientStore ──────────────▶   docStore  ── patches ──▶ undo/redo stacks
                   (drag offsets, guides,            (WallDoc)  ── debounced ─▶ IndexedDB
                    marquee, resize ghost)               │
                          │                              │ selectors (memoized): keepOuts, zone,
                          ▼                              ▼   collisions, hang marks, group bboxes
                       WallSvg layers  ◀─────────────────┘
                                                         │ runLayout(scope, mode)
                                         toLayoutRequest ▼
                              layoutClient ── postMessage {jobId, request} ──▶ layout.worker
                                      ◀──── {jobId, result} ──────────────────  (@salon/layout)
                              validatePlacements → commit one undo step, or show fit failure
```

- **docStore** holds only the `WallDoc`. Every change goes through `commit(label, recipe)`, which runs Immer `produceWithPatches` and pushes `{ label, patches, inversePatches }`. Undo applies the inverse patches. Selection, zoom and the entered group are in **uiStore** and are not undoable.
- **transientStore** holds in-flight gestures. A drag writes preview offsets here on each frame and commits once on pointer-up, which gives one undo step per drag (SEL-7) and keeps autosave quiet during a gesture.
- **Worker protocol** is a small typed `postMessage` wrapper. Each request carries a job id and the doc revision; a result for a stale revision or superseded job is dropped. The engine is an ordinary synchronous function, so tests and the debug UI can call it directly.
- **Rendering.** The SVG `viewBox` is in sixteenths. `canvas/viewport.ts` is the only place that flips y (`svgY = wallHeight − y`) and converts screen ↔ wall coordinates via `getScreenCTM()`. Layers render in PRD order. One `<WallSvg mode="edit" | "guide" | "print">` serves the canvas and, from v1.1, the hang guide and the PDF; v1 implements `edit` only.

### 2.4 Interaction model

- **Events.** Pointer events on the SVG root with `setPointerCapture`. Hit-testing is native: each rendered object carries `data-id` and `data-kind`, resize handles carry `data-handle`, and the handler reads `event.target.closest('[data-id]')`. The marquee uses `geometry` rect intersection instead of the DOM.
- **State machine.** `interaction/machine.ts` is a pure reducer over normalized events `{ type, pt: Pt, mods, target }`. States: `idle`, `pressing` (waiting for a 3 px threshold), `moving`, `marquee`, `resizing`, `panning`, `drawingZone`, `placingFromLibrary`. Being pure, it is unit-tested with Vitest and no DOM.
- **Selection rules** live in one function `resolveClickTarget(doc, ui, id)`: an item in a group resolves to its outermost group unless that group is entered; fixtures are only selected by direct click; marquee and Cmd+A filter to gallery items (Cmd+A also drops locked ones).
- **Moving.** On drag start the machine expands the selection to movable ids (group members, shelf children, minus locked) and builds a snap index. Each frame computes `snapMove` and writes the offset to the transient store. Moving items render inside one `<g transform>`, so a frame costs one attribute update, not a React re-render per item.
- **Snapping** math is in `geometry/snap.ts`. The index is two sorted arrays of candidate lines (x and y) built once per gesture from static objects: neighbor edges and centers, neighbor edges ± `minGap` (so the standard gap is sticky), wall centerline, zone edges and center, fixture edges, `centerlineHeight`. Each frame binary-searches the moving box's three lines per axis and takes the smallest correction within a 6 px threshold converted to wall units. Holding Cmd/Ctrl disables it.
- **Align and distribute** are pure functions in `geometry/align.ts` that return per-rect deltas; a store action applies them in one commit. The key object is the last-clicked id in uiStore.
- **Keyboard.** One `keymap.ts` table maps chords to store actions (nudge, group, duplicate, undo, select all, delete).

---

## 3. Milestones

Sizes: S ≈ half a day, M ≈ 1–2 days, L ≈ 3–4 days. Every milestone merges with CI green (typecheck, lint, Vitest, Playwright smoke, build) and deploys. From M1.0 on, any change to the doc shape bumps `schemaVersion` with a migration and a fixture test, so walls saved from an earlier deploy keep loading.

### v0 · Engine

| # | Scope | Files | Acceptance tests | Size |
| --- | --- | --- | --- | --- |
| **M0.0 Scaffold and deploy** | PLAT-2, PLAT-3 | root configs, `.github/workflows/*`, `apps/web/src/main.tsx`, `debug/` | `git init`, enable pnpm via corepack. `pnpm lint`, `test`, `build` pass. Deploy workflow publishes a page reading "Salon debug"; Vite `base` comes from `actions/configure-pages`, so the repo name isn't hard-coded. Playwright: page loads at the base path with no console errors. A lint fixture importing `react` from `packages/geometry` fails. | S |
| **M0.1 Units** | WALL-4, PLAT-4 | `geometry/src/{units,parse,format}.ts` | `format(915, /16)` → `57 3/16"`; `format(915, /8)` → `57 1/4"`. Parses `57 1/4`, `57.25`, `4' 9 1/4"`, `145 cm`, `1450mm`. Rejects `abc`, negative sizes. Property: `parse(format(n, /16)) === n` for 0…8000. Metric: `|parse(format(n)) − n| ≤ 1`. `sx(1.5)` throws. | S |
| **M0.2 Rects, collision, keep-outs, zone** | LAYOUT-1, LAYOUT-11, PLAT-5 | `geometry/src/{rect,separation,collision,keepout,zone}.ts` | Touching rects: separation 0, not an overlap. Diagonal 1"×1" apart with `minGap` 2": under-gap. Item on a switch: red; 2" from it with clearance 3": amber. Door keep-out includes casing. Chair rail `rail` vs `wainscot` produce a band vs a full-height rect. Default zone on a 144×96" wall with a door at the left: right of the door casing plus clearance, symmetric about 57". Degenerate case falls back per A-6. | M |
| **M0.3 Layout core and Row** | LAYOUT-4, 7, 9, 11 | `layout/src/{types,validate,rng,fit,row,distribute}.ts` | 5 items in a clear zone: centered, gaps exactly `gap`, center/top/bottom alignment correct. A thermostat in the row's band: items skip it with full clearance. Too wide: `ok: false` with `overflowW` equal to the computed excess and a `gapThatFits`. `validatePlacements` catches a hand-built overlap, a gap violation and an out-of-zone placement. | M |
| **M0.4 Grid** | LAYOUT-3, 7, 9 | `layout/src/grid.ts` | 12 equal frames: assert the chosen rows×cols is the one with the smallest aspect error against the zone among those that fit (e.g. 3×4 in a wide zone, 4×3 in a tall one). 7 items → last row centered. Mixed sizes centered in max-size cells. Per-axis gap respected. Outlet inside the zone → that cell skipped, `cells-skipped` warning, still valid. 13th item that can't fit → overflow, nothing placed on a fixture. | M |
| **M0.5 Debug UI and worker** | LAYOUT-13, UX-3 (minimal) | `apps/web/src/{debug,worker}/` | JSON fixture in, SVG out: wall, obstacles with clearance halos, zone, placements, collision count. Engine runs through the worker. Seed contact sheet (N results side by side) for S1. Playwright: load the gate fixture, click Grid, 12 item rects render, badge reads "0 overlaps". | M |
| **M0.6 Gate** | v0 gate, LAYOUT-8 | `layout/test/gate.v0.test.ts`, `layout/test/properties.test.ts`, coverage config | **Gate:** a 144×96" wall with a door, a switch and a vent; 12 items; Grid (equal sizes), Grid (mixed) and Row (12 small items) each return `ok` and `validatePlacements` returns `[]`. Determinism: same input twice is deep-equal. Property test (fast-check): for random items, obstacles and zones, the result is either valid or a fit failure, never an invalid placement. Coverage thresholds: geometry and layout ≥ 95% lines, ≥ 90% branches, enforced in CI. | S |

**v0 status, 2026-12-01:** M0.0–M0.6 are built and the gate passes locally (`packages/layout/test/gate.v0.test.ts`). Not yet done: the first GitHub Pages deploy, which needs a remote. Changes made while building:

- **Grid ranking.** "Closest aspect" alone gave 12 equal frames a 5+5+2 grid. The order is now: fewest skipped cells; then blocks whose aspect is within a factor of 2 of the zone's; then fewest empty cells in the last row; then smallest aspect error.
- **Failure reason.** `LayoutFailure.reason` is `'overflow' | 'blocked'`. `'blocked'` means the arrangement would fit an empty zone but fixtures leave too little clear space (overflow is 0/0).
- **Gate fixtures.** The mixed-size Grid case uses frames up to 11×14". The original mixed set (up to 16×20") cannot fit as a max-cell grid around the switch and vent; it is kept as the "refuses and places nothing" case.
- **Negative lengths.** `parseLength` accepts them; rejecting a negative size is the caller's job.
- **Wall and fixture types** live in `packages/geometry/src/wall.ts` (ids as plain strings), because `keepOuts` needs them and geometry can't import from the app. The doc model will re-export them.
- **Toolchain.** TypeScript is pinned below 6.1 (typescript-eslint doesn't support 7 yet) and pnpm to 10.34.9.

### v1 · Planner

| # | Scope | Files | Acceptance tests | Size |
| --- | --- | --- | --- | --- |
| **M1.0 Doc model, store, persistence** | ITEM-1, UX-4, PLAT-1, OUT-7 | `doc/*`, `store/docStore.ts`, `persistence/*` | 100 random commits then 100 undos → deep-equal to the start; redo returns to the end. Import rejects a doc with a float coordinate or unknown `type`, with a readable error. Export → import round-trips. Migration test fixture for v1. Playwright: edit, reload, state restored. | M |
| **M1.1 App shell and viewport** | UX-1, UX-2, WALL-2, WALL-4 | `canvas/{WallSvg,viewport,theme}.ts`, `panels/` shells, `routes.tsx` | Three panes render. Wall and trim draw to scale. Wheel zoom keeps the point under the cursor fixed (unit test on `viewport`). Unit toggle reformats every readout. `#/debug` still works. | M |
| **M1.2 Wizard, trim, openings, fixtures** | WALL-1, 3, 5; OPEN-1–3; FIX-1–4 | `wizard/`, `canvas/layers/{Trim,Fixtures,Zone}.tsx`, `doc/presets.ts` | Playwright: complete the wizard with a door, a switch and a vent; all three render subdued with clearance halos and the dashed auto zone appears. Preset sizes match the table in `presets.ts` (snapshot). Custom circle fixture collides by bbox. | L |
| **M1.3 Items I: frame, canvas, mirror** | ITEM-2–4, FRAME-1–2, SEL-2 (no snap yet) | `canvas/items/*`, `panels/{library,inspector}/` | 16×20 frame, 1" frame, 2"/2"/3" mat → opening shown as 10×13". Standard sizes list includes 5×7 … 24×36 and A-series. Drag from library creates the item centered on the cursor in one undo step. Round mirror renders as a circle inside its bbox. | L |
| **M1.4 Select, move, lock, duplicate** | SEL-1, 3, 4, 6, 7; LOCK-1–3; SNAP-5; UX-3 | `interaction/*`, `store/actions/*`, `canvas/layers/Selection.tsx`, `panels/layers/` | Machine unit tests: click, shift-click toggle, marquee touching (not containing) selects, marquee never selects a fixture, Cmd+A skips locked and fixtures. Drag commits exactly one undo entry. Locked item selects but its rect is unchanged after a drag. Alt-drag copies; Cmd+D repeats the offset three times → four evenly spaced items. Arrow = 2 units, Shift+arrow = 16. Dragging onto a switch turns the item red live. | L |
| **M1.6 Snapping and gap readouts** *(after S3)* | SNAP-1, SNAP-2, SEL-2 (snapped) | `geometry/src/snap.ts`, `canvas/layers/Guides.tsx` | Unit: within threshold of a neighbor's left edge → snaps exactly, guide returned; within range of two candidates → nearest wins; neighbor edge + `minGap` is a candidate. Wall centerline and `centerlineHeight` snap. Gap readout shows four distances and matches `separation`. Bench: 200 static items, `snapMove` under 0.2 ms. | M |
| **M1.7 Resize and rotate** | SEL-5, ITEM-1 (rotation) | `interaction/tools/resize.ts` | Corner drag on a frame keeps aspect; Shift releases it. Near 11×14 it snaps to exactly 11×14 and shows the size name. Rotate swaps w/h about the center and flags hardware for re-measure. Locked items show no handles. | M |
| **M1.8 Align, distribute, bulk edit** | SNAP-3, SNAP-4, FRAME-3, SEL-4 (Mixed) | `geometry/src/align.ts`, `panels/inspector/` | Align left to selection bounds; align to key object leaves the key object unmoved; single item aligns to wall and to zone. Distribute by gaps → equal gaps to the unit; by centers → equal center spacing. Three frames with two mat colors show "Mixed"; setting a color updates all three in one undo step. | M |
| **M1.9 Auto-distribute in the app** | LAYOUT-2, 9, 10 (wall, selection), 8 | `doc/toLayoutRequest.ts`, `worker/layoutClient.ts`, `panels/` layout controls, zone tool | Run Grid on a wall with a locked TV: nothing overlaps the TV or its gap. Selection scope leaves unselected items in place and treats them as obstacles. Fit failure shows overflow in display units with "reduce gap to X" and "grow zone" actions. Drag-resize the zone, re-run, layout follows. One undo restores every item. Stale worker result after an edit is discarded (unit). | M |
| **M1.10 Salon and Shuffle** *(after S1)* | LAYOUT-5, 8 | `layout/src/salon/*` | 12 mixed items around 3 fixtures: valid, largest item's center within 15% of the zone's half-size from center. Same seed twice is identical; 10 seeds give ≥ 5 distinct layouts. Every neighbor gap ≥ `gap`, and after relaxation ≥ 70% of nearest-neighbor gaps equal `gap` exactly. Property test from M0.6 extended to Salon. Under 100 ms for 30 items. Shuffle ×3 then undo ×3 returns to the original. | L |
| **M1.11 Groups** | GROUP-1–4, LAYOUT-10 (group), LOCK-2 | `store/actions/group.ts`, `interaction/` enter-group, `panels/layers/` tree | Group, ungroup, rename. Click selects the group; double-click enters; Escape leaves. A group inside a group works; a third level is refused. Locked group: members don't move, individually or together. Group-scope run keeps the bbox center (A-15). Wall-scope run moves the group rigidly (A-14). | L |
| **M1.12 Items II: TV, shelf, object** | ITEM-5–7, LAYOUT-12 | `canvas/items/{Tv,Shelf,Object}.tsx`, shelf actions | 65" 16:9 TV → 56.7×31.9" rounded to sixteenths, plus bezel. Dropping a frame on a shelf adopts it, sits it on the top surface and it moves with the shelf; dragging off releases it. Row on a shelf spaces children by `childGap`. At wall level the shelf plus children is one obstacle/unit. Bracket positions are stored and drawn on the shelf; they become hang marks in H1. | L |
| **M1.13 Symmetric** | LAYOUT-6 | `layout/src/symmetric.ts` | Anchor + 3 pairs → mirror-exact about the axis (for each left item there is a right item at the mirrored x, same y). Two unpaired items → Salon result plus `symmetric-fallback` warning. A fixture on one side → fallback. | M |
| **M1.15 Finish and gate** | WALL-6, OUT-6 (stretch), v1 gate | scale cue layer, keyboard/a11y pass | Scale cue toggles. **Gate:** full Playwright journey passes on the deployed build: wizard with a door, a switch and a vent → add 12 frames → Salon → zero red or amber collisions → reload and the wall is restored → JSON export re-imports to an identical doc. Then a manual pass: plan one real wall end to end in under 10 minutes for 10 pieces (PRD success criterion). | M |

Milestone numbers M1.5 and M1.14 are retired (they became H1 and H2 below); the others keep their IDs.

### v1.1 · Hang guide (after v1)

| # | Scope | Files | Acceptance tests | Size |
| --- | --- | --- | --- | --- |
| **H1 Hang hardware and hang guide view** *(after S2)* | ITEM-8, OUT-1, OUT-2, PLAT-4 | `geometry/src/hang.ts`, `hangguide/`, inspector hardware section | Table tests: frame top at 65", wire `drop` 2 1/2", `nailRise` 3/4" → nail at 63 1/4". Two D-rings → two points on one level line. Cleat → line of the stated length. Reference `auto` picks the door casing when nearer than the wall edge; override respected. Hang order starts at the anchor and is sorted by distance from it. Guide view hides items and shows marks with both dimensions. Shelf brackets and the TV plate appear as marks. Rotating an item resets its hang points and flags them. | L |
| **H2 PDF** *(after S4)* | OUT-3 | `pdf/*` | Letter and A4 both produce: page 1 wall overview with numbered marks; following pages one row per item in hang order (thumbnail, size, hardware, floor and reference distances). Unit test on the page model (rows per page, pagination at 30 items). Playwright: download is a PDF with the expected page count. Every page prints a 4" / 10 cm check ruler. | M |
| **H3 Real-wall gate** | PRD v1 gate | `docs/gate-hang.md` | Full Playwright journey extended: … → hang guide → PDF. **Gate:** model a real wall with a door, a switch and a vent; hang from the printed guide; measure each piece against the plan and record the deltas in `docs/gate-hang.md`. Pass when every piece is within 1/8". | S |

Sequencing notes:
- v1 has no hang output, so its accuracy claim is untested until H3. What v1 can prove is that positions are exact integers and that no collision goes unflagged.
- M1.10–M1.13 can be reordered among themselves; only Symmetric depends on Salon.
- Nothing unfinished is exposed. A milestone that can't finish cleanly merges its pure modules and tests and leaves its UI entry point out.

---

## 4. Risks and spikes

S1 and S3 run during v0/v1. S2 and S4 move to v1.1 with the milestones they protect. Each spike is throwaway code on a branch, ends with a one-page note in `docs/spikes/`, and never merges to `main`.

| Spike | Before | Time-box | Question | Method | Exit criteria |
| --- | --- | --- | --- | --- | --- |
| **S1 Salon packing quality** | M1.10 (run at the end of v0, when the contact sheet exists) | 1.5 days | Do the layouts look like something a person would hang? | Implement two candidates headless and view 16 seeds each on six fixture walls (clear wall, TV locked at center, door at the edge, switch mid-zone, narrow tall zone, 25 items). | Algorithm and score weights chosen; on each wall at least 3 of the top 5 seeds are ones you'd hang as-is. |
| **S2 Hang-point math** | H1 (v1.1) | 0.5 day | What exactly does the user measure for each hardware type, and does the formula land the frame where planned? | Take three real frames (wire, D-ring or sawtooth, cleat or keyhole). Measure, compute, hang on a board, measure the top edge. Test wire with one and two hooks, and a picture hook vs a bare nail. | Top edge within 1/16" of predicted for all three. Field definitions and inspector wording fixed. |
| **S3 Snapping performance** | M1.6 | 0.5 day | Does drag hold 60 fps with every guide type on? | Synthetic wall with 200 items; profile `snapMove` and the frame in Chrome and Safari, including a mid-range phone. | Snap math under 0.2 ms; frame under 8 ms on a laptop. If the frame is slow, the cause is rendering, and the fix (single transform group, rAF throttle) is confirmed. |
| **S4 PDF at true scale** | H2 (v1.1) | 1 day | Which client-side route gives vector output at exact physical size, tiled across pages? | Compare (a) jsPDF + svg2pdf.js, (b) browser print with `@page` CSS, (c) pdf-lib with hand-drawn primitives. Print a 10" square with a ruler, tiled over two pages, on Letter and A4 from Chrome, Safari and Firefox. | Measured error ≤ 1/32" over 10" with "Actual size". Library chosen, bundle cost known, lazy-loaded. Expected outcome: (a), with (b) rejected because print dialogs rescale. |

**Salon algorithm (plan of record).** Start from MaxRects, not skyline. A skyline only tracks the top contour, so it can't represent a light switch or a locked TV in the middle of the zone; MaxRects treats an obstacle as a pre-placed rectangle that splits the free list, which is exactly the fixture case.

1. Inflate each item by half the gap per side (odd gaps split floor/ceil) and each obstacle by its clearance minus half the gap. Non-overlapping inflated rects then mean the gap rule holds exactly.
2. Order by area, largest first. The seed perturbs order among items of similar area.
3. Place the first item at the free position nearest the zone center on `anchorY`. Place each later item at the free-rect position that minimizes distance to the anchor, with contact length against already-placed items as the tie-break. This center-out choice replaces MaxRects' usual bottom-left rule and is the one deviation from the textbook version; it is what "largest piece anchors near the center" requires.
4. Relax, three passes: slide each item toward the anchor along x then y until it touches a neighbor (closes uneven gaps), then recenter the whole cluster in the zone.
5. Run K seeded variants (default 16) and keep the best score: bounding-box fill ratio (even outer edge), bbox aspect vs zone aspect, center-of-mass distance from the centerline, count of shared edge lines.

S1 compares this against a simpler **corner-candidate greedy** (candidate positions are the corners where a new rect touches two placed rects at the gap; choose the valid one nearest the anchor). If it scores as well, it replaces MaxRects because it has no free-list bookkeeping. No physics, no annealing.

Other risks:
- **Shelf containers** touch selection, move, layout and hang marks. They sit late (M1.12) so the core loop is proven first, and the doc model carries `parentId` from M1.0 so no migration is needed.
- **Display rounding** on the printed guide: covered by A-20/A-21 and checked in the H3 gate.
- **Safari SVG text and print differences**: S4 and the Playwright WebKit project cover it.
- **S4 no longer runs before the canvas is built.** v1 adopts the attribute-only SVG styling rule without proof that it is enough for the chosen PDF route. If S4 finds otherwise, the item renderers in `canvas/items/` need a pass in v1.1.
- **v1 ships without its accuracy check.** Layouts made in v1 may need hardware measurements added before they can be hung.

---

## 5. v0/v1 choices that protect v1.1, v1.5 and v2

| Later feature | Cheap now, expensive later | What v0/v1 does |
| --- | --- | --- |
| Hang guide and PDF (v1.1) | Adding `hangPoints` later means a doc migration; a canvas that can't render a marks-only or print view | `hangPoints: []` and `hangGuide` settings are in the v1 schema with defaults, so v1 walls open in v1.1 unchanged. `WallSvg` takes a `mode` prop from the start. Shelf bracket positions are stored as `bracket` hang points. `geometry/src/hang.ts` is not written in v1. |
| 1:1 templates (v1.5) | PDF route that can't hold physical scale; canvas styled by CSS classes that don't serialize | S4 (v1.1) picks the PDF route against the 1:1 test, not the overview. Canvas SVG uses attributes from `theme.ts`. |
| Sloped ceilings (v1.5), stair walls (v2) | `wall.height` read all over the UI | `heightLeft`/`heightRight` stored now. All consumers go through `wallBounds(doc)` and `keepOuts(doc)`. The engine only sees a zone and obstacles, so a slope becomes stepped obstacles with no engine change. |
| Share link (v1.5) | Fragment already used by the router; doc not self-contained | Routes are `#/…`; `#/s/<payload>` is reserved. The doc is plain JSON with integer coordinates and zod validation, so the import path is the share-link decode path. |
| Artwork photos (v1.5) | Inline data URLs bloat autosave and break share links | Frame renderers already compute the opening rect. Photos will be an `assetId` into a separate IndexedDB store, never inline. No field added yet. |
| Shopping list (v1.5) | Free-text colors and sizes | Frames record `sizePreset` and palette color ids, so the list is a pure selector. |
| Multiple walls, accounts and sync (v2) | Singleton doc; persistence called directly from components | Docs keyed by id behind an async `DocRepository` interface. Commits are labeled patch sets, which is a usable change log. No sync machinery is built. |
| Native app or UI rewrite | Logic in components | Geometry, layout, the doc model and the interaction reducer are all React-free. |
| Finer units for metric | Raw numbers passed around | Branded `Sx`, one conversion module, versioned doc (A-5). |

---

## 6. Questions

Answered on 2026-12-01:

1. **Metric:** display-only with ±0.8 mm rounding (A-5 stands). Sixteenths stay.
2. **Whole-wall run with an unlocked group:** rigid block (A-14 stands).
3. **Touch/tablet:** desktop first. Touch works for tap and drag but isn't tuned; Playwright runs desktop browsers only.

4. **Hang guide:** the whole hang guide moves to v1.1, after v1. This covers hang hardware, the guide view, hang order, the PDF and the real-wall gate.

Still open, and not needed until v1.1:

5. **What hardware is on the frames for the real-wall test?** Needed before spike S2. Until answered, S2 assumes wire and sawtooth.

---

## Verification

- **Per milestone:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e` locally and in CI; the acceptance tests in section 3 are the pass criteria.
- **v0 gate:** `pnpm --filter @salon/layout test gate.v0` passes, and the deployed debug page shows the same fixture with "0 overlaps".
- **v1 gate:** the Playwright journey in M1.15 passes on the deployed build, plus the timed manual pass.
- **v1.1 gate:** the physical test in H3, with measured deltas recorded in `docs/gate-hang.md`.
- **Deploy:** after each merge, open the Pages URL, confirm the asset paths resolve under the repo base and a hash route survives a reload.

---

## Addendum, 2026-12-02: data safety

Changes to how walls are stored, made after a code review and live-site QA. The code comments hold the detail; this is the map.

- **Schema version 2.** `positionRefs`, a door's `style` and a piece's `owned` were added to version 1 without a bump. Version 2 names them; the 1 → 2 migration changes no data. From here on every addition to the doc, optional or not, takes a new version, so an older build says "saved by a newer version" instead of "damaged" (`doc/migrations.ts`).
- **The last edit survives the page closing.** Every change is copied synchronously to `localStorage` (a "pending copy") and removed when the IndexedDB save lands; start-up writes any copy left behind into IndexedDB before choosing a wall (`persistence/pending.ts`). "Saved" still means "in IndexedDB".
- **Two tabs never overwrite each other silently.** Each stored record carries a save stamp (`$salon: { rev, by }`) beside the doc, outside the schema and the export. A save is refused when the stored revision is not the one the tab last saw; the tab then shows "This wall was changed in another tab" with Reload / Keep my version and saves nothing until the user chooses. Tabs tell each other about saves over a BroadcastChannel, or storage events (`persistence/repository.ts`, `idbRepository.ts`, `tabChannel.ts`, `autosave.ts`).
- **`updatedAt` only goes forward.** It is stamped on every change, undo and redo included, and is not part of an undo step (`store/docStore.ts`).
- **Start-up opens the most recent wall that loads**, naming any it had to skip, and makes a new wall only when none does (`app/boot.ts`).
- **Autosave saves the doc it captured, to the wall it was captured from**, never whatever the store holds at save time, so an edit made during a wall switch is neither lost nor written to the other wall (`persistence/autosave.ts`).
- **Content-Security-Policy** in `index.html`; zod runs without `new Function` (`doc/schema.ts`).
- **Not done yet:** `withinLimits(doc, adding)` in `doc/limits.ts` exists but the actions that add pieces, wall features and groups do not call it.
