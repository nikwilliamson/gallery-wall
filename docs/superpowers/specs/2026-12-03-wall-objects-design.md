# Wall objects: design

Date: 2026-12-03. Status: built.

## Goal

The owner's catalogue of 117 real wall objects (mirrors, plates, baskets, sculptures, lights, clocks, textiles and surface pieces) lives in `items/wall-objects.json`, version 2. The app now uses it in four places: the Library, the inspector, the shopping list and Fill the wall. Generic shapes remain for anything a person draws by hand.

## Decisions

- **JSON v2.** Each entry has `colorFamilies` (one or two, main first), `signature` and `worksWith`. There is no `looks` key. Two entries, `surface-books-stack` and `surface-books-row`, have no signature look, so they never match a look's tier.
- **One object path.** A catalogue piece is an `ObjectItem`, mirrors included. Nothing is a separate mirror item. The piece keeps `catalogRef` (`id`, `category`, `name`, `coreRatio`), a snapshot taken when it is placed, like `ProductRef`. The canvas and the shopping list read the snapshot, because the catalogue loads lazily and cannot be looked up while drawing. A renamed piece keeps its snapshot name in the shopping list. The item also carries `colorFamily`, which sets the fill colour.
- **Four new shapes.** `arch`, `capsule`, `radial` (sunburst) and `freeform` join `rect`, `circle`, `ellipse`, `roundedRect` and `polygon`, for nine in all. An arch is a polygon sampled at 24 arc steps and always stands upright. A capsule is a rounded rectangle with full radius. A sunburst is a polygon of rays with a core disc (`coreRatio`, default if absent). A freeform outline is seeded by the catalogue id, so every copy of one piece has the same silhouette. A non-square `circle` in the JSON is drawn as an `ellipse`, since the app's circle is square by nature.
- **Mirrors.** A catalogue mirror draws its body, then a glass inset band (`theme.glassFill`). A sunburst draws its core as a separate part.
- **Collision.** Catalogue pieces collide by bounding box, as generic objects do. Depth is rounded up to at least 1 Sx, since one catalogue depth is 0.1".
- **Schema 7.** `schemaVersion` is 7. The `addObjectCatalogFields` migration gives every existing object `catalogRef: null` and `colorFamily: null`. Walls from version 6 open unchanged, and version 8 is refused as newer.

## Library

- A section headed "Object catalogue" holds one list named "Object catalogue" with all 117 pieces. Search and a category select filter it. There is no look filter.
- With "All categories" the rows are grouped under plain category rows (`<li data-part="category">`, no role). With one category chosen, there are no group rows.
- Surface pieces appear in the Library only. They are not offered by Fill.
- The name "Object catalogue" avoids substring clashes with the existing "Objects", "Mirrors" and "Shelves" e2e queries.

## Inspector

- The header tag shows the singular category word (Mirror, Plate, Basket, Light and so on) for a catalogue piece, not "Object".
- A read-only row shows the piece's name and category. Shape and the other fields are editable as for any object.

## Shopping list

- Catalogue lines are keyed by catalogue id and size, so the same piece in the same size merges. They do not carry a price.
- Generic objects keep their current keys, which start with a shape word, so the two never merge.

## Fill the wall

- The catalogue loads only when the answers ask for mirrors or objects. A failed load means generic pieces only.
- **Candidates.** Lighting pieces, surface pieces and pieces that attach to a picture light are excluded. Mirrors are the category `mirror`. Objects are everything else.
- **Places.** Mirror places are chosen as before. Objects may take small and medium places, but only when the catalogue has object entries.
- **Fit.** A piece must fit un-turned, and its box must cover at least 45% of the place. It is centred in the place.
- **Ranking.** Look tier first (signature, then works with, then the rest), then colour-family match, then a seeded order. A piece is used at most once per fill.
- **Fallback.** A mirror place with nothing fitting gets a generic mirror. A small object place with nothing fitting gets a generic object. A medium object place with nothing fitting is skipped, so no generic shape fills it.
- **Presets.** Picking a look sets the mirror and object amounts too. The amounts are these:

| Look | Mirrors | Objects |
|---|---|---|
| Mid-Century Modern | none | few |
| Minimal | none | none |
| Japandi | none | none |
| Organic Modern | few | none |
| Eclectic Salon | none | some |
| Industrial | none | few |
| Boho | none | some |
| Traditional / Grandmillennial | few | few |
| Modern Farmhouse | few | few |

  With no look picked, the default is "None" for all three.

## Drawings

Every catalogue piece has its own drawing (`apps/web/src/objectArt/`, one file per category, keyed by catalogue id). A drawing is a list of plain SVG shapes in a box the piece's listed size in inches, y down; `body` paints in the piece's colour family and `glass` as mirror glass (`objectArt/types.ts`). The drawings load as their own chunk the first time a catalogue piece is drawn (`useObjectArt`). Until then, and for a piece with no drawing, the plain shape is drawn.

- On the wall the drawing replaces the plain shape, glass, glint and label; an unseen outline of the plain shape stays underneath (`data-part="body"`) and the drawing is `data-part="art"`. The shadow is the drawing's own parts in the shadow colour.
- The drawing is scaled to the piece's box, so a resized piece stretches, and turns a quarter turn with the piece.
- The Library rows, the Layers thumbnails and the `#/objects` page (every piece at one scale, by category, with look, colour and placement filters) use the same drawings.
- `objectArt.test.ts` holds the set to the catalogue: one drawing per id, in the listed box, in known paints.
- Collision and layout are still the bounding box.

## Non-goals

- iOS.
- A bulk picker.
- Pairs of pieces.
- `attachesTo` picture lights.
- Power and wiring.
- Trailing plants.
- Hung items.
- Prices.
