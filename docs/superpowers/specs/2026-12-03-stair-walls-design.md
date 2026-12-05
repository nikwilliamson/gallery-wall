# Stair walls: design

Date: 2026-12-03. Status: draft for the owner's approval.

## Intent

A staircase wall is one of the most common gallery walls, and Salon can't plan one today. Every wall is a rectangle over a flat floor: `wallBounds` (`packages/geometry/src/wall.ts`) is width × the lower ceiling height, and everything that measures height (the 58" centreline, baseboard and chair-rail keep-outs, the "from floor" readout, all four layout modes, Fill the wall) assumes the floor is at y = 0 everywhere.

This design lets a person **add stairs to a wall** as a wall feature, with enough settings to match their real staircase, and makes automatic arranging **climb with the stairs**: the arrangement sits in a band that runs parallel to the stair line, as in the owner's reference photo (a loose salon cluster rising with a straight flight, every frame above the rail).

The PRD lists stair walls under v2. `docs/PLAN.md` §5 anticipated slopes as stepped obstacles with no engine change; that is how the stairs keep-out works here.

## Goals

- Stairs are a new wall feature, added and edited like a door or window, with settings for: direction, where the flight starts, starting floor height, riser height, tread depth, nosing, number of steps, landings, skirt board (optional) and rail (optional).
- The canvas draws the stairs in elevation: the stepped profile, tread nosings, skirt board, rail line, and the area below the stairs shaded as not usable.
- Everything under the stair line, plus the skirt board and (when set) everything up to the rail height, is a no-zone: auto-arrange never places there, and a piece moved there by hand gets the usual collision warning.
- On a stairs wall, whole-wall and selected-pieces arranging in **row and salon climb** with the stairs. **Grid and symmetric stay level** (horizontal, as on any wall) and simply avoid the stairs no-zone. (Owner's decision after the spike, 2026-12-03.)
- Fill the wall on a stairs wall fills the space above the stairs no-zone (see Fill the wall below).
- Walls without stairs behave exactly as today: same layouts, same snapshots.

## Non-goals

- Curved, spiral or winder stairs; stairs that turn into or out of this wall mid-flight (end the flight at a landing instead).
- More than one staircase per wall.
- Sloped chair rails and baseboards. The skirt board is the stair's own sloped trim; the wall's chair rail and baseboard stay flat as today.
- Climbing inside layout areas, group runs and shelf runs. These arrange flat (avoiding the stairs no-zone) in this round. A whole-wall run on a wall with usable layout areas goes through `toAreasRequest.ts` as today, so it is flat per area too: areas win over climbing (my call).
- A climbing Fill the wall (a packed band parallel to the stairs).
- A "height above the step" position readout and hang-guide measurements from the treads. Both are worth doing later; neither is needed to plan the wall.
- Sloped ceilings (`heightLeft` ≠ `heightRight`) stay out of scope.

## Anti-goals

- A climbing layout that breaks the gap rule or lands a frame in the no-zone. A layout the engine returns must pass `validatePlacements` against the real (unflattened) wall.
- An arrangement that bunches at the tall end of the wall or stays at one flat height, which is what an obstacle-only approach would produce.
- Any change to layouts on walls without stairs.
- A stairs form that asks for numbers people don't know. Every setting has a standard default (7½" riser, 10" tread, 1" nosing) so most people only set the direction, start and step count.

## Approaches considered

**A. Arrange flat, then tilt (chosen, my call; the owner left the how to me).** Each layout mode runs unchanged in a flattened frame where the stair line is flat. Each placement is then lifted by the stair line's height at the piece's centre. Grid and row become stepped columns or a rising row, and salon becomes a climbing cluster. One transform and a repair pass, no change inside the layout engine. Risk: two stacked pieces with different centres are lifted by different amounts, so their vertical gap changes. The repair pass handles it, and a spike checks that salon still looks good (Build order, step 1).

**B. Teach every layout mode a sloped zone.** It gives the most natural result but means rewriting four modes. Salon's MaxRects free-list in particular assumes rectangles throughout. Several times the cost of A.

**C. No-zone only, arrange by hand.** Cheap, but it can't produce the reference layout. Rejected.

## The stairs feature

### Data

A new member of the `Fixture` union in `packages/geometry/src/wall.ts`:

```ts
export interface StairsFixture {
  readonly type: 'stairs';
  readonly id: string;
  readonly label: string;
  /** Which way the stairs go up, seen facing the wall. */
  readonly rises: 'right' | 'left';
  /** x of the bottom step's riser face (the first riser), in wall coordinates. */
  readonly x: Sx;
  /** Floor height at the foot of the stairs. 0 unless the wall starts partway up. */
  readonly baseHeight: Sx;
  readonly riserHeight: Sx;
  readonly treadDepth: Sx;
  /** How far each tread's front edge sticks out past the riser. Drawn only. */
  readonly nosing: Sx;
  /** Total risers, landings excluded. */
  readonly steps: number;
  /** Flat stretches part-way up: after riser `afterStep` (1..steps-1), flat for `depth`. Sorted, unique afterStep. */
  readonly landings: ReadonlyArray<{ readonly afterStep: number; readonly depth: Sx }>;
  /** Board running along the stair line; its top is `height` above the nosing line. */
  readonly skirt: { readonly height: Sx } | null;
  /** Optional. When set, everything from the nosing line up to `height` above it is kept clear. */
  readonly rail: { readonly height: Sx } | null;
}
```

Defaults: rises right, x = a third of the wall width, baseHeight 0, riser 7½", tread 10", nosing 1", 13 steps, no landings, skirt 9¼", rail 34". At most one stairs fixture per wall: once there is one, the add command for stairs is disabled with a short reason.

The upper floor: before the first riser the floor is flat at `baseHeight`. After the last riser it is flat at the top height out to the wall's edge (a stairwell's upper floor). The stairs, and the skirt and rail if set, are clipped to the wall's width.

