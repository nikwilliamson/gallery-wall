# Real frames and "Fill the wall": design

Date: 2026-12-02. Status: draft for the owner's approval.

## Intent

Salon plans a gallery wall to scale. Today it offers fifteen generic frame sizes and arranges whatever the person adds. Two things are missing:

1. The frames a person can actually buy. `items/frameInventory.csv` lists 636 retailer frames; only a QA page (`#/frames`) reads it.
2. A way to finish a wall. A person with a few frames and a lot of wall has to guess what else to buy and where it goes.

This design makes every inventory frame selectable, and adds **Fill the wall**: the app uses every frame the person already has, then chooses real, purchasable frames to fill the remaining space, and places them. Every frame the fill adds comes from the inventory file, so each can be linked out for purchase and, later, earn commission.

The owner's words on the result: not "reasonable" or polite; "make sick gallery walls". The first version is expected to need tuning.

## Goals

- Every drawable row of `items/frameInventory.csv` (601 of 636 today) can be browsed, searched, filtered and added to the wall, from the Library and from onboarding.
- A frame added from the inventory remembers its product: retailer, product name, finish, size label, price, link.
- The shopping list shows products with prices, links and a total.
- Fill the wall, in two styles (mosaic and dense salon), where the arranger decides which sizes it needs and the inventory supplies them.
- Fill uses every frame marked "I already have this"; keeps locked frames where they are; can keep the whole current layout in place and extend around it.
- Shuffle steps through different fills. One undo step undoes a fill.
- The look of each style is driven by named settings in one file, so tuning does not mean rewriting.

## Non-goals

- Commission or affiliate tracking itself. (The link a person follows goes through one function, so tracking parameters can be added in one place later.)
- Live prices or stock. The file is the source.
- Products other than frames (canvases, mirrors, shelves) in the fill.
- Filling with generic sizes. The fill never adds a frame that is not an inventory product.
- Changes to Grid, Row or Symmetric.

## Anti-goals

- A timid fill: a tidy cluster in the middle of a big empty area is a failure.
- Filler: frames jammed into leftover holes around an arrangement, ragged edges, odd sizes with no composition.
- A fill that drops or ignores a frame the person owns.
- A fill that silently removes frames the person chose. Removal happens only after the setup step says so.
- A wall of twenty unrelated finishes. The added frames read as a set.

## What exists today (facts the design rests on)

- `apps/web/src/doc/frameCatalog.ts` parses the CSV (`parseFrameCatalog`), turns a row into a drawable `FrameItem` (`catalogFrameItem`: outer size, moulding width, mat, colour from the finish) and groups rows by retailer and product (`groupCatalog`). 35 rows have no usable outer size and are not drawn. The CSV reaches the bundle through a `?raw` import in `frames/FramesPage.tsx`.
- The inventory has 245 distinct outer sizes as written (236 ignoring which way up), from 3 × 3" to 36.2 × 48". 152 sizes appear once. 520 rows have a price ($1.49 to $359, median $49.50); 116 do not. Finish names are not normalised (87 distinct, e.g. "Black" and "black").
- A frame in the wall document (`FrameItem`, `apps/web/src/doc/types.ts`) has no field for a product. The schema is strict and at version 3; a new field means version 4 and a migration. `shopping.ts` already anticipates an optional `productRef`.
- "I already have this" is `owned` on every item; the inspector has the checkbox; the shopping list lists what is not owned, merges identical pieces, and has no prices.
- The Library offers `FRAME_PIECES` as a grid of tiles (click or drag to add). Onboarding's "Choose your frames" adds counts of generic sizes and can arrange them (`addPickedPieces`: add, arrange, merged into one undo step).
- Arranging runs in a worker. A run only moves existing items; it never adds or removes. Locked pieces and keep-clear areas go to the engine as obstacles. Layout areas split a whole-wall run.
- The engine (`packages/layout`) takes items with fixed sizes and returns positions. Nothing in it chooses sizes. It has free-space helpers: `clearRegions(zone, obstacles)` (maximal clear rectangles) and `roomOf` (capacity). Lengths are sixteenths of an inch; the layout quantum is 1/8".
- The Salon arranger is being improved on this branch (centring on the centerline, low-frame penalty, focal piece, straight lines, cohesion, pool variety). The dense-salon style inherits all of it.

