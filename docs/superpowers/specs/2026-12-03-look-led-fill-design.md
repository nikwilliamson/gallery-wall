# Look-led Fill: design

Date: 2026-12-03. Status: approved by the owner, 2026-12-03.

## Intent

The frame inventory now carries the owner's own tags: a **colour family** on every row, the **looks** each frame works with, and, for about a third of rows, the look it is a **signature** piece of. Nine onboarding looks exist (`apps/web/src/onboarding/looks.json`) but nothing uses them, and Fill the wall still sorts frames into colours by keyword matching (`finishFamily` in `doc/catalog.ts`).

This work puts those tags to use, to make better-looking walls with less setup:

1. The app reads the inventory from the generated JSON, with the owner's tags.
2. The owner's colour families replace the app's eight keyword families.
3. Fill setup opens with the nine looks. Picking one **preselects** the other answers (layout, spacing, colours, what the frames hold, size preference) and decides which frames are preferred. Every preselected answer can still be changed before filling.
4. The fill engine gains two small options so the looks that need them read differently: a row cap (Japandi) and a focal frame (the anchor looks).

The owner's standard from the earlier fill work still holds: "make sick gallery walls", not polite ones.

## Goals

- `items/frameInventory.json` (regenerated today, schema 2, 684 rows, 228 products) is the app's catalogue source. The CSV stays the file the owner edits; the JSON is generated from it with `node items/convert.ts`.
- Every catalogue entry has its colour families, signature looks and works-with looks.
- The colour families everywhere in the app (Fill setup, Library filters, product grouping, fill matching) are the owner's 18, from the JSON.
- Fill setup's first question is the look, as a 3×3 grid of the nine looks. The default is no look picked (today's behaviour).
- Picking a look sets the other answers; changing one afterwards keeps the look and marks it edited ("Japandi, edited"). Picking the look again resets its answers.
- With a look picked, the frames a fill adds are its signature frames where they exist in the right size and colour, then frames that work with it, then other frames in the right colour.
- Japandi fills in one row; Mid-Century Modern and Organic Modern fills place one large frame first, near the centre.
- A look that the inventory can't supply in its colours falls back to close colours, and Fill setup says so.
- Saved Fill answers from before this change are read across, so nobody is asked again.

## Non-goals

- An onboarding look step, or looks in the Library or shopping list. (The owner said no.)
- Real anchor, linear and ledge layouts. They are a later project; this one maps them to the nearest existing layout.
- Real objects (mirrors, plates, baskets) from `items/wall-objects.json` in the fill. Done; see `docs/superpowers/specs/2026-12-03-wall-objects-design.md`.
- `items/frame-scraper/` and its copies of the converter and JSON. It does not work (bot blocking) and is ignored.
- The CSV's "Listed on site" column. Not carried.

## Anti-goals

- A look that only changes the colour. If Japandi, Minimal and Mid-Century fills look alike apart from frame colour, this has failed.
- A look that locks the person in. Every preselected answer stays editable.
- Losing a person's saved Fill answers, or a fill that silently ignores the colours they picked.
- A thin look quietly turning into a black-frame wall without telling the person.

## What exists today (facts the design rests on)