**Schema:** `WallDoc.schemaVersion` goes 5 → 6 with an identity migration. Nothing old needs changing, but a build that predates stairs then refuses a stairs wall with the existing "saved by a newer version" message instead of failing validation. The zod schema in `doc/schema.ts` gets the new union member, and the limits in `doc/limits.ts` get the ranges below.

**Validation** (`doc/validate.ts` and `limits.ts`): riser 4"–9", tread 7"–16", nosing 0–2", steps 1–40, landing depth ≥ tread depth, skirt 2"–16", rail 28"–42". The top of the flight must stay below the ceiling (`baseHeight + steps × riser` ≤ wall height − 12"). Out-of-range input is clamped in the inspector, as other fixture fields are.

### Geometry (`packages/geometry/src/stairs.ts`, new)

Two pure functions describe a stairs fixture. All the other code builds on them.

- `stairProfile(f): Pt[]` is the stepped outline (riser, tread, riser, ..., landing, ...) from the lower floor to the upper floor, in wall coordinates. It's used for drawing and for the keep-out.
- `pitchLine(f, x): Sx` is the height of the **nosing line** at x: the line through the front edge of each tread, flat across landings and the lower and upper floors. Skirt and rail heights are measured from it, and the climb follows it. It's piecewise linear and continuous.

`keepOuts(wall, fixtures, c)` adds the stairs' obstacles. The layout engine only takes rectangles, so the shape is split into **one rectangle per tread column** (and one per landing, and one each for the lower- and upper-floor stretches when skirt or rail sit above them). Each rectangle runs from y = 0 up to the highest point in that column of whichever is highest: the tread, the skirt top or the rail top. Clearance is `edgeMargin`, the same as trim. The obstacle kind is `'trim'`, and ids are `stairs:<id>:<n>`.

The collision warnings (`doc/collisions.ts`) and `selectKeepOuts` already take every keep-out from `keepOuts`, so hand placement is warned with no further work. A tread column on a 7½/10 stair overstates the sloped band by under one riser. That's acceptable, and it keeps the shape exact at the treads.

### Canvas and editing

- `FixturesLayer.tsx` draws the stairs: the profile filled as a no-zone (the same style as keep-clear areas), each tread with its nosing, the skirt as a band along the nosing line, and the rail as a line when set. Selecting the stairs works like any fixture.
- The stairs are added from the same place doors and windows are added (wall features). Use the existing fixture command path in `doc/fixtures.ts`. Dragging moves `x` only (the flight stays on its floor).
- `FixtureInspector` gets a `StairsFields` section: direction toggle; start x; base height; riser; tread; nosing; steps; a landings list (add / remove / afterStep / depth); skirt on/off + height; rail on/off + height. The units and fields follow `FixtureFields.tsx`.
- `CenterlineLayer.tsx` draws the centreline climbing when the arrangement follows the stairs (see below), as a polyline at `pitchLine(x) + centerlineHeight`.

## Climbing arrangements

### When it applies

The wall has a stairs fixture, the mode is **row or salon**, **and** the run is a whole-wall run (on a wall with no usable layout areas) or a selected-pieces run. Grid and symmetric never climb. A **Follow the stairs** switch appears in the arrange controls only on walls with stairs, on by default. It's stored on the doc as `zone.followStairs?: boolean` (optional; absent reads as true when stairs exist). With it off, or for layout-area, group and shelf runs, arranging is flat and simply avoids the stairs keep-out.

### The transform

Let `rawLift(x) = pitchLine(stairs, x) − baseHeight`. It's 0 on the lower floor and rises with the flight.

**The lift is capped (my call).** A stair wall that isn't double height runs out of room: on a 144" wall with a 13-step flight, nosing + 58" goes above the ceiling margin across the top half of the flight. So the climb stops where the centreline would leave the usable band. Let `bandBottom(x)` be the top of the stairs keep-out (nosing line + the higher of skirt and rail, + edge margin). Let `bandTop` = wall height − ceiling margin. Then `lift(x) = min(rawLift(x), maxLift)`, where `maxLift` is the largest lift that keeps `baseHeight + centerlineHeight + lift` at or below the midpoint of `bandBottom..bandTop` at the top of the flight. On a double-height stairwell the cap never bites. On a single-height wall the arrangement climbs part way and then runs level, which is how such walls are hung in practice. `lift` stays continuous.