## Approaches considered

**A. Choose a set, then arrange it.** Estimate capacity, pick a mix of sizes, run the Salon arranger, add or drop and retry. Reuses the arranger's quality rules; cannot close a space exactly because the arranger only positions what it is given.

**B. Arrange, then plug holes.** Fast, but it is the filler look the owner rejects.

**C. Fixed templates scaled to the space.** Tidy, but ignores owned frames, doors, a TV and irregular areas.

**D. A size-choosing arranger (chosen).** A new engine module that is given the space, the frames that must be used, and the menu of sizes the inventory offers, and returns a layout that says which size goes where. The owner's point decided this: the picker and the fill cannot be separate, because the arranger has to run to learn which sizes it needs. D contains two generators behind one interface: the mosaic (only possible when the arranger chooses sizes) and the dense salon (approach A made ambitious, plus exact-fit additions).

The owner asked for both styles, with the expectation that the first pass is refined afterwards.

## The design

### 1. One catalogue

A catalogue module in `apps/web/src/doc/` (growing out of `frameCatalog.ts`) is the single source for the picker and the fill.

- Loaded from `items/frameInventory.csv` at build time (`?raw`), parsed once, on first use, off the main bundle (lazy import).
- Each drawable row becomes a catalogue entry with a stable id (derived from retailer, product, finish and size label; the id must survive re-ordering of the file), its `CatalogFrame` data, and its drawable form.
- Finishes are normalised into families for filtering and matching (black, white, natural wood, dark wood, brass/gold, silver/chrome, colour, other), keeping the retailer's own finish name for display.
- The 35 rows that cannot be drawn are left out of both features and listed on the QA page as now.
- A filter object (retailers, finish families, outer-size range, price range, orientation, text search) with one function that applies it. The picker's current filter is what the fill is allowed to draw from.

### 2. A frame remembers its product

`FrameItem` gains an optional `productRef`: the catalogue id plus a snapshot of retailer, product, finish, size label, price and URL. The snapshot keeps a saved wall meaningful if the file later changes or drops the row. Schema version 4 with a migration (no change to existing items). Generic frames have no `productRef`.

Changing a product frame's size, moulding or mat by hand in the inspector clears `productRef` (it is no longer that product); rotating, moving, locking and marking as owned keep it. The inspector shows the product (name, retailer, price, link) when present.

### 3. The picker

In the Library, "Frame sizes" becomes two tabs: **Real frames** (the inventory) and **Any size** (today's fifteen generic sizes, for frames a person already owns).

Real frames:

- Search box (product, retailer, finish, size).
- Filters: retailer, finish family, size (small / medium / large by outer long side, plus exact art size such as 8 × 10), price range, "on sale".
- Results grouped by product: one tile per product showing the frame drawn in its finish, the name, retailer and price range, with its sizes as chips. Click or drag a size to add it, exactly as the generic tiles work.
- The list is virtualised; only visible tiles render.
- Sort: relevance to what is on the wall (same product, then same finish family), then price.

Onboarding's "Choose your frames" step offers the same browser beside the generic counts.

### 4. The shopping list

Lines for product frames show product, retailer, finish, size, unit price, quantity, line total and a link; identical products merge. Generic unowned pieces list as today with no price. A total for priced lines, with a note of how many lines have no price. CSV export gains the product columns. The link goes through one `productLink(ref)` function.

### 5. Fill the wall: what the person does

A **Fill the wall** button in the inspector's "Arrange automatically" section (and in an area's inspector, to fill one layout area).

Pressing it opens a short setup step:

1. **"Have you marked every frame you already have?"** Lists the frames on the wall with a checkbox each (the `owned` flag), so they can be ticked there.
2. **"Keep your current layout where it is?"** Yes: every frame on the wall stays put and the fill extends around it (for growing an existing gallery wall). No: locked frames stay; owned frames are used but may move; frames that are neither locked nor owned are removed and replaced by the fill. The step says how many frames "No" would remove.
3. **Frame size:** mostly smaller, mostly medium, mostly larger.
4. **Style:** mosaic or dense salon.

It also shows the picker's active filter as the pool the fill draws from ("West Elm and CB2, black, under $80: 41 products"), editable there, with an optional budget cap.

