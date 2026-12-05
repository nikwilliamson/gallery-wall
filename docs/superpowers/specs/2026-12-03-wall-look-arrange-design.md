# One look for the wall: shared settings, and Arrange in Mixed and Organic

Date: 2026-12-03. Status: approved by the owner, 2026-12-03.

## Intent

Style, Size, Layout and Density are today answers to Fill the wall only (kept per wall in the browser by `store/fillPrefs.ts`, and shown in the inspector under Fill the wall since this morning). Arrange automatically has its own, unrelated choices: Grid, Row, Salon and Symmetric, a Gap, and "Straight lines". Its Salon packs every piece into one cluster round the largest, so on a filled wall it looks nothing like the fill.

The owner's main case: someone fills the wall, deletes a few frames, adds a few frames or objects of their own, then presses **Arrange's Shuffle**. That should give the same kind of wall again, rearranged, from exactly the pieces now on it.

So:

1. **Style, Size, Layout and Density become the wall's look**: set once, in one place, and followed by both Fill and Arrange.
2. **One Layout list** for both: Grid, Mixed, Organic, Row, Symmetric. Salon goes; Organic is the salon hang.
3. **Arrange learns Mixed and Organic**, placing only the pieces given, so its Shuffle after a fill gives "a similar look".

Fill the wall's own Shuffle keeps working as it does today: it walks the fill's pool of new fills. The owner's words: the rearranging behaviour "should only apply to the rearrange shuffle, not the fill the wall shuffle".

## Goals

- The wall stores its look: style, layout, size, density (and the exact gap, see below). It is saved with the wall, exported and opened with it, and undone and redone like other wall settings.
- The inspector's wall view has one **Look** section above Arrange automatically and Fill the wall, holding Style, Layout, Size and Density. Fill the wall no longer holds its own copy of them; the Fill wizard still asks them, and its answers are the wall's look.
- Arrange automatically arranges in the wall's Layout. Its Shuffle walks other arrangements in that Layout, counted ("Layout 2 of 16").
- Arrange in **Mixed** and **Organic** places every movable piece in scope exactly once, and adds, buys and deletes nothing. Locked pieces, and pieces outside the scope, stay where they are.
- After a whole-wall fill, an Arrange in the same Layout spreads the pieces over the same parts of the wall the fill used (both sides of a door, above a TV), as the fill did. It does not pull them into one cluster.
- Changing a Look setting re-runs what is on show: the fill on show (as since this morning), or the arrangement on show. With neither, it is only saved.
- Walls saved before this change open with their look read across: the last Arrange mode (Salon read as Organic), and the wall's Fill answers.

## Non-goals

- Fill learning Row and Symmetric as layouts of their own. Until it does, Fill reads Row as Mixed in one row (`maxRows: 1`, which the fill engine already supports) and Symmetric as Grid. The Fill wizard says so in the Layout help line when either is picked.
- Changing Fill the wall's Shuffle.
- Rearranging into exactly the fill's slots. A rearrangement follows the same rules; it is not the fill re-run.
- Arrange choosing sizes. Size is part of the look and Fill reads it; Arrange has the pieces it has, so it ignores Size.

## Anti-goals

- Arrange adding, buying or removing anything, or moving a locked piece.
- An Arrange Shuffle whose results look unrelated to each other or to the fill: the failure the owner reported.
- Two controls for one thing (a Density and a separate Gap that disagree).
- Arrange failing because the pieces do not tile a panel exactly. Every movable piece must be placed whenever it fits somewhere in scope.

## Decisions

These were settled with the owner, or are mine where marked.

### The Layout list