**Across the wall (my call).** A climbing run centres horizontally over the flight, not the wall: the flat zone keeps the full wall width, but the request's horizontal centre is the midpoint of the flight's span (first riser to last riser), clamped so the zone still contains it. This keeps a salon cluster rising with the flight instead of half on the lower floor. If the engine has no horizontal anchor option today, add an optional `anchorX` to `LayoutOptions`, defaulting to the zone centre so walls without stairs are unchanged.

1. **Flatten the request** (`doc/toLayoutRequest.ts`, and `toFillRequest.ts` for Fill). The engine gets a request in a frame where y′ = y − lift(x):
   - The stairs' own obstacles are replaced by a single flat band: from 0 up to `baseHeight` + the highest of skirt or rail above the nosing line. In the flat frame the nosing line is the flat line y′ = baseHeight.
   - Every other obstacle (doors, windows, fixtures, trim, staying pieces, keep-clear areas) is mapped conservatively. A rect spanning x0..x1 becomes y′ from `y − max lift(x0..x1)` to `y + h − min lift(x0..x1)`. Its x is unchanged.
   - The ceiling isn't flat in the flat frame: it falls by `lift(x)`. Fill the gap between the flattened zone top and `wallHeight − ceilingMargin − lift(x)` with stepped `'void'` obstacles (one per tread column, as for the keep-out) so nothing is placed that would end above the ceiling margin after lifting.
   - `anchorY` = `baseHeight + centerlineHeight`, so the arrangement centres 58" above the nosing line.
2. **The engine runs unchanged.**
3. **Lift** each placement: `y = y′ + lift(centre x)`, rounded to the quantum. Groups and shelves move as one block, so the block's centre is used and members keep their relative positions.
4. **Repair.** Check the lifted layout with `validatePlacements` against the **real** request (real obstacles, real zone). Where two pieces are now closer than the gap, raise the upper piece just enough to restore the gap, working bottom to top along the flight. If that puts it past the ceiling margin or into an obstacle, try lowering the lower piece instead. If neither works, the variant **fails** (my call): it's never applied with a broken gap. A single arrange returns the engine's existing failure result with a message saying the stairs left too little room. Shuffle skips variants that fail repair, and "Layout N of M" counts only the ones that passed. The repair never moves a piece sideways.

On walls without stairs, or with Follow the stairs off, steps 1, 3 and 4 are skipped and the request is byte-identical to today's.

### Fill the wall on a stairs wall (my call)

Fill doesn't climb. Fill uses the whole layout area, not a band around a centreline, so there's nothing to tilt. On a stairs wall it fills everything above the stairs no-zone, which the keep-out already provides with no flatten or lift. `toFillRequest.ts` changes only by picking up the stairs obstacles through `selectKeepOuts`, which it already reads. A climbing packed band is a non-goal for this round.

### What each mode looks like (confirmed by the spike and the owner)

- **Grid:** level, as on any wall, kept off the stairs by the no-zone.
- **Row:** a rising diagonal row.
- **Salon:** a cluster in a band climbing with the flight, as in the reference photo.
- **Symmetric:** level, as on any wall, kept off the stairs by the no-zone.

## Build order

1. **Spike (throwaway):** on two fixture stair walls, a double-height stairwell (13 × 7½/10, 200" wide, 216" tall) and a single-height one (same flight, 160" wide, 144" tall, where the lift cap bites), run flatten → engine → lift → repair for all four modes with 8–12 typical frames. Render the results on the debug page. It's done when, on both walls, at least 14 of 16 salon seeds pass repair, grid, row and symmetric pass every seed, and the owner says salon looks right. If salon fails often, stop and revisit approach B for salon only.
2. Geometry: `StairsFixture`, `stairProfile`, `pitchLine`, keep-outs. Unit tests.
3. Doc: schema v6, migration, limits, validation, defaults, fixture commands.
4. Canvas drawing and inspector; adding the stairs from wall features.
5. Climbing: the Follow the stairs flag, `anchorX` if needed, flatten/lift/repair in `toLayoutRequest`, the climbing centreline. Fill only picks up the keep-out.
6. E2E: add stairs, set steps and a landing, arrange in each mode, assert no collision warnings and that pieces sit above the nosing line + rail height. Also check a non-stairs wall's layouts snapshot unchanged.

## Left to the builder

- Where the pure flatten/lift/repair helpers live (a new `doc/stairsLayout.ts` is the obvious home).
- The exact drawing style, as long as it uses `theme.ts` attributes (no CSS classes, per PLAN §5).
- Copy for the inspector labels and the "too little room" message, following the existing tone.
- The arrange controls' layout for the Follow the stairs switch.