Then it runs. The result lands as one undo step: frames moved, frames removed (if chosen), frames added. A summary names what happened ("Added 14 frames, $812. 3 of your frames moved.") with a link to the shopping list. Shuffle gives another fill with the same answers; the answers are remembered per wall, so pressing Fill again does not ask twice (a "Change" link reopens the step).

Added frames are ordinary frames with a `productRef`, not owned, not locked. The person can swap one for another product of the same outer size from its inspector ("Other frames this size").

If the space cannot take any inventory frame (too small, or the filter leaves nothing that fits), the fill says so and names the cause; it never adds a non-inventory frame.

### 6. Fill the wall: the size-choosing arranger

A new module in `packages/layout/src/fill/`, run in the worker as a new job kind. The engine stays free of product data: it sees sizes, not products.

**Input**

- The space: the wall's arrange area or one layout area, the obstacles (fixtures, trim, keep-clear areas, a TV), and the frames that stay put (locked, or all of them when "keep layout" is on) as obstacles with the gap around them. For a whole-wall fill over several layout areas, each area is filled in turn.
- The frames that must be used and may move: owned, unlocked frames (when "keep layout" is off).
- The menu: the distinct outer sizes available under the filter, each with how many products offer it and its cheapest price, and whether it may hang either way up.
- Options: style, size preference, gap, centerline, seed, budget, the cap on how many frames may be added (bounded by the document's item limit).

**Output**

- A position for every must-use frame.
- A list of additions: a menu size, which way up, and a position.
- The same `variants {index, count}` contract as today, so Shuffle works unchanged.
- Or a failure with a reason the app can word.

Every output passes the same validity check as an arrange run (inside the space, clear of obstacles, at least the gap apart).

**Mosaic.** The space is cut into cells whose sizes are menu sizes, separated by one even gap, with a crisp rectangular outline.

- Start from the clear rectangles of the space (`clearRegions`), choosing a set that does not overlap; each becomes a panel to tile. Panels beside a door or above a TV are tiled on their own and share lines with their neighbours where they meet.
- Tile a panel as bands: columns (or rows) whose widths are menu widths, each column a stack of menu heights that adds up to the panel height with the gaps. A dynamic-programming search over the menu finds the stacks; with about 240 sizes most heights can be met exactly or within a small tolerance.
- Where the stack cannot close exactly, the remainder is absorbed by stretching the gaps in that column evenly, up to a named limit (a few sixteenths per gap). Past the limit the candidate is discarded.
- Large cells may span two columns, so the result is not a plain grid.
- Must-use frames are fixed-size cells the search has to include; a candidate that leaves one out is discarded.
- The size preference shifts which menu sizes the search favours; the centerline pulls the largest cells toward 58" on centre.
- Many candidates are generated from the seed; each is scored and the best distinct ones form the pool.

**Dense salon.** An organic outline, packed to the edges.

- Choose a set: one or two anchor pieces sized to the space, then a graded mix down to small frames according to the size preference, to a target coverage well above what a normal arrange aims for.
- Arrange the must-use frames and the set with the Salon arranger (so centring, the low-frame penalty, the focal piece, lines and cohesion all apply).
- Then close it: where clear pockets remain between frames or between the cluster and the edge of the space, add the menu size that fits at exactly the gap; where the set did not fit, drop the smallest addition and re-run. Bounded to a fixed number of rounds.

**Scoring (both styles)**, weights in `fill/tuning.ts`:

- Coverage of the space (the main term: a timid fill scores badly).
- An even gap everywhere; in the mosaic, how little the gaps had to stretch.
- Composition: a clear largest piece near the centerline, sizes graded rather than random, no frame centred at knee height, nothing jammed against the ceiling line.
- Lines: shared edges across panels and bands.
- How well the size preference was honoured.
- Cost against the budget, and a mild preference for sizes many products offer (so the product match has choices).

### 7. From sizes to products

Back in the app, each added size is matched to a product from the filtered catalogue:

- Only products of exactly that outer size.
- Prefer the finish families already on the wall; with none, pick one family for the whole fill (seeded) so the additions read as a set. A setting allows "mixed finishes".
- Prefer priced products; prefer the same product line across sizes where a line offers several of the needed sizes.
- Deterministic for a seed.

The matched frame is drawn as the catalogue draws it (moulding, mat, colour) and carries its `productRef`.

### 8. Settings that will be tuned

One file per place (`fill/tuning.ts` in the engine, a small constants block in the app for product matching): target coverage per style, the gap-stretch limit, size-preference curves, score weights, the number of candidates, the time budget, the finish-set rule. Each with a comment on what it trades off. The first version ships with a harness like the arrangement work's: the example room and a few fixture walls filled in each style and size preference, measured (coverage, gap evenness, low frames, cost) and rendered to pictures, because this will be judged by eye.

## Constraints

- Deterministic for a given wall, answers and seed.
- The fill runs in the worker within a time budget; the latest job wins, as now.
- The document's limits hold (500 items); a fill that would exceed them adds fewer and says so.
- Accessibility as the rest of the app: the picker and the setup step are fully keyboard-operable, filters are labelled, axe stays clean.
- The refreshed look's rules apply (shared `ui/` pieces, tokens, the lint guards).
- No network: the catalogue is bundled.

## Calls I made (the owner has not ruled on these)

- Rows with no price can be picked by hand but are not chosen by the fill unless nothing priced offers that size, since the fill reports a total.
- Frames may hang either way up unless they are square.
- "Keep layout: No" removes frames that are neither locked nor owned, after the setup step has said how many.
- Added frames are neither owned nor locked.
- Hand-editing a product frame's size, moulding or mat detaches it from its product.
- A whole-wall fill treats each layout area separately; with no layout areas it fills the wall's arrange area.
- Generic sizes stay available under "Any size".
- Fill offers mosaic and dense salon only; Grid, Row and Symmetric are unchanged.

Added after a builder's read of this document:

- **Only frames are moved or removed by a fill.** Canvases, mirrors, TVs, shelves (with what sits on them) and objects always stay where they are and are obstacles, whatever the setup answers. The removal count in the setup step counts frames only. An owned canvas or mirror is not a mosaic cell.
- **The budget is a hard cap, enforced in the engine in one pass.** The finish family for the additions is chosen before the engine runs (from the wall, the filter, or the seed), and the menu carries, per size, the cheapest price within that family. The engine never returns a fill whose menu prices exceed the cap; product matching then stays inside that family and may only pick a dearer product of the same size while the total stays under the cap. With "mixed finishes" the menu price is the cheapest across the filter.
- **Mosaic with "Keep layout: Yes".** The kept frames are obstacles; the mosaic tiles the clear rectangles around them and takes its lines from the kept group's outer edges where it meets them. It is allowed, and the setup step notes that dense salon suits extending an organic wall. Kept frames are never snapped or moved.
- **Owned frames outside every layout area** on a whole-wall fill go to the nearest area with room; if none has room, the fill fails and says which frame.

## Open question for the owner

**What is "the space" when no layout area is drawn?** Today's arrange area is the full wall width from just above the baseboard to 12" below the ceiling, and furniture is not modelled. Coverage is the main score, so a fill of a bare wall would run floor to ceiling, including behind a sofa. The owner earlier refused a hard floor for arranging ("that's what no zones are for"). Options: (a) fill the whole arrange area and rely on keep-clear areas, with the setup step offering "Suggest areas" when none are drawn; (b) with no layout area, fill a band around the centerline sized from the wall; (c) require a layout area before filling. This document assumes (a) until the owner says otherwise.

## Build order

1. Catalogue (ids, finish families, filter), `productRef` and schema version 4.
2. The picker in the Library and onboarding; inspector shows the product.
3. Shopping list with products, prices, links, total.
4. Fill engine interface, validity, harness; the mosaic generator.
5. The dense-salon generator.
6. Product matching, the setup step, the worker job, applying a fill as one undo step, Shuffle, the summary.
7. Tuning pass against the harness pictures.

Steps 1 to 3 are app-only. Steps 4 to 6 touch the engine and wait for the arrangement-quality work on this branch to land, since the dense salon stands on it.

## Left to the builder

- The catalogue id scheme and the virtualised list's implementation.
- The exact search inside the mosaic (band order, how spanning cells are proposed, pruning) within the stated behaviour.
- The scoring formulae and starting weights.
- The setup step's layout, within the app's existing dialog patterns.