- `doc/catalogData.ts` imports `items/frameInventory.csv?raw`, parses it with `parseFrameCatalog` (`doc/frameCatalog.ts`) into `CatalogFrame` rows and builds the catalogue with `buildCatalog` (`doc/catalog.ts`). It is lazy-loaded (`loadCatalog`) to stay out of the main bundle. Entry ids come from retailer, product, finish and size label.
- `FinishFamily` (8 values: black, white, natural-wood, dark-wood, brass-gold, silver-chrome, colour, other) is derived by keyword from the finish. It is used in 12 files: `doc/catalog.ts`, `fillMenu.ts`, `fillMatch.ts`, `toFillRequest.ts`, `fillMessages.ts`, `product.ts`, `productPicker.ts`, `store/fillPrefs.ts`, `app/FillSetupDialog.tsx`, and the Library's `CatalogFilters.tsx`, `ProductBrowser.tsx`, `ProductList.tsx`. The wall document does not store a family (`productRef` has none), so no document migration is needed.
- Fill answers (`FillAnswers`, `doc/toFillRequest.ts`) include `look: 'grid' | 'mixed' | 'organic'`, `density` (airy 6", balanced 4", packed 2"), `sizePreference`, `contents` (photos ↔ art), and `families` (main colour first, about two thirds of the frames). They are saved per wall in localStorage (`store/fillPrefs.ts`, key `salon:fill:v2:<wallId>`), which already reads older shapes across.
- `matchFill` (`doc/fillMatch.ts`) chooses a product for each addition among entries whose family is one of `families`, sharing sizes out between colours, and keeps each colour's photo frames and art frames as sets.
- The engine (`packages/layout/src/fill/`) chooses sizes and positions; it knows nothing of products. `FillOptions` has `look`; `grid` runs `mosaicLayouts`, `mixed` and `organic` run `looseLayouts`. Tuning constants live in `fill/tuning.ts`.
- Inventory tags (all 684 rows). Colour families: Black 203, Gold 151, White 92, Light Wood 92, Silver 83, Dark Wood 60, Medium Wood 43, Bronze 38, Gray 29, Red 16, Stone 14, Natural Fiber 13, Green 12, Cream 11, Clear 6, Multicolor 4, Blue 3, Brown 2. A row may have several (a product sold in several colours). Walnut is mostly tagged Dark Wood; oak mostly Light Wood; rattan is Natural Fiber.
- Signature rows: Traditional 66, Mid-Century Modern 62, Eclectic Salon 39, Boho 21, Organic Modern 16, Modern Farmhouse 13, Industrial 4, **Minimal 0, Japandi 0**. Works-with is broad (Eclectic Salon 668, Boho 221 at the low end), so it is useful mostly for ruling frames out.
- Look ids in `looks.json` are kebab-case; tag values are display names. `traditional-grandmillennial` ("Traditional / Grandmillennial") is tagged as `Traditional`.

## Approaches considered

**A. Looks as presets only.** A look maps to Fill answers and a product ranking; the engine is untouched. Smallest, but Japandi's single row and the anchor looks' large central piece cannot be expressed, so those looks differ from others only by colour and spacing (the first anti-goal).

**B. Presets plus two small engine options (chosen).** Everything in A, plus a row cap and a focal frame in `FillOptions`. These are exactly what the agreed "nearest layout" mapping needs.

**C. A tuning profile per look inside the engine.** Highest ceiling, but overlaps the later project that builds the real anchor, linear and ledge layouts.

The owner picked B.

## The design

### 1. The JSON is the catalogue's source

- `doc/catalogData.ts` imports `items/frameInventory.json` instead of the CSV and builds catalogue rows from its products and variants. The lazy load stays.
- `CatalogFrame` gains `colorFamilies`, `signature` and `worksWith` (read from the variant, else its product).
- A variant with `finishOptions` (86 of them: one listing sold in several finishes) is split into one entry per finish, as the catalogue does today, and each entry takes the colour family at the same position (85 of 86 line up one to one). *Builder's call, settled in review.* The one that does not line up (Target's floral frames: three finishes, two families) takes all its families on each entry. So "several families" on one entry is mostly two-tone finishes such as Black; Gold. Everything else `parseFrameCatalog` produced comes from the JSON's parsed fields; what the JSON does not carry (e.g. the CSV line number used by the QA page) is dropped or replaced by the variant id.
- Entry ids stay stable: same retailer, product, finish and size label give the same id as today, so saved walls' `productRef`s still resolve.
- The CSV parser is removed if nothing else needs it (the QA page `#/frames` moves to the JSON too).
- The catalogue tests (`catalog.test.ts`, `frameCatalog.test.ts` and those that pin counts and example rows) are re-pinned to the JSON.
- `items/types.ts` (`ColorFamily`, `Look`, `COLOR_FAMILIES`, `LOOKS`) is the one definition of the tag values; the app imports it rather than redeclaring them.

### 2. The owner's colour families

- `FinishFamily` is replaced by `ColorFamily` (18 values) across the 12 files. An entry may belong to several; it matches a picked colour if any of its families is picked.
- Fill setup's colour picker and the Library filter show the owner's families, ordered by how many frames each has, each with a swatch. Families with no frames in the current filter are hidden.
- `fillPrefs` moves to key v3. Old answers are read across with a fixed map: black → Black; white → White; natural-wood → Light Wood + Medium Wood; dark-wood → Dark Wood; brass-gold → Gold + Bronze; silver-chrome → Silver; colour → Red + Green + Blue; other → dropped. The v2 key is forgotten with the wall, as v1 is today.
- `chooseFillFamily` (Salon picks a colour when none is given) works on the new families.

### 3. Looks in Fill setup