Grid, Mixed, Organic, Row, Symmetric, in that order, in two rows (owner's choice: merge into one list). Salon leaves the UI. Its engine code stays where Organic reuses parts of it (blocks of small frames, banded rows and columns). A wall, area or group whose stored mode is `salon` reads as `organic`.

### Where the look is kept (my call)

On the wall doc, as a new `look` field (schema 8, with a migration):

```ts
interface WallLook {
  styleId: LookId | null;
  layout: 'grid' | 'mixed' | 'organic' | 'row' | 'symmetric';
  size: SizePreference;            // Fill only
  density: 'airy' | 'balanced' | 'packed' | null; // null: a custom gap
  gap: Sx;                         // the gap the density stands for, or the typed one
}
```

- The migration takes `layout` from `zone.lastMode` (Salon becomes Organic; null becomes Mixed, Fill's default), and the gap from the wall's constraints. On first load, if the wall has Fill answers in the browser (`fillPrefs`), their style, size, layout and density win, as the last thing the person chose.
- `zone.lastMode` stays, meaning "the mode the wall was last arranged with" (it drives the "last used" mark and Shuffle's follow-on). It no longer chooses what Arrange runs.
- Fill's other answers (keep layout, contents, other pieces, colours, budget, how far down) stay Fill answers in `fillPrefs`. `FillAnswers` loses `look`, `sizePreference`, `density` and `styleId`; `buildFillRequest` reads them from the wall.

### Density and Gap (my call)

Density is the control: Airy, Balanced, Packed (6", 4", 2", as `FILL_DENSITY_GAP`). Beside it, the Gap length field shows the gap in use. Typing a gap that is none of the three sets density to custom (no segment pressed) and keeps the typed gap. Both Fill and Arrange use `look.gap`. Fill keeps its rule that a fill never hangs tighter than its density's gap (`fillGap`), so a custom gap under 2" still fills at 2". Grid's "different horizontal and vertical gaps" stays, under Grid. An area's own gap still overrides the wall's, as today.

### Style

Picking a style sets layout, size and density (and Fill's colours and contents, as the wizard does now), with "Style, edited" once one of its answers is changed (`isEdited`). The style's engine extras (Japandi's row cap, the anchor looks' focal frame) still apply only to Fill.

### What goes away from Arrange (my call)

- The four mode buttons, replaced by one **Arrange** button that runs the wall's Layout, beside Shuffle.
- "Straight lines" (Salon's `lineWeight`), since Salon leaves.
- "Row lines up by" stays, shown while the Layout is Row.

### Re-running on change

Changing a Look setting: if a fill is on show for the scope, refill in its place (`fillSession.run(..., { refill: true })`, as since this morning). If an arrangement is on show, arrange again in its place as one undo step, the way Shuffle replaces it. Otherwise save only.

### The inspector, as I propose it

```
Look
  Style    [Organic Modern ▾]
  Layout   [Grid] [Mixed] [Organic]
           [Row]  [Symmetric]
  Size     [Smaller | Medium | Larger]      (used by Fill)
  Density  [Airy | Balanced | Packed]   Gap [4"]

Arrange automatically
  Pieces   [Whole wall | Selected pieces]
  Areas    …as today…
  [Arrange]  [Shuffle]   Layout 2 of 16

Fill the wall
  [Fill the wall]  Change answers
  Added 25 frames…   Fill 2 of 13
  [Shuffle] [Shopping list]
```

The Size row says "(used by Fill)" in its help line, so it is not mistaken for something Arrange honours.

## Approaches considered for Arrange in Mixed and Organic

1. **Teach the fill engine to place a given set of pieces.** The closest match to a fill, since it is the fill's own tiler. But that tiler assumes any size can be used any number of times, and closes every row and stack to an exact length from tables built on that assumption (`closable`, `blockClosable` in `fill/loose.ts`). With a fixed set the cuts often cannot be finished, so it would fail to place pieces, and it is the deepest surgery.
2. **Fill, then match.** Run the fill with the sizes on the wall, then put each real piece in the slot nearest its size. Cheap, but slots and pieces never correspond one-for-one: holes where slots go unused, uneven gaps where pieces are smaller than their slots. That works against the reason for the change.
3. **New Mixed and Organic modes in the arrange engine, built for a fixed set of pieces** (chosen). Arrange already has the pool and Shuffle counting, locked pieces as obstacles, layout areas, stairs, validation of every placement, and Salon's code that stacks real pieces into rows and columns at an exact gap. The fill's look rules come across as scoring. Every movable piece is placed.

Chosen: 3. The owner left the how to me.

## How Mixed and Organic arrange (the parts decided)

- **Same parts of the wall as a fill.** For a whole-wall or area run, the clear panels are worked out the way Fill works them out (`choosePanels` as `fill/mosaic.ts` uses it, round obstacles and kept pieces with the gap). The pieces are shared among the panels in proportion to each panel's clear area, a piece going only where it fits. Each panel is then laid out on its own. A "Selected pieces" run arranges in the region Arrange uses for a selection today.
- **Within a panel, Mixed**: rows across the panel, each row's pieces chosen so the row's widths sum close to the panel's (or a block narrower than the panel, centred, when there are too few pieces to span it). Rows differ in height; a piece shorter than its row hangs centred in it. A row's joints avoid lining up with the row below. A row's gaps may stretch up to the fill's limit (`LOOSE_STRETCH.mixed`) to close it; past that, the row is centred and left short.
- **Within a panel, Organic**: the largest pieces as anchors, with smaller pieces gathered into blocks beside them (stacks and short rows, as Salon's `blocks.ts` groups small frames), tiers that do not run as lines across the panel.
- **Placement in a panel** follows the fill: centred across it, on the centerline as far as it allows.
- **Scoring** uses the fill's terms where they apply: even gaps, no columns lining up through rows (`lines`), twins in line, composition (largest piece near the centerline), coverage of the panel. It also adds how close the layout's band count and row heights come to the Layout's character, so Grid, Mixed and Organic arrangements stay distinct.
- **Pool and Shuffle**: up to 16 distinct layouts, walked as Fill's pool is since this morning (`rankPool`: the best first, then of the best four not yet shown, the one that moves most pieces). `variants` in the result gives the count, so the hint reads "Layout N of M".
- **Failure**: if a piece fits nowhere in its share, the pieces are shared again with that piece placed first. If that fails, the run fails with a reason, as the other modes do (`fit.ts`). Nothing is placed partly.

## Calls made after the builder check (mine; the owner left the how to me)

1. **Shuffle in every Layout.** Grid and Row get pools too, so Shuffle works whatever the Layout. Grid varies which pieces share a row, and their order. Row varies the order. Symmetric keeps its pool, and Mixed and Organic have theirs. Shuffle is disabled only when a pool holds one layout, with a message saying so. The Salon fallback in `shuffleHints` goes.
2. **Grid spreads by panel too.** In a whole-wall or area run, Grid shares the pieces among panels the way Mixed and Organic do, then lays each panel out as a grid. The owner's case includes filling in Grid and then pressing Arrange's Shuffle. Row and Symmetric stay one group, as today.
3. **Region.** Panel-sharing runs work in Fill's region (`selectLayoutArea`, ceiling band included), so whatever a fill placed fits back. Other runs keep `selectArrangeArea`.
4. **Layout areas.** As today: a whole-wall run on a wall with layout areas runs each area on its own, in the area's mode or else the wall's Layout, with panels worked out inside each area. The count over areas works as it does today. Fill's area fill follows the area's Layout when it has one.
5. **Stairs.** Organic takes over Salon's climbing with the flight (`followsStairs`: Row and Organic). Mixed and Grid hang level, clear of the stairs, as Fill does.
6. **The other session's `fillMix.ts` and `lookPresets.ts` work** lands first, or is agreed with that session before this plan touches those files. The plan's first steps avoid both files.
7. **Few pieces stay together.** Pieces are shared among panels only while the largest clear panel cannot hold them all at the look's gap. Otherwise they hang as one group in the best panel, so a hand-placed wall of a few pieces stays one group, as with Salon today. A filled wall, which needs the whole wall, spreads as the fill did.
8. **Gap.** `look.gap` replaces the inspector's unsaved `layoutGap`, and is what Fill and Arrange hang at. `constraints.minGap` stays the wall's minimum for manual placement, snapping and validation, as today. Density and the Gap field never set a gap under `constraints.minGap`, and say so when one is typed.

## Decided during the build

- **Full walls rearrange within their slots.** A wall a fill packed (about 93% of its clear area at the gap) can't be re-packed from scratch at the same gap by rows or blocks. So Mixed and Organic know where each piece hangs now. When the wall is that full (padded density over 85%), or a fresh layout can't place every piece, Shuffle moves pieces between the current slots, each to a slot it fits, and mirrors panels. Pieces just added or out of place go into the free space left. A fresh layout runs whenever there is room. This keeps the look and always places a fill's own pieces.

## Constraints

- Lengths are sixteenths of an inch. Placements are on the quantum grid. Every result must pass `validatePlacements`.
- The engine stays pure and deterministic: the same pieces, wall and seed give the same layout, whatever order the pieces arrive in (as Salon's `canonicalOrder`).
- Arrange runs in the layout worker, sharing its latest-wins slot with Fill.
- Time: a whole-wall Arrange of 60 pieces in Mixed or Organic, under the same budget as Salon today (`fill.timing.test.ts`, and the arrange timing tests).
- Other sessions edit this checkout. Session gallery-wall-81 is changing, on 2026-12-03:
  - `lookPresets.ts`: presets gain `mirrors` and `objects`, which `presetAnswers` and `isEdited` read.
  - `fillMix.ts`: `chooseOtherPieces` takes an optional real-object source.
  - `store/fillSession.ts`, `store/actions/fill.ts` and `app/fillSession.ts`.

  The plan touches these files last, building on that session's versions. `store/fillSession.ts` takes the look from `presetOf(answers.styleId)`, which must be re-pointed at the wall's look. The doc schema is now 7; the wall's look takes it to 8.

## Acceptance

- The owner's case, as an end-to-end test on the example room: fill at the defaults, delete three frames, add two frames and an object, press Arrange's Shuffle. Every piece is placed once, none overlaps, locked pieces have not moved, nothing was added or removed, and pieces hang on both sides of the door as the fill had them.
- On the example room after a fill, Arrange in Mixed and Organic: each consecutive Shuffle moves at least half the pieces, and the pool holds at least 8 layouts.
- The Look section's settings change both Fill's next fill and Arrange's next arrangement; changing one with a fill or arrangement on show replaces it in one undo step.
- Walls saved before the change open with their look read across, including a stored `salon`.
- Accessibility audit clean on the new inspector, as today.

## Left to the builder

- The row-partitioning and block-building algorithms, and every tuning constant, within the decisions above.
- How the Look section and the per-area Layout choice are laid out within the inspector's existing patterns.
- The migration's code, its tests, and how Fill's wizard shows the shared answers (it asks the same four questions, writing the wall's look).
- Whether Row and Symmetric in Fill get a help line beyond "Fill hangs Row as one Mixed row, and Symmetric as Grid".