- A new first section, **Style**, shows the nine looks as a 3×3 grid of cards (name and the look's one-line signature), plus a "No style" choice selected by default.
- The existing grid/mixed/organic choice stays, as **Layout**, below. All answers stay editable.
- Picking a look sets these answers from a preset table in one file (`doc/lookPresets.ts`), and remembers which look it is:

| Look | Layout | Engine extra | Density | Colours (main first) | Holds | Size |
|---|---|---|---|---|---|---|
| Mid-Century Modern | organic | focal | balanced | Dark Wood, Medium Wood | mostly art | larger |
| Minimal | grid | none | balanced | Black, White | photos | medium |
| Japandi | mixed | one row, about half the width | airy | Light Wood | mostly photos | medium |
| Organic Modern | organic | focal | balanced | Light Wood, Cream | even | larger |
| Eclectic Salon | organic | none | packed | Gold, Black, Dark Wood | even | larger |
| Industrial | grid | none | packed | Black, Medium Wood | art | larger |
| Boho | organic | none | balanced | Natural Fiber, Light Wood | art | medium |
| Traditional / Grandmillennial | grid | none | balanced | Gold | mostly photos | larger |
| Modern Farmhouse | grid | none | balanced | White, Black | mostly photos | larger |

  Reasoning, for tuning later: layout maps the look's layout to the nearest fill look (anchor and salon → organic, linear → mixed, symmetric and ledge → grid). Density comes from the look's largest gap (up to 2.5" packed, up to 4.5" balanced, above that airy). Colours read the look's frames line against the owner's families (walnut is tagged Dark Wood). Holds reads the look's mat line (wide or cream mats → photos, none → art, mixed or optional → even).
- Changing any answer a look set keeps the look and shows "<Look>, edited". Picking the same look again restores its preset.
- Saved answers gain `styleId` (a look id or null). Older saved answers read as null.
- The engine extras (section 5) are not separate answers and have no control. They come from the look: they are sent only while a look is picked **and** the Layout answer is still the preset's (focal with organic, one row with mixed). Change Mid-Century to grid and the focal frame goes with it; with "No style" neither is sent. *Settled in review: keeps the setup to answers people understand, and means each option only has to work in the layout it was designed for (`looseLayouts`).* Saved answers store only `styleId`; the extras are worked out from it.

### 4. Frame choice by look

- With a look picked, candidates fall into three tiers: signature for the look, works with the look, the rest.
- The tiers rank **product lines within each set**, not single frames. `matchFill` keeps matching each colour's photo frames and art frames as one set, preferring one product line per set, as today; when it weighs lines, a signature line beats a works-with line, which beats the rest. A size the chosen line does not offer is matched by the best tier that does. *Settled in review: a set of frames from one line reads better than a scatter of signature frames from several, which is the earlier fill design's anti-goal.*
- Frames that do not work with the look are used only when no frame that does fits that size and colour.
- Within a tier the existing rules (one product line per colour where possible, price under a budget) apply unchanged.
- With no look picked, matching is as today.

### 5. Two engine options

- `FillOptions.maxRows?: number`: the most rows a fill may use in each space. Japandi's preset sends 1. With `mixed`, one row is a single line of frames of varying heights along the centerline.
- `FillOptions.rowSpan?: number`: the largest share of each space's width (0 to 1) a single-row fill may cover, centred. Japandi's preset sends about 0.5, so a wide wall keeps its empty wall rather than becoming a long strip. *The owner chose a cap over a full-width row.* Only applies with `maxRows: 1`.
- `FillOptions.focal?: boolean`: when true, the fill places one of its largest sizes first, near the centre of the space on the centerline, and builds the rest around it. Mid-Century Modern and Organic Modern send it.
- Both are optional; absent, fills are unchanged. They get named settings in `fill/tuning.ts` where tuning applies (e.g. how far off centre a focal frame may sit).

### 6. Thin looks

- The fallback applies only to colours **a look preset chose**. Colours the person picked or added by hand are never topped up, with or without a look. *Settled in review, from the anti-goal on ignoring the person's colours.*
- Before filling, Fill setup checks the menu the preset colours give (`buildFillMenu`, the whole menu after the budget and before photo narrowing). If a preset colour offers fewer than `FILL_FAMILY_MIN_SIZES` sizes, a fixed neighbour table adds a close colour: Natural Fiber → Light Wood; Light Wood → Medium Wood; Cream → White; Dark Wood → Medium Wood; Bronze → Gold; Gold → Bronze; Silver → Gray; any other colour → Black.
- Fill setup shows one line saying so ("Not many rattan frames, so some will be light wood.") and the added colour appears in the colour picker as an accent, which the person can remove.

## Constraints

- Lengths in the engine are sixteenths of an inch; money is whole cents (unchanged).
- The catalogue stays lazy-loaded off the main bundle.
- No change to the wall document schema.
- Project conventions apply: tests beside the code, run only the covering test files per step and the full suites once at the end.

## Left to the builder

- How `CatalogFrame` is shaped from the JSON, as long as entry ids stay stable and the catalogue's public functions keep working.
- The swatch colour for each of the 18 families.
- How `maxRows` and `focal` are implemented inside `looseLayouts` and `mosaicLayouts`, and their tuning values.
- The exact copy on the look cards, the "edited" marker and the fallback line, following the app's existing Fill setup voice.
- Whether "No style" is a card in the grid or a link beside it.
