# Real Frames and "Fill the Wall" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every drawable inventory frame can be browsed, filtered, added and bought from the app, and "Fill the wall" uses the frames a person owns, then chooses and places real, purchasable frames to fill the space in a mosaic or a dense salon.

**Architecture:**
- App side: one catalogue module (`apps/web/src/doc/catalog.ts`, data lazily loaded from `catalogData.ts`) feeds the Library picker, onboarding, the inspector, the shopping list and the fill. A frame remembers its product in an optional `productRef` (schema version 4).
- Engine side: a new `packages/layout/src/fill/` module takes spaces, obstacles, must-use frames and a menu of sizes (never products) and returns positions plus additions (a menu size, which way up, where). Two generators sit behind one `fill()` entry: the mosaic (panels, bands closed by dynamic programming) and the dense salon (a chosen set arranged by Salon's own pool, then pockets closed).
- The fill runs in the layout worker as a third job kind on the same latest-wins tracker. A fill session in the app builds the request, matches each added size to a product, validates, and commits moves, removals and additions as one undo step.

**Tech Stack:** pnpm monorepo; React 19, TypeScript, Tailwind 4, Zustand, radix-ui (shadcn components in `components/ui`), zod 4, Immer; Vitest 5 (+ fast-check) for `layout` and `web` projects; Playwright + axe for e2e.

**Spec:** docs/superpowers/specs/2026-12-02-inventory-fill-design.md (including "Calls I made", the builder's-read additions, and "The space, decided by the owner").

## Global Constraints

Spec, verbatim where it states them:
- "Deterministic for a given wall, answers and seed." In the engine: no clock, no `Math.random`, only `+ - * /` and `sqrt` in scores, and every sort ends in an id tie-break. The time budget is enforced by evaluation caps in `fill/tuning.ts`, never by reading a clock.
- "The fill runs in the worker within a time budget; the latest job wins, as now." A fill and an arrange run share the one latest-wins `JobTracker`: either supersedes the other.
- "The document's limits hold (500 items); a fill that would exceed them adds fewer and says so." (`MAX_ITEMS` in `apps/web/src/doc/limits.ts:26`.)
- "Only frames are moved or removed by a fill. Canvases, mirrors, TVs, shelves (with what sits on them) and objects always stay where they are and are obstacles, whatever the setup answers. The removal count in the setup step counts frames only."
- "The fill never adds a frame that is not an inventory product."
- "The engine stays free of product data: it sees sizes, not products."
- "The budget is a hard cap, enforced in the engine in one pass."
- "Accessibility as the rest of the app: the picker and the setup step are fully keyboard-operable, filters are labelled, axe stays clean."
- "The refreshed look's rules apply (shared `ui/` pieces, tokens, the lint guards)." No palette classes, no hex in class names, colours via tokens (`eslint.config.js` blocks at lines 48-66). Use `ui/Segmented`, `ui/Callout`, `ui/headings`, `ui/states`, `ui/PieceThumb` and `components/ui/*` before writing anything new.
- "No network: the catalogue is bundled." Product links are plain `<a target="_blank" rel="noreferrer">`; nothing is fetched.

From the repo:
- Lengths are integer sixteenths of an inch (`Sx`), y up from the floor. Every position the fill returns is a multiple of the quantum, 2 (1/8", `LAYOUT_QUANTUM`). Sizes may be odd.
- Money is whole cents (`priceCents`, `budgetCents`) everywhere below the UI; dollars appear only in text.
- `apps/web/src/doc/**` and `packages/**` stay free of React and DOM (lint `noUi`).
- Existing arrange behaviour is unchanged: no change to `distribute`, `distributeAreas`, Salon's behaviour, or the arrange job and result types. `apps/web/src/store/layoutSession.ts` is not edited by this plan.
- Engine tasks never edit `packages/layout/src/salon/**` (another plan owns it); they consume its exports.
- Timing tests stay green (`salon.timing`, `areas.timing`, `symmetric.timing`, and the new `fill.timing`). Coverage thresholds stay: 95 lines / 95 statements / 95 functions / 90 branches on `packages/*/src` (`vitest.config.ts:12`).
- Commands: one file `pnpm vitest run --project layout|web <file>`; everything `pnpm test`; `pnpm lint`; `pnpm typecheck`; e2e `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e [spec]`. Every task ends with `pnpm lint` and `pnpm typecheck` clean.

Plan's calls that bind every task (details in the owning task):
- Catalogue id: `retailer|product|finish|sizeLabel`, each trimmed, lower-cased, runs of whitespace made one space (unique on today's file; survives re-ordering).
- A row's finish family comes from its first listed finish, as its drawing colour does.
- Fill answers and the fill seed are remembered per wall in localStorage (`salon:fill:<wallId>`), like `scaleCuePrefs.ts`; not in the document and not in the schema. The catalogue filter is session UI state (`uiStore.catalogFilter`), shared by the picker and the setup step.
- A pool (mosaic or dense salon) is a function of the request without the seed; `options.seed` picks `index = seed mod count` from it, so Shuffle walks one pool. (The spec's "candidates generated from the seed" is read as Salon's fixed generator seed.)
- The fill's finish family is chosen before the engine runs, from the wall, else seeded by a hash of the wall's id (not the Shuffle seed), so Shuffle keeps one menu.

## Review Focus

1. **Shuffle or Fill after the person edited the wall.** Shuffle replaces the last fill by undoing it; if anything was edited since, an undo would throw that edit away. Expected: Shuffle then runs as a plain fill on the wall as it is, and undoes nothing. Pinned in Task 14.
2. **An imported wall carrying a hostile or broken `productRef`.** The inspector and shopping list render `url` as a link. Expected: the schema refuses any URL that is not `https://`, with the item's path in the message. Pinned in Task 2.
3. **A wall at or near 500 pieces.** Expected: the fill adds only what fits, says it added fewer, and on a full wall says so and changes nothing. Pinned in Tasks 13 and 14.
4. **A saved product frame whose row has left the inventory.** Expected: inspector and shopping list show the snapshot; "Other frames this size" still lists same-size products; nothing crashes on a missing id. Pinned in Tasks 4 and 6.
5. **A pool the fill cannot draw from**: a filter matching nothing, or only unpriced sizes with a budget set. Expected: no frames added and a sentence naming the cause and the filter. Pinned in Tasks 12 and 14.

## Dependencies and order

- Tasks 1-6 (spec build order steps 1-3) are app-only and **can run now**. Order: 1 → 2 → 3 → 4, 3 → 5, 2 → 6.
- Tasks 7-16 touch or depend on the engine and run **after arrangement-quality**: they start only once docs/superpowers/plans/2026-12-02-salon-arrange-quality.md has landed on this branch (its Task 13 committed). The dense salon (Task 11) stands on it; the scorer (Task 7) uses its `lines`. Order: 7 → 8 → 9 → 10 → 11; 7 → 12 → 13 → 14 → 15; 10, 11, 15 → 16.
- Interfaces consumed from the arrangement-quality plan (names as that plan and the code define them):
  - `layoutSalon: LayoutFn` and `canonicalOrder(items)` (`salon/layout.ts`, its Task 2).
  - `makeEnv(obstacles, zone, opts)`, `choosePlan(env, items)` (`salon/plan.ts`) and `buildPool(env, plan, items): Pool` with `Pool.layouts: Ranked[]` (each `Ranked.frames` boxes carrying `.item`), at most `POOL_SIZE` = 16 (`salon/pool.ts`, `salon/tuning.ts:460`), and the contract that every pool layout passes `validatePlacements` (its Global constraints).
  - `lines(frames: readonly Box[], gap: number, q: number): number` (`salon/shape.ts`, its Task 6), used by the fill's scorer (Task 7) for both styles.
  - `variantIndex(seed, count)` (`salon/layout.ts`) and the `variants {index, count}` semantics, unchanged (its Global constraints).

## Execution (model and effort per task)

| Task | When | Model | Effort |
|---|---|---|---|
| T1 catalogue | can run now | sonnet | high |
| T2 productRef, schema 4 | can run now | sonnet | high |
| T3 Library picker | can run now | opus | high |
| T4 inspector product, swap | can run now | sonnet | medium |
| T5 onboarding real frames | can run now | sonnet | high |
| T6 shopping list | can run now | sonnet | high |
| T7 fill interface, validity, score | after arrangement-quality | opus | high |
| T8 mosaic panels and bands | after arrangement-quality | opus | high |
| T9 mosaic candidates, pool, `fill()` | after arrangement-quality | opus | high |
| T10 fill harness | after arrangement-quality | sonnet | high |
| T11 dense salon | after arrangement-quality | opus | high |
| T12 menu, family, matching | after arrangement-quality | opus | high |
| T13 fill request, apply, prefs | after arrangement-quality | opus | high |
| T14 worker job, fill session | after arrangement-quality | opus | high |
| T15 setup step and fill UI | after arrangement-quality | opus | high |
| T16 tuning pass | after arrangement-quality | opus | high |

---

### Task 1: Catalogue: entries, ids, finish families, filter, lazy loading

**When:** can run now. **Model:** sonnet / high.

**Files:**
- Create: `apps/web/src/doc/catalog.ts` (pure, no CSV import)
- Create: `apps/web/src/doc/catalogData.ts` (the only new `?raw` import of `items/frameInventory.csv`)
- Test: `apps/web/src/doc/catalog.test.ts`
- Unchanged: `apps/web/src/doc/frameCatalog.ts`, `apps/web/src/frames/FramesPage.tsx` (the QA page keeps listing all 636 rows, the 35 undrawn included).

**Interfaces:**
- Consumes: `parseFrameCatalog`, `catalogFrameItem`, `parseSizePair`, `CatalogFrame` (`doc/frameCatalog.ts`); `FrameItem`, `Sx` (`doc/types.ts`).
- Produces (`catalog.ts`):
```ts
export type FinishFamily = 'black' | 'white' | 'natural-wood' | 'dark-wood' | 'brass-gold' | 'silver-chrome' | 'colour' | 'other';
export const FINISH_FAMILIES: readonly FinishFamily[]; // in the order above
export const FINISH_FAMILY_NAMES: Readonly<Record<FinishFamily, string>>; // 'Black','White','Natural wood','Dark wood','Brass and gold','Silver and chrome','Colour','Other'
export function finishFamily(finish: string): FinishFamily;
export function catalogId(row: Pick<CatalogFrame, 'retailer' | 'product' | 'finish' | 'sizeLabel'>): string;
export function sizeKey(w: Sx, h: Sx): string; // short side first, sixteenths: '144x176'
export function toCents(dollars: number | null): number | null; // Math.round(d * 100)
export function formatPrice(cents: number): string; // '$80', '$63.50', '$1,234'
export interface CatalogEntry {
  readonly id: string; readonly row: CatalogFrame; readonly family: FinishFamily;
  readonly item: FrameItem;          // catalogFrameItem's drawing, at the origin, as listed
  readonly productKey: string;       // `${retailer}\u0000${product}\u0000${finish}`
  readonly lineKey: string;          // `${retailer}\u0000${product}`
  readonly priceCents: number | null; readonly regPriceCents: number | null;
  readonly artSizes: readonly string[]; // short-long inch keys: '8x10', '4.5x6.5'
}
export interface CatalogProduct {
  readonly key: string; readonly retailer: string; readonly product: string; readonly finish: string; readonly family: FinishFamily;
  readonly entries: readonly CatalogEntry[]; // smallest outer area first, then id
  readonly minPriceCents: number | null; readonly maxPriceCents: number | null;
}
export interface Catalog {
  readonly entries: readonly CatalogEntry[]; // file order, drawable rows only
  readonly byId: ReadonlyMap<string, CatalogEntry>;
  readonly products: readonly CatalogProduct[]; // order of each product's first row
  readonly undrawn: readonly { readonly row: CatalogFrame; readonly reason: string }[];
  readonly retailers: readonly string[]; // first-appearance order
  readonly artSizes: readonly string[]; // by area, then key
}
export function buildCatalog(rows: readonly CatalogFrame[]): Catalog; // throws `Duplicate catalogue id: <id>`
export function entriesOfSize(entries: readonly CatalogEntry[], key: string): CatalogEntry[]; // sizeKey of item.rect equals key, input order
export function loadCatalog(): Promise<Catalog>; // memoised `import('./catalogData')`
export type SizeBand = 'small' | 'medium' | 'large';
export const SIZE_BAND_SMALL_BELOW = 224;  // outer long side < 14" is small
export const SIZE_BAND_LARGE_ABOVE = 384;  // outer long side > 24" is large; between is medium
export function sizeBand(w: Sx, h: Sx): SizeBand;
export type ShapeFilter = 'any' | 'square' | 'rectangular';
export interface CatalogFilter {
  readonly retailers: readonly string[]; readonly families: readonly FinishFamily[]; readonly sizeBands: readonly SizeBand[]; // empty = all
  readonly artSize: string | null; readonly minPriceCents: number | null; readonly maxPriceCents: number | null;
  readonly onSale: boolean; readonly shape: ShapeFilter; readonly text: string;
}
export const EMPTY_FILTER: CatalogFilter;
export function matchesFilter(entry: CatalogEntry, filter: CatalogFilter): boolean;
export function applyFilter(catalog: Catalog, filter: CatalogFilter): CatalogEntry[]; // file order
export function filteredProducts(catalog: Catalog, filter: CatalogFilter): CatalogProduct[]; // each with only its matching entries; empty products dropped
export function sortProducts(products: readonly CatalogProduct[], onWall: { readonly productKeys: ReadonlySet<string>; readonly families: ReadonlySet<FinishFamily> }): CatalogProduct[];
export function describeFilter(filter: CatalogFilter, productCount: number): string;
```
- Produces (`catalogData.ts`): `export const CATALOG: Catalog`.

Rules the implementer cannot infer:
- `finishFamily`: take the first finish of a list (split on `,` `/` `&`, as `finishColor` does), lower-case it, and return the family of the first keyword it contains as a whole word, in this order (plan's call): marble→other, travertine→other, graphite→black, black→black, white→white, ivory→white, cream→white, bone→white, light walnut→natural-wood, walnut→dark-wood, dark ash→dark-wood, dark oak→dark-wood, dark brown→dark-wood, burlwood→dark-wood, brown→dark-wood, brass→brass-gold, gold→brass-gold, bronze→brass-gold, silver→silver-chrome, chrome→silver-chrome, nickel→silver-chrome, natural→natural-wood, oak→natural-wood, ash→natural-wood, birch→natural-wood, pine→natural-wood, wheat→natural-wood, light wood→natural-wood, lightwood→natural-wood, rattan→natural-wood, acacia→natural-wood, tan→natural-wood, gray-blue→colour, gray-green→colour, olive→colour, green→colour, red→colour, multicolored→colour; anything else (gray, acrylic, clear, blank) → other.
- Price filter: with either bound set, unpriced entries do not match. `onSale` means `regPriceCents !== null`. `shape`: square when the outer `w === h`.
- Text search: lower-case; replace `\s*[x×]\s*` between digits with `x` in both the query and `${retailer} ${product} ${finish} ${FINISH_FAMILY_NAMES[family]} ${sizeLabel}`; every whitespace-separated query token must be a substring.
- `artSizes` of an entry: `row.art` and `parseSizePair(row.matText)`, each as `${short}x${long}` with JS number formatting, de-duplicated.
- `sortProducts`: products with `key` in `onWall.productKeys` first, then those whose family is in `onWall.families`, then by `minPriceCents` ascending with unpriced last, then retailer, product, finish by plain `<` comparison.
- `describeFilter` parts in this order, joined by `, `: retailers ("A and B", "A, B and C"), families (lower-case names, same joining), size bands, `for 8 × 10 art`, price (`under $80` / `over $20` / `$20 to $80`), `on sale`, `square` or `rectangular`, `matching "oak"`; then `: N products` (`1 product`). No parts: `All frames: N products`.

- [ ] **Step 1: Write the failing tests** in `catalog.test.ts` (read the real CSV with `readFileSync` as `frameCatalog.test.ts:235` does):
```ts
// 'gives every drawable row an entry with a unique id'
expect(catalog.entries.length).toBe(601); expect(catalog.undrawn.length).toBe(35);
expect(catalog.byId.size).toBe(601); expect(catalog.products.length).toBe(235);
// 'the id survives re-ordering the file'
expect(buildCatalog([...rows].reverse()).entries.map((e) => e.id).sort()).toEqual(catalog.entries.map((e) => e.id).sort());
// 'catalogId normalises case and spaces'
expect(catalogId({ retailer: ' CB2', product: 'Abel  Black Picture Frame', finish: 'Black', sizeLabel: '5x7' })).toBe('cb2|abel black picture frame|black|5x7');
// 'today's file: 224 outer sizes either way up, 495 priced, 115 on sale' (measured on the drawable rows)
expect(new Set(catalog.entries.map((e) => sizeKey(e.item.rect.w, e.item.rect.h))).size).toBe(224);
expect(catalog.entries.filter((e) => e.priceCents !== null).length).toBe(495);
expect(applyFilter(catalog, { ...EMPTY_FILTER, onSale: true }).length).toBe(115);
// 'finish families'
expect(['Black', 'black stained', 'Graphite', 'White Marble', 'Golden Calacatta Marble', 'Light Walnut', 'Dark Walnut', 'walnut effect', 'Light Ash', 'Antique Bronze', 'Warm Silver', 'dark gray-blue', 'gray', 'Multicolored', '', 'brass, black, silver', 'Ivory/Antique Brass', 'oak effect/dark-brown'].map(finishFamily))
  .toEqual(['black', 'black', 'black', 'other', 'other', 'natural-wood', 'dark-wood', 'dark-wood', 'natural-wood', 'brass-gold', 'silver-chrome', 'colour', 'other', 'colour', 'other', 'brass-gold', 'white', 'natural-wood']);
// 'size bands by outer long side'
expect([sizeBand(100, 223), sizeBand(100, 224), sizeBand(100, 384), sizeBand(10, 385)]).toEqual(['small', 'medium', 'medium', 'large']);
// 'search reads 8 x 10 as 8x10 and needs every word'
expect(applyFilter(catalog, { ...EMPTY_FILTER, text: 'abel 8 x 10' }).map((e) => e.id)).toContain('cb2|abel black picture frame|black|8x10');
expect(applyFilter(catalog, { ...EMPTY_FILTER, text: 'abel zebra' })).toEqual([]);
// 'a price bound leaves out unpriced rows'
expect(applyFilter(catalog, { ...EMPTY_FILTER, minPriceCents: 0 }).every((e) => e.priceCents !== null)).toBe(true);
// 'describes the filter as the setup step shows it'
expect(describeFilter({ ...EMPTY_FILTER, retailers: ['West Elm', 'CB2'], families: ['black'], maxPriceCents: 8000 }, 41)).toBe('West Elm and CB2, black, under $80: 41 products');
expect(describeFilter(EMPTY_FILTER, 1)).toBe('All frames: 1 product');
expect([formatPrice(8000), formatPrice(6350), formatPrice(123400)]).toEqual(['$80', '$63.50', '$1,234']);
// 'sorts on-the-wall product, then family on the wall, then price, unpriced last' (four synthetic products P1..P4)
expect(sortProducts([p4unpriced, p3cheap, p2familyOnWall, p1onWall], onWall).map((p) => p.key)).toEqual([p1onWall.key, p2familyOnWall.key, p3cheap.key, p4unpriced.key]);
// 'loads once'
const a = await loadCatalog(); expect(await loadCatalog()).toBe(a); expect(a.entries.length).toBe(601);
```

- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc/catalog.test.ts`. Expected: FAIL, cannot resolve `./catalog`.

- [ ] **Step 3: Implement** every export above in `catalog.ts`, and `CATALOG = buildCatalog(parseFrameCatalog(csv))` in `catalogData.ts` with `import csv from '../../../../items/frameInventory.csv?raw'`. Nothing statically imports `catalogData.ts`; `loadCatalog` is its only door.

- [ ] **Step 4: Run to pass.** Same command, then `pnpm vitest run --project web apps/web/src/doc/frameCatalog.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/doc/catalog.ts apps/web/src/doc/catalogData.ts apps/web/src/doc/catalog.test.ts
git commit -m "Add one frame catalogue: stable ids, finish families, a filter, loaded on first use"
```

---

### Task 2: A frame remembers its product (schema version 4)

**When:** can run now (after Task 1). **Model:** sonnet / high.

**Files:**
- Modify: `apps/web/src/doc/types.ts:91-97` (`FrameItem.productRef?`), `:198` (`schemaVersion: 4`)
- Modify: `apps/web/src/doc/schema.ts:234-241` (frame member), `:352` (`z.literal(4)`)
- Modify: `apps/web/src/doc/migrations.ts:9` (`CURRENT_SCHEMA_VERSION = 4`), `:23-39` (comment paragraph and step `{ from: 3, migrate: (raw) => raw }`)
- Modify: `apps/web/src/doc/defaults.ts:57` (`schemaVersion: 4`)
- Modify: `apps/web/src/store/actions/items.ts:222-242` (`updateItem`), `:261-272` (`bulkEdit`)
- Create: `apps/web/src/doc/product.ts`; Test: `apps/web/src/doc/product.test.ts`
- Tests to update: `apps/web/src/doc/serialize.test.ts:62-64,105-109,235-249`, `apps/web/src/doc/owned.test.ts:50,67`, `apps/web/src/doc/schema.test.ts` (new cases), `apps/web/src/store/actions/items.test.ts` (new cases), `apps/web/e2e/persistence.spec.ts:320`, `apps/web/e2e/shopping.spec.ts:436`, `apps/web/e2e/areas.spec.ts:554` (3 → 4)

**Interfaces:**
- Consumes: `CatalogEntry`, `finishFamily`, `FinishFamily` (Task 1); `createFrame` (`defaults.ts`), `nextItemLabel` (`items.ts`), `oriented`, `orientationOf`, `sizePresetFor`, `type Orientation` (`framing.ts`).
- Produces:
```ts
// types.ts
export interface ProductRef { id: string; retailer: string; product: string; finish: string; sizeLabel: string; priceCents: number | null; url: string }
// FrameItem gains: productRef?: ProductRef   (optional; absent on generic frames)
// product.ts
export function productRefOf(entry: CatalogEntry): ProductRef;
export function productKeyOf(ref: ProductRef): string; // same construction as CatalogEntry.productKey
export function productLink(ref: ProductRef): string;  // ref.url today: the one place tracking parameters will go
export function productFrameItem(doc: WallDoc, entry: CatalogEntry, orientation: Orientation, corner: Pt): FrameItem; // entry.item turned to `orientation` (a square stays as listed), mat turned with it, label nextItemLabel(doc,'frame'), sizePreset sizePresetFor, productRef productRefOf(entry), fresh id
export function detachesProduct(current: FrameItem, change: { rect?: Rect; frameWidth?: Sx; frameColor?: string; mat?: MatSpec | null }): boolean;
export function frameFamily(item: FrameItem): FinishFamily | null; // productRef → finishFamily(ref.finish); palette id black→black, white→white, natural-oak→natural-wood, walnut→dark-wood, gold→brass-gold, silver→silver-chrome; custom hex → null
export function wallFinishes(doc: WallDoc): { readonly productKeys: ReadonlySet<string>; readonly families: ReadonlySet<FinishFamily> }; // over every frame on the wall
```
- Schema for `productRef` (strict): `id` non-empty, at most 1000 characters; `retailer`, `product`, `finish`, `sizeLabel` as `labelSchema`; `priceCents` a whole number 0..10,000,000 or null; `url` a string of at most 2000 characters matching `^https://`, message `expected an https:// link`.
- `detachesProduct` is true when the size changes as a set (`{w,h}` short side first differs: a move or a swap of width and height is not a change), or `frameWidth`, `frameColor` or `mat` (deep) differs. Frame colour is included on the recommendation in Questions 4.

- [ ] **Step 1: Write the failing tests.**
```ts
// schema.test.ts 'productRef: a frame may name its product; the link must be https'
expect(parseDoc(withRef({ ...ref, url: 'javascript:alert(1)' })).errors[0]).toMatch(/items\.f1\.productRef\.url.*expected an https:\/\/ link/);
expect(parseDoc(withRef({ ...ref, priceCents: -1 })).ok).toBe(false);
expect(parseDoc(withRef({ ...ref, priceCents: 1.5 })).ok).toBe(false);
expect(parseDoc(withRef({ ...ref, extra: 1 } as never)).ok).toBe(false);
expect(parseDoc(withRef(ref)).ok).toBe(true);
// serialize.test.ts 'a version 3 wall opens as version 4 with nothing else changed'
expect(migrate(v3)).toEqual({ ...v3, schemaVersion: 4 });
expect(CURRENT_SCHEMA_VERSION).toBe(4); // and the trail tests at :62-64 end at 4, the future-version test uses 5
// product.test.ts
expect(productRefOf(abel8x10)).toEqual({ id: 'cb2|abel black picture frame|black|8x10', retailer: 'CB2', product: 'Abel Black Picture Frame', finish: 'Black', sizeLabel: '8x10', priceCents: 6300, url: 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702' });
const f = productFrameItem(doc, abel8x10, 'landscape', { x: 32, y: 48 });
expect([f.rect.w, f.rect.h]).toEqual([176, 144]); expect(f.productRef?.id).toBe(abel8x10.id); expect(f.frameColor).toBe(abel8x10.item.frameColor);
expect(detachesProduct(f, { rect: { ...f.rect, x: 0 } })).toBe(false);
expect(detachesProduct(f, { rect: { ...f.rect, w: 144, h: 176 } })).toBe(false);
expect(detachesProduct(f, { rect: { ...f.rect, w: 160 } })).toBe(true);
expect(detachesProduct(f, { frameWidth: f.frameWidth + 8 })).toBe(true);
expect(detachesProduct(f, { frameColor: 'white' })).toBe(true);
expect(detachesProduct(f, { mat: null })).toBe(f.mat !== null);
// items.test.ts 'hand edits to size, moulding, colour or mat detach a product frame, in the same undo step'
updateItem(store, f.id, { rect: { ...f.rect, w: 160 } }); expect(item().productRef).toBeUndefined();
store.getState().undo(); expect(item().productRef?.id).toBe(abel8x10.id);
for (const keep of [{ label: 'Hall' }, { rect: { ...f.rect, x: 64 } }]) { updateItem(store, f.id, keep); expect(item().productRef).toBeDefined(); }
setItemsLocked(store, [f.id], true); setOwned(store, [f.id], true); rotatePieces(store, [f.id]); expect(item().productRef).toBeDefined();
bulkEdit(store, [f.id, generic.id], { field: 'frameWidth', value: sx(24) }); expect(item().productRef).toBeUndefined();
```

- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc apps/web/src/store/actions/items.test.ts`. Expected: FAIL (no `productRef` in the schema, version 3, missing module).

- [ ] **Step 3: Implement** the types, schema, migration step (comment: "3 → 4 adds `productRef` on a frame, optional: no data changes"), `product.ts`, and in `updateItem` / `bulkEdit` delete `productRef` inside the same commit recipe when `detachesProduct(current, applied)` holds. `duplicate.ts` already copies the item, so a duplicate keeps its product.

- [ ] **Step 4: Run to pass.** `pnpm vitest run --project web` then `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e persistence.spec.ts shopping.spec.ts areas.spec.ts`. Expected: PASS.

- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/doc apps/web/src/store/actions/items.ts apps/web/src/store/actions/items.test.ts apps/web/e2e/persistence.spec.ts apps/web/e2e/shopping.spec.ts apps/web/e2e/areas.spec.ts
git commit -m "Let a frame remember its product (schema version 4); hand edits to its size, moulding, colour or mat detach it"
```

---

### Task 3: The Library picker: "Real frames" and "Any size"

**When:** can run now (after Task 2). **Model:** opus / high.

**Files:**
- Create: `apps/web/src/components/ui/tabs.tsx` (shadcn Tabs over `radix-ui` `Tabs`, token classes only)
- Create: `apps/web/src/app/useCatalog.ts`
- Create: `apps/web/src/panels/library/ProductBrowser.tsx` (search box, filters disclosure, count, list), `CatalogFilters.tsx` (filter controls, reused by Task 15), `ProductList.tsx` (windowed list of product tiles)
- Create: `apps/web/src/doc/windowRange.ts`; Test: `apps/web/src/doc/windowRange.test.ts`
- Modify: `apps/web/src/panels/library/GalleryPieces.tsx:159-160` (Frames becomes the two tabs; "Any size" holds today's `SizeChips` with `label="Frame sizes"`)
- Modify: `apps/web/src/doc/library.ts:16-36` (`LibraryPiece.product?`), `:162-172` (`createPiece` frame case), new `productPiece`
- Modify: `apps/web/src/store/actions/items.ts:419-445` (accept a piece or an id)
- Modify: `apps/web/src/panels/library/useLibraryDrag.ts:62,164` (hand over the held piece)
- Modify: `apps/web/src/store/uiStore.ts` (state, setters; `reset` keeps both as preferences)
- Tests: `apps/web/src/doc/library.test.ts`, `apps/web/src/store/actions/items.test.ts`, `apps/web/src/store/uiStore.test.ts`
- E2E: create `apps/web/e2e/real-frames.spec.ts`; modify `apps/web/e2e/helpers.ts` (new `showAnySizes`), `apps/web/e2e/a11y.spec.ts`, and every spec that clicks a generic frame (`grep -l 'data-piece="frame:\|name: .Frame sizes.' apps/web/e2e/*.spec.ts`, 26 files today)

**Interfaces:**
- Consumes: Task 1 catalogue API (`loadCatalog`, `filteredProducts`, `sortProducts`, `describeFilter`, `CatalogFilter`, `EMPTY_FILTER`, `formatPrice`, `CatalogEntry`, `CatalogProduct`); Task 2 `productFrameItem`, `wallFinishes`.
- Produces:
```ts
// app/useCatalog.ts
export function useCatalog(): Catalog | null; // null until loadCatalog resolves
// doc/windowRange.ts
export function tileOffsets(heights: readonly number[]): number[]; // prefix sums, length n + 1, starting 0
export function windowRange(offsets: readonly number[], scrollTop: number, viewport: number, overscan: number): { start: number; end: number }; // rows [start, end) meeting [scrollTop - overscan, scrollTop + viewport + overscan)
export const TILE_BASE_PX = 72; export const CHIP_ROW_PX = 28;
export function productTileHeight(sizeCount: number, chipsPerRow: number): number; // TILE_BASE_PX + ceil(n / chipsPerRow) * CHIP_ROW_PX
// doc/library.ts
// LibraryPiece gains: readonly product?: CatalogEntry   (type-only import; no catalogue data in the main bundle)
export function productPiece(entry: CatalogEntry): LibraryPiece; // id `product:${entry.id}`, kind 'frame', name sizeLabel, label `${product}, ${sizeLabel}`, w/h portrait (short side w), sizeId null, shape null, product entry
// createPiece: a piece with `product` returns productFrameItem(doc, piece.product, orientation, corner)
// store/actions/items.ts
export function addLibraryPiece(store: DocStore, ui: UiStore, piece: LibraryPiece | string, orientation: Orientation): ItemId | null;
export function placeLibraryPiece(store: DocStore, ui: UiStore, piece: LibraryPiece | string, orientation: Orientation, corner: Pt): ItemId | null;
// store/uiStore.ts
readonly libraryFrameTab: 'real' | 'any'; // default 'real' (Questions 1)
readonly catalogFilter: CatalogFilter;     // default EMPTY_FILTER; the fill's pool too
setLibraryFrameTab(tab: 'real' | 'any'): void; setCatalogFilter(filter: CatalogFilter): void;
// panels/library/CatalogFilters.tsx
export function CatalogFilters({ catalog, idPrefix }: { catalog: Catalog; idPrefix: string }): JSX.Element; // reads and writes uiStore.catalogFilter
// panels/library/ProductBrowser.tsx
export interface ChipProps { onClick?(e: React.MouseEvent<HTMLElement>): void; onPointerDown?(e: React.PointerEvent<HTMLElement>): void; onPointerMove?(e: React.PointerEvent<HTMLElement>): void; onPointerUp?(e: React.PointerEvent<HTMLElement>): void; onPointerCancel?(e: React.PointerEvent<HTMLElement>): void }
export function ProductBrowser({ chipProps, idPrefix }: { chipProps: (entry: CatalogEntry) => ChipProps; idPrefix: string }): JSX.Element;
// e2e/helpers.ts
export async function showAnySizes(page: Page): Promise<void>; // selects the Library's "Any size" tab if it is not selected
```

Plan's calls (UI):
- Tabs: `role="tablist"` labelled "Frames", tabs "Real frames" and "Any size". The library orientation toggle turns product sizes as it turns generic ones.
- Filters sit under a "Filters" disclosure button whose name carries the active count ("Filters, 2 on"). Retailer and finish family are labelled `<fieldset>` checkbox groups; size is a `components/ui/toggle-group` of Small / Medium / Large (multiple); art size a labelled `<select>` ("Any art size" plus `catalog.artSizes` shown as `8 × 10`); price two labelled number inputs "Min $" / "Max $"; "On sale" checkbox; shape a labelled `<select>`; "Clear filters" button. The search box is labelled "Search frames".
- A product tile (`data-testid="product-tile"`, `role="listitem"` with `aria-setsize`/`aria-posinset`) shows a `PieceThumb` in the product's frame and mat colours (style values, not classes), the product name, retailer and price range (`$40-$63`, `No price`), and one chip per size (`data-product-size={entry.id}`, text `sizeLabel`, `aria-label` `${product}, ${sizeLabel}, ${price}`), wired to `chipProps(entry)`.
- The windowed list renders only rows from `windowRange(offsets, scrollTop, viewportHeight, 400)`, with spacer elements above and below; tile heights come from `productTileHeight(sizes, chipsPerRow)` with `chipsPerRow` measured from the list width (ResizeObserver). A chip receiving focus calls `scrollIntoView({ block: 'nearest' })`, so Tab walks the whole list.
- Order: `sortProducts(filteredProducts(catalog, filter), wallFinishes(doc))`. Loading: "Loading frames…" (`role="status"`). No match: "No frames match. Clear a filter or change the search." with the Clear button.
- In the Library, `chipProps` is `handlersFor(productPiece(entry))` from `useLibraryDrag`, so click and drag behave exactly as the generic tiles.

- [ ] **Step 1: Write the failing unit tests.**
```ts
// windowRange.test.ts
const off = tileOffsets([100, 100, 100, 100, 100]);
expect(off).toEqual([0, 100, 200, 300, 400, 500]);
expect(windowRange(off, 150, 200, 0)).toEqual({ start: 1, end: 4 });
expect(windowRange(off, 150, 200, 100)).toEqual({ start: 0, end: 5 });
expect(windowRange(off, 480, 200, 0)).toEqual({ start: 4, end: 5 });
expect(productTileHeight(5, 4)).toBe(128);
// library.test.ts 'a product piece makes that product, turned with the library'
const item = createPiece(doc, productPiece(abel8x10), 'landscape', { x: sx(0), y: sx(0) });
expect([item.rect.w, item.rect.h]).toEqual([176, 144]); expect(item.type === 'frame' && item.productRef?.id).toBe(abel8x10.id);
expect(productPiece(abel8x10).id).toBe('product:cb2|abel black picture frame|black|8x10');
// items.test.ts 'adds a product from the library as one undo step, selected'
const id = addLibraryPiece(store, ui, productPiece(abel8x10), 'portrait');
expect(store.getState().doc.items[id!]).toMatchObject({ type: 'frame', productRef: { id: abel8x10.id } });
expect(store.getState().undoStack.length).toBe(1); expect(ui.getState().selection).toEqual([id]);
expect(addLibraryPiece(store, ui, 'frame:8x10', 'portrait')).not.toBeNull(); // ids still work
// uiStore.test.ts 'the frame tab and the catalogue filter are preferences: reset keeps them'
```

- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc/windowRange.test.ts apps/web/src/doc/library.test.ts apps/web/src/store/actions/items.test.ts apps/web/src/store/uiStore.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the interfaces and UI above. `useLibraryDrag.ts:62` passes `held.current ?? effect.pieceId`; `:164` passes `piece`.

- [ ] **Step 4: Write the e2e tests** in `real-frames.spec.ts`:
  - `'Real frames opens first and lists products; the search narrows them'`: the "Real frames" tab has `aria-selected="true"`; type `abel` in "Search frames"; a tile containing "Abel Black Picture Frame" is visible; the count text matches `/: \d+ products?$/`.
  - `'filters are labelled and narrow the list; Clear filters brings it back'`: tick finish "Black" → every visible tile's finish text is a black finish; the Filters button name contains "1 on".
  - `'clicking a size adds that product; dragging one drops it where it lands'`: click `[data-product-size="cb2|abel black picture frame|black|8x10"]` → one more piece, selected, inspector width `9"` and height `11"`; drag another chip onto the canvas → a piece at the drop point.
  - `'only the tiles on screen are rendered, and the last product can be reached'`: `[data-testid="product-tile"]` count below 40; scroll the list to its end → the last product's tile is visible.
  - `'keyboard: Tab reaches the search, the filters and the chips; Enter on a chip adds it'`.
  - In `a11y.spec.ts`, new `'axe: the Library with Real frames open and the filters unfolded'`: no serious or critical violations.
  - In `helpers.ts`, `showAnySizes(page)`; call it before the first generic-frame click in each of the 26 specs.

- [ ] **Step 5: Run to pass.** `pnpm vitest run --project web`, then `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e`. Expected: PASS, all specs.

- [ ] **Step 6: Commit.**
```bash
git add apps/web/src apps/web/e2e
git commit -m "Offer every inventory frame in the Library: search, filters, a windowed list of products, click or drag a size to add it"
```

---

### Task 4: The inspector shows the product, and swaps it for another of the same size

**When:** can run now (after Task 3). **Model:** sonnet / medium.

**Files:**
- Create: `apps/web/src/panels/inspector/ProductFields.tsx`
- Create: `apps/web/src/store/actions/products.ts`; Test: `apps/web/src/store/actions/products.test.ts`
- Modify: `apps/web/src/panels/inspector/ItemInspector.tsx:144-145` (render `ProductFields` between the item section and `ArrangeSection` for a frame with `productRef`)
- E2E: `apps/web/e2e/real-frames.spec.ts` (new tests)

**Interfaces:**
- Consumes: `useCatalog` (Task 3); `entriesOfSize`, `sizeKey`, `formatPrice`, `FINISH_FAMILY_NAMES`, `finishFamily` (Task 1); `productLink`, `productRefOf` (Task 2).
- Produces:
```ts
export function swapProduct(store: DocStore, id: ItemId, entry: CatalogEntry): boolean; // false (no commit) unless the item is a frame and sizeKey(entry.item.rect) === sizeKey(item.rect); keeps rect, rotation, label, locked, owned; takes frameWidth, frameColor, mat (turned to the item's orientation) and productRef from the entry; one commit `Swap ${itemName} for ${entry.row.product}`
```

UI (plan's call): a "Product" section: product name, `retailer · finish`, `sold as ${sizeLabel}`, price (`formatPrice` or "No price"), a link "View at {retailer}" (`href={productLink(ref)}`, new tab). Below, a disclosure "Other frames this size" listing `entriesOfSize(catalog.entries, sizeKey(...))` ordered same family first, then price ascending (unpriced last), then id; each a button `${retailer} · ${product} · ${finish} · ${price}`, the current one `aria-current="true"` and disabled. When `catalog.byId` lacks `ref.id`: the note "This product is no longer in the frame list." The snapshot fields still show.

- [ ] **Step 1: Write the failing tests** (`products.test.ts`):
```ts
// 'swaps a product frame for another of the same outer size, in one undo step'
expect(swapProduct(store, f.id, otherBlack9x11)).toBe(true);
expect(item()).toMatchObject({ rect: f.rect, label: f.label, productRef: { id: otherBlack9x11.id }, frameColor: otherBlack9x11.item.frameColor });
store.getState().undo(); expect(item().productRef?.id).toBe(abel8x10.id);
// 'refuses a product of another size'
expect(swapProduct(store, f.id, abel11x14)).toBe(false); expect(store.getState().undoStack.length).toBe(1);
// 'keeps owned and locked'
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/store/actions/products.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `swapProduct` and `ProductFields`.
- [ ] **Step 4: Run to pass**, then add and run e2e: `'a product frame shows its product and a link; Other frames this size swaps it'` (add Abel 8x10, inspector shows "Abel Black Picture Frame" and a link whose `href` starts `https://www.cb2.com/`; open the disclosure, choose another, the name changes, Ctrl+Z restores it) and `'a product no longer in the list shows its saved details'` (import a v4 JSON with `productRef.id: 'gone|gone|gone|8x10'`; the note and the saved name show). `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e real-frames.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/panels/inspector apps/web/src/store/actions/products.ts apps/web/src/store/actions/products.test.ts apps/web/e2e/real-frames.spec.ts
git commit -m "Show a frame's product in the inspector, with its link, and swap it for another of the same size"
```

---

### Task 5: Onboarding offers real frames

**When:** can run now (after Task 3). **Model:** sonnet / high.

**Files:**
- Modify: `apps/web/src/doc/framePicker.ts:60-70` (state), `:127-133` (`pickerTotal`), `:148-166` (`PickedEntry`, `pickedEntries`), `:176-199` (`createPickedItems`)
- Modify: `apps/web/src/store/actions/onboarding.ts:73-85` (load the catalogue when the picker holds products)
- Modify: `apps/web/src/wallEdit/FramePicker.tsx` (tabs "Real frames" / "Any size" in the frames section; a "Chosen frames" list of product rows with the existing `Stepper` and `Turn`)
- Tests: `apps/web/src/doc/framePicker.test.ts`, `apps/web/src/store/actions/onboarding.test.ts`; E2E `apps/web/e2e/onboarding.spec.ts`

**Interfaces:**
- Consumes: `ProductBrowser`, `ChipProps` (Task 3); `Catalog`, `loadCatalog`, `CatalogEntry` (Task 1); `productFrameItem` (Task 2).
- Produces:
```ts
// PickerState gains: readonly products: Readonly<Record<string, number>>; // catalogue id → quantity, insertion order kept
export function productQuantityOf(picker: PickerState, id: string): number;
export function setProductQuantity(picker: PickerState, id: string, quantity: number): PickerState; // clampQuantity; 0 deletes
// a product row's orientation is stored in `orientations` under `product:${id}`
export type PickedEntry = /* existing two kinds */ | { readonly kind: 'product'; readonly entry: CatalogEntry; readonly orientation: Orientation; readonly quantity: number };
export function pickedEntries(picker: PickerState, catalog?: Catalog | null): PickedEntry[]; // product rows right after the generic frame sizes; ids the catalogue lacks are skipped
export function createPickedItems(doc: WallDoc, picker: PickerState, catalog?: Catalog | null): GalleryItem[];
```
- In onboarding, a chip click adds one to that product's quantity (`chipProps = (entry) => ({ onClick: () => setPicker(setProductQuantity(picker, entry.id, productQuantityOf(picker, entry.id) + 1)) })`). `pickerTotal` and `PICKER_MAX_PIECES` count product rows.

- [ ] **Step 1: Write the failing tests.**
```ts
// framePicker.test.ts
let p = setProductQuantity(EMPTY_PICKER, abel8x10.id, 2); p = setQuantity(p, 'frame:8x10', 1);
expect(pickerTotal(p)).toBe(3);
expect(pickedEntries(p, catalog).map((e) => e.kind)).toEqual(['library', 'product']);
const items = createPickedItems(doc, setOrientation(p, `product:${abel8x10.id}`, 'landscape'), catalog);
expect(items.filter((i) => i.type === 'frame' && i.productRef?.id === abel8x10.id).map((i) => [i.rect.w, i.rect.h])).toEqual([[176, 144], [176, 144]]);
expect(setProductQuantity(p, abel8x10.id, 0).products).toEqual({});
// onboarding.test.ts 'Add to wall with real frames: one undo step, the products remembered'
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc/framePicker.test.ts apps/web/src/store/actions/onboarding.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the state, entries and items; `addPickedPieces` awaits `loadCatalog()` only when `Object.keys(picker.products).length > 0`.
- [ ] **Step 4: Run to pass**, then add and run e2e `'Choose your frames: two real frames and two generic sizes are added and arranged in one go'` (4 pieces; selecting one product frame shows "Abel Black Picture Frame"; one undo removes all four). `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e onboarding.spec.ts a11y.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/doc/framePicker.ts apps/web/src/doc/framePicker.test.ts apps/web/src/store/actions/onboarding.ts apps/web/src/store/actions/onboarding.test.ts apps/web/src/wallEdit/FramePicker.tsx apps/web/e2e/onboarding.spec.ts
git commit -m "Let onboarding's frame picker choose real frames beside the generic sizes"
```

---

### Task 6: The shopping list lists products, prices, links and a total

**When:** can run now (after Task 2). **Model:** sonnet / high.

**Files:**
- Modify: `apps/web/src/doc/shopping.ts:11-14` (header comment), `:25-50` (types), `:82-94` (`frameIdentity`), `:182-228` (`shoppingList`), `:241-278` (text and CSV)
- Modify: `apps/web/src/app/ShoppingListDialog.tsx:157-241` (price column, link, totals)
- Tests: `apps/web/src/doc/shopping.test.ts`; E2E `apps/web/e2e/shopping.spec.ts` (`:337` CSV test, new product test)

**Interfaces:**
- Consumes: `ProductRef`, `productLink` (Task 2); `formatPrice` (Task 1).
- Produces:
```ts
export interface ShoppingProduct { readonly retailer: string; readonly product: string; readonly finish: string; readonly sizeLabel: string; readonly unitPriceCents: number | null; readonly url: string /* productLink(ref) */ }
// ShoppingLine gains: readonly product: ShoppingProduct | null; readonly lineTotalCents: number | null;
// ShoppingList gains: readonly totalCents: number /* priced lines only */; readonly unpricedLines: number /* every line without a price, generic ones included */;
export function shoppingPriceTotal(list: ShoppingList): string | null; // 'Total $812 · 3 lines without a price'; 'Total $812'; null when no line is priced
export const SHOPPING_CSV_COLUMNS = ['Quantity', 'Type', 'Size', 'Details', 'Retailer', 'Product', 'Finish', 'Size label', 'Unit price', 'Line total', 'Link', 'Pieces'] as const;
```
- A product frame's identity facts are `['product', ref.id]` (identical products merge; a generic frame of the same size stays a separate line). Its `details` are `${finish}, sold as ${sizeLabel}`; `description` `Frame, ${size}, ${retailer} ${product}, ${details}`. Prices in the CSV are `63.00` (blank when none); generic lines leave the product columns blank.
- `shoppingLineText` for a priced product line ends `, $63 each, $126`. `shoppingListText` puts `shoppingPriceTotal` (when not null) before the totals line.
- Dialog: a "Price" column (`$63 × 2 = $126`, or "No price"); a "View" link per product line (`aria-label` `View ${product} at ${retailer}`); the description reads `${shoppingTotals(list)}` then, on its own line, `shoppingPriceTotal(list)`.

- [ ] **Step 1: Write the failing tests.**
```ts
// two Abel 8x10 product frames, one generic 9"×11" frame, one Abel 5x7 with priceCents null
const list = shoppingList(doc);
const abel = list.lines.find((l) => l.product?.sizeLabel === '8x10')!;
expect([abel.quantity, abel.product!.unitPriceCents, abel.lineTotalCents]).toEqual([2, 6300, 12600]);
expect(list.lines.filter((l) => l.size === '9" × 11"').length).toBe(2);
expect([list.totalCents, list.unpricedLines]).toEqual([12600, 2]);
expect(shoppingPriceTotal(list)).toBe('Total $126 · 2 lines without a price');
expect(parseCsv(shoppingListCsv(list))[0]).toEqual([...SHOPPING_CSV_COLUMNS]);
expect(parseCsv(shoppingListCsv(list))[1]).toEqual(['2', 'Frame', '9" × 11"', 'Black, sold as 8x10', 'CB2', 'Abel Black Picture Frame', 'Black', '8x10', '63.00', '126.00', 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702', 'Frame 1, Frame 2']);
// 'a product whose row has left the inventory lists from its snapshot' (ref.id not in the catalogue): same line fields
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc/shopping.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the types, identity, totals, text, CSV and dialog; replace the anticipating comment at `shopping.ts:11-14` with one describing what is built.
- [ ] **Step 4: Run to pass**, then update the CSV header expectation in `shopping.spec.ts:337` and add `'product frames list with price, link and a total, and merge when identical'`. `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e shopping.spec.ts`. Expected: PASS, including `:532` (axe, fits 1280 × 720).
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/doc/shopping.ts apps/web/src/doc/shopping.test.ts apps/web/src/app/ShoppingListDialog.tsx apps/web/e2e/shopping.spec.ts
git commit -m "List products on the shopping list with prices, links and a total, in the dialog, the text and the CSV"
```

---

### Task 7: Fill engine interface, request checks, validity and scoring

**When:** after arrangement-quality. **Model:** opus / high.

**Files:**
- Create: `packages/layout/src/fill/types.ts`, `request.ts`, `validate.ts`, `score.ts`, `tuning.ts`, `index.ts`
- Modify: `packages/layout/src/index.ts` (add `export * from './fill';`)
- Test: `packages/layout/test/fill.request.test.ts`, `fill.validate.test.ts`, `fill.score.test.ts`, `packages/layout/test/fill.helpers.ts`

**Interfaces:**
- Consumes: `validatePlacements`, `Violation`, `Obstacle`, `Placement`, `LayoutItem` (`src/validate.ts`, `src/types.ts`); `roomOf`, `holds`, `keepOuts` (`areas/room.ts`); `separation`, `type Box` (`salon/box.ts`); `lines(frames, gap, q)` (`salon/shape.ts`, arrangement-quality Task 6).
- Produces (`types.ts`, all exported from the package):
```ts
export type FillStyle = 'mosaic' | 'salon';
export type SizePreference = 'smaller' | 'medium' | 'larger';
export interface MenuSize { readonly id: string; readonly w: Sx; readonly h: Sx; readonly offers: number; readonly priceCents: number | null; readonly turnable: boolean } // w <= h; id `${w}x${h}`
export interface FillSpace { readonly id: string; readonly rect: Rect }
export interface FillFrame { readonly id: string; readonly w: Sx; readonly h: Sx; readonly home: Rect } // must-use; keeps its orientation
export interface FillOptions { readonly style: FillStyle; readonly sizePreference: SizePreference; readonly gap: Sx; readonly anchorY: Sx; readonly seed: number; readonly budgetCents: number | null; readonly maxAdditions: number; readonly quantum?: Sx /* default 2 */ }
export interface FillRequest { readonly spaces: readonly FillSpace[]; readonly obstacles: readonly Obstacle[]; readonly mustUse: readonly FillFrame[]; readonly menu: readonly MenuSize[]; readonly options: FillOptions }
export interface FillAddition { readonly id: string; readonly sizeId: string; readonly w: Sx; readonly h: Sx /* as hung */; readonly x: Sx; readonly y: Sx; readonly spaceId: string } // id `add-${spaceId}-${k}`, k in reading order (top row first, left to right)
export interface FillSpaceSummary { readonly id: string; readonly variants: { readonly index: number; readonly count: number }; readonly coverage: number; readonly mustUse: readonly string[] }
export interface FillSuccess { readonly ok: true; readonly placements: Placement[] /* one per must-use frame */; readonly additions: FillAddition[]; readonly costCents: number; readonly unpriced: number; readonly variants: { readonly index: number; readonly count: number }; readonly spaces: readonly FillSpaceSummary[]; readonly limitedBy: readonly ('items' | 'budget')[] }
export type FillFailureReason = 'no-space' | 'no-menu' | 'nothing-fits' | 'no-room-for-frame' | 'over-budget' | 'no-items-left';
export interface FillFailure { readonly ok: false; readonly reason: FillFailureReason; readonly spaceId?: string; readonly frameId?: string; readonly largestClear?: { readonly w: Sx; readonly h: Sx }; readonly smallestSize?: { readonly w: Sx; readonly h: Sx }; readonly cheapestCents?: number }
export type FillResult = FillSuccess | FillFailure;
```
- Produces (functions):
```ts
// request.ts
export function checkFillRequest(req: FillRequest): FillFailure | null; // order: no spaces → 'no-space'; empty menu → 'no-menu'; maxAdditions <= 0 → 'no-items-left'; budget set and cheapest menu price > budget → 'over-budget' + cheapestCents. Throws (caller bug) on: w > h, a non-positive size, duplicate menu or space ids, a null price while a budget is set.
export function assignSpaces(req: FillRequest): { readonly bySpace: Readonly<Record<string, readonly FillFrame[]>> } | FillFailure; // a frame goes to the space holding its home centre if that space's room holds it, else the nearest space (centre-to-rect distance, ties by space order) whose room holds it; none → 'no-room-for-frame' + frameId
// validate.ts
export type FillViolation = Violation | { readonly kind: 'not-on-menu'; readonly id: string } | { readonly kind: 'over-budget'; readonly costCents: number } | { readonly kind: 'too-many'; readonly count: number } | { readonly kind: 'off-grid'; readonly id: string };
export function fillItems(req: FillRequest, result: FillSuccess): LayoutItem[]; // must-use frames then additions
export function validateFill(req: FillRequest, result: FillSuccess): FillViolation[]; // per space validatePlacements(items in it, placements, obstacles, space.rect, gap); across spaces separation >= gap; every addition a menu size (turned only if turnable); cost <= budget; additions <= maxAdditions; positions multiples of quantum
// score.ts
export interface FillBox extends Box { readonly added: boolean; readonly sizeId: string | null; readonly stretch: number /* extra gap, sixteenths, above and to the right */ }
export interface FillContext { readonly space: Rect; readonly capacity: number; readonly anchorY: number; readonly gap: number; readonly quantum: number; readonly style: FillStyle; readonly preference: SizePreference; readonly budgetCents: number | null; readonly costCents: number; readonly menu: ReadonlyMap<string, MenuSize> }
export interface FillTerms { readonly coverage: number; readonly gapEven: number; readonly composition: number; readonly lines: number; readonly preference: number; readonly cost: number; readonly offers: number } // each 0..1
export function measureFill(frames: readonly FillBox[], ctx: FillContext): FillTerms;
export function compositionParts(frames: readonly FillBox[], ctx: FillContext): { readonly centre: number; readonly graded: number; readonly low: number; readonly ceiling: number }; // composition is their mean
export function fillScore(terms: FillTerms, style: FillStyle): number; // Σ FILL_WEIGHTS[style][k] × terms[k]
```
- Term formulae (plan's call):
  - `coverage = min(1, Σ area / (TARGET_COVERAGE[style] × capacity))`, capacity being `roomOf(space, keepOuts(obstacles)).capacity`.
  - `gapEven`: mosaic `1 − mean(stretch) / STRETCH_MAX` over added frames; salon, the share of facing pairs (within 3 gaps) whose separation is in `[gap, gap + quantum]`.
  - `composition`: the mean of the four `compositionParts`: `centre = max(0, 1 − |cy(largest) − anchorY| / CENTRE_REACH)`; `graded` = the share of frames f for which every frame larger than f has its centre no further from the largest frame's centre than f's; `low = 1 − (area of frames with long side ≥ LOW_LARGE_SIDE centred below anchorY − LOW_REACH) / Σ area`; `ceiling` (salon only, 1 for mosaic) = 1 − the share of frames whose top is within one gap of the space top, counted only when the frames' bounds are under `CEILING_SPAN` of the space height.
  - `lines = lines(frames, gap, quantum)` (Salon's measure, both styles).
  - `preference = Σ(added area × PREFERENCE_WEIGHTS[pref][band]) / Σ added area` (1 with nothing added), band by `SIZE_BAND_SMALL_BELOW` / `SIZE_BAND_LARGE_ABOVE` on the long side.
  - `cost = budget null ? 1 : 1 − costCents / budgetCents`; `offers = mean(min(1, offers / OFFERS_PLENTY))` over additions (1 with none).
- `fill/tuning.ts` starting values, each with a one-line comment on what it trades off:
```ts
export const TARGET_COVERAGE = { mosaic: 0.8, salon: 0.55 } as const;
export const STRETCH_MAX = 6;                 // 3/8" extra per gap
export const SIZE_BAND_SMALL_BELOW = 224;     // must equal the app's catalogue (checked in Task 12)
export const SIZE_BAND_LARGE_ABOVE = 384;
export const PREFERENCE_WEIGHTS = { smaller: { small: 1, medium: 0.35, large: 0.1 }, medium: { small: 0.35, medium: 1, large: 0.35 }, larger: { small: 0.1, medium: 0.45, large: 1 } } as const;
export const CENTRE_REACH = 192; export const LOW_REACH = 288; export const LOW_LARGE_SIDE = 256; export const CEILING_SPAN = 0.8; export const OFFERS_PLENTY = 4;
export const FILL_WEIGHTS = { mosaic: { coverage: 10, gapEven: 3, composition: 4, lines: 2, preference: 3, cost: 1, offers: 1 }, salon: { coverage: 10, gapEven: 2, composition: 5, lines: 3, preference: 3, cost: 1, offers: 1 } } as const;
export const FILL_POOL_SIZE = 16; export const FILL_GENERATOR_SEED = 0xf111; export const SAME_FILL_TOLERANCE = 16;
export const MOSAIC_CANDIDATES = 96; export const MOSAIC_MAX_PANELS = 6; export const MOSAIC_SPAN_EVERY = 3;
export const SALON_ANCHORS = { smaller: 1, medium: 1, larger: 2 } as const; export const SALON_ANCHOR_SHARE = 0.45; export const SALON_MAX_FRAMES = 48; export const SALON_ROUNDS = 4; export const SALON_CLOSE_ROUNDS = 2;
```
- `low` is the plan's reading of "no frame centred at knee height" (Questions 2): only large frames count.

- [ ] **Step 1: Write the failing tests** (spaces in sixteenths; `fill.helpers.ts` builds requests):
```ts
// fill.request.test.ts
expect(checkFillRequest(req({ spaces: [] }))).toEqual({ ok: false, reason: 'no-space' });
expect(checkFillRequest(req({ menu: [] }))).toEqual({ ok: false, reason: 'no-menu' });
expect(checkFillRequest(req({ maxAdditions: 0 }))).toEqual({ ok: false, reason: 'no-items-left' });
expect(checkFillRequest(req({ budgetCents: 1000, menu: [m(144, 176, 1500)] }))).toEqual({ ok: false, reason: 'over-budget', cheapestCents: 1500 });
expect(() => checkFillRequest(req({ menu: [m(200, 100, 100)] }))).toThrow(/w must not exceed h/);
expect(() => checkFillRequest(req({ budgetCents: 1000, menu: [m(144, 176, null)] }))).toThrow(/no price/);
// assignSpaces: A rect(0,0,800,800), B rect(1600,0,800,800)
expect(assignSpaces(req({ mustUse: [frame('f1', 160, 200, at(300, 300)), frame('f2', 160, 200, at(1000, 300))] }))).toEqual({ bySpace: { A: [f1, f2], B: [] } });
expect(assignSpaces(req({ mustUse: [frame('f3', 900, 900, at(300, 300))] }))).toEqual({ ok: false, reason: 'no-room-for-frame', frameId: 'f3' });
// A full of an obstacle: f2 goes to B
// fill.validate.test.ts
expect(validateFill(r, ok([add('a', 100, 120)]))).toContainEqual({ kind: 'not-on-menu', id: 'add-A-0' });
expect(validateFill(r, ok([], { costCents: 2001 }))).toContainEqual({ kind: 'over-budget', costCents: 2001 }); // budget 2000
expect(validateFill(r, ok([add('a', 144, 176, 1, 1)]))).toContainEqual({ kind: 'off-grid', id: 'add-A-0' });
expect(validateFill(r, okValid)).toEqual([]);
// fill.score.test.ts (space rect(0,0,1000,1000), no obstacles, anchorY 928)
expect(measureFill([fb(0, 0, 400, 400)], ctx({ style: 'mosaic' })).coverage).toBeCloseTo(160000 / 800000, 12);
expect(measureFill([fb(0, 0, 160, 200, { added: true })], ctx({ preference: 'larger' })).preference).toBe(0.1);
expect(measureFill([], ctx({ budgetCents: 10000, costCents: 2500 })).cost).toBe(0.75);
expect(measureFill([fb(0, 0, 144, 176, { added: true, sizeId: '144x176' })], ctx({ menu: menuWith('144x176', { offers: 2 }) })).offers).toBe(0.5);
// 'a large frame centred under the low line (640) costs `low`; a small one does not'
expect(compositionParts([fb(0, 100, 400, 400)], ctx({})).low).toBe(0); expect(compositionParts([fb(0, 100, 160, 200)], ctx({})).low).toBe(1);
expect(fillScore({ coverage: 1, gapEven: 1, composition: 1, lines: 1, preference: 1, cost: 1, offers: 1 }, 'mosaic')).toBe(24);
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project layout packages/layout/test/fill.request.test.ts packages/layout/test/fill.validate.test.ts packages/layout/test/fill.score.test.ts`. Expected: FAIL, missing modules.
- [ ] **Step 3: Implement** the types, functions and tuning file by the signatures above; `fill/index.ts` re-exports `types`, `request`, `validate`, `score` and the tuning constants `SIZE_BAND_SMALL_BELOW`, `SIZE_BAND_LARGE_ABOVE`, `FILL_POOL_SIZE`.
- [ ] **Step 4: Run to pass.** Same command, then `pnpm vitest run --project layout`. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add packages/layout/src/fill packages/layout/src/index.ts packages/layout/test/fill.*.ts
git commit -m "Add the fill engine's interface: request checks, owned frames to spaces, validity and the score"
```

---

### Task 8: Mosaic, part 1: panels and bands

**When:** after arrangement-quality (after Task 7). **Model:** opus / high.

**Files:**
- Create: `packages/layout/src/fill/panels.ts`, `packages/layout/src/fill/bands.ts`
- Test: `packages/layout/test/fill.panels.test.ts`, `packages/layout/test/fill.bands.test.ts`

**Interfaces:**
- Consumes: `clearRegions` (`src/regions.ts`); `MenuSize`, `MOSAIC_MAX_PANELS`, `STRETCH_MAX` (Task 7).
- Produces:
```ts
// panels.ts
export function choosePanels(space: Rect, obstacles: readonly Obstacle[], minSide: number, gap: number): Rect[]; // largest clear region first; then clearRegions again with each chosen panel as an obstacle at clearance `gap`; stop when the next region's shorter side < minSide or MOSAIC_MAX_PANELS are chosen
// bands.ts
export function sideOptions(menu: readonly MenuSize[], side: number): number[]; // the other side of every menu size with a side exactly `side` (turned only if turnable), ascending, unique
export function reachable(lengths: readonly number[], gap: number, limit: number): Uint8Array; // r[L] = 1 when some stack of ≥1 cells from `lengths` measures exactly L (cells + gaps between), 0 <= L <= limit
export interface Stack { readonly cells: readonly number[]; readonly length: number } // length = Σ cells + gap × (cells − 1)
export function closeStack(lengths: readonly number[], gap: number, target: number, stretchMax: number, pick: (options: readonly number[]) => number): Stack | null; // a stack with length <= target and target − length <= stretchMax × (cells − 1); a single cell only when length === target. Backtracks through `reachable`; `pick` chooses among the feasible next cells.
export function commonLength(columns: readonly (readonly number[])[], gap: number, max: number, stretchMax: number): number | null; // the largest L <= max that every column can close (as closeStack would)
export function layoutStack(cells: readonly number[], start: number, target: number, gap: number, quantum: number): number[]; // start positions; the extra (target − Σcells − gap×(n−1)) spread evenly over the gaps, each start rounded up to the quantum grid; the last cell ends at or before start + target
```

- [ ] **Step 1: Write the failing tests.**
```ts
// fill.panels.test.ts: space rect(0,0,1600,800); door rect(400,0,300,600) clearance 32
expect(choosePanels(rect(0, 0, 1600, 800), [door], 160, 32)).toEqual([rect(732, 0, 868, 800), rect(0, 0, 368, 800), rect(400, 632, 300, 168)]);
expect(choosePanels(rect(0, 0, 1600, 800), [door], 200, 32)).toHaveLength(2);
// fill.bands.test.ts
const menu = [m(144, 176, true), m(176, 224, true), m(144, 144, false)];
expect(sideOptions(menu, 176)).toEqual([144, 224]); expect(sideOptions(menu, 144)).toEqual([144, 176]);
const r = reachable([160, 200], 32, 1000);
expect([160, 200, 352, 392, 432].every((L) => r[L] === 1)).toBe(true); expect(r[300]).toBe(0);
expect(closeStack([160, 200], 32, 400, 6, (o) => o[0]!)).toBeNull();
expect(closeStack([160, 200], 32, 394, 6, (o) => o[0]!)).toMatchObject({ length: 392 });
expect([...closeStack([160, 200], 32, 394, 6, (o) => o[0]!)!.cells].sort((a, b) => a - b)).toEqual([160, 200]);
expect(commonLength([[160, 200], [160]], 32, 400, 6)).toBe(358);
expect(layoutStack([160, 200], 0, 394, 32, 2)).toEqual([0, 194]);
expect(layoutStack([161, 200], 0, 396, 32, 2)).toEqual([0, 196]);
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project layout packages/layout/test/fill.panels.test.ts packages/layout/test/fill.bands.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by the signatures. `reachable` is a 1D dynamic programme over lengths (a cell, or a reachable length plus gap plus a cell); `closeStack` walks it back from the best target length. No allocation per call beyond one table per (lengths, gap, limit).
- [ ] **Step 4: Run to pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add packages/layout/src/fill/panels.ts packages/layout/src/fill/bands.ts packages/layout/test/fill.panels.test.ts packages/layout/test/fill.bands.test.ts
git commit -m "Mosaic groundwork: cut the space into panels, and close stacks of menu sizes to a length by dynamic programming"
```

---

### Task 9: Mosaic, part 2: candidates, pool and `fill()`

**When:** after arrangement-quality (after Task 8). **Model:** opus / high.

**Files:**
- Create: `packages/layout/src/fill/mosaic.ts`, `packages/layout/src/fill/pool.ts`, `packages/layout/src/fill/fill.ts`
- Modify: `packages/layout/src/fill/index.ts` (export `fill`, `sameFill`)
- Test: `packages/layout/test/fill.mosaic.test.ts`, `packages/layout/test/fill.property.test.ts`

**Interfaces:**
- Consumes: Task 7 (`checkFillRequest`, `assignSpaces`, `measureFill`, `fillScore`, `FillBox`, tuning); Task 8 (`choosePanels`, `sideOptions`, `closeStack`, `commonLength`, `layoutStack`); `createRng` (`src/rng.ts`); `roomOf`, `keepOuts`, `holds` (`areas/room.ts`); `variantIndex` (`salon/layout.ts`).
- Produces:
```ts
// pool.ts
export interface FillCandidate { readonly frames: readonly FillBox[]; readonly placements: readonly Placement[]; readonly additions: readonly Omit<FillAddition, 'id' | 'spaceId'>[]; readonly costCents: number; readonly unpriced: number; readonly terms: FillTerms; readonly score: number }
export function sameFill(a: readonly FillBox[], b: readonly FillBox[], tol?: number /* SAME_FILL_TOLERANCE */): boolean; // every box within tol of a distinct box of the same size
export function rankPool(candidates: readonly FillCandidate[]): FillCandidate[]; // score desc, ties by a canonical key (sorted boxes as text); look-alikes dropped; at most FILL_POOL_SIZE
// mosaic.ts
export interface Caps { readonly budgetLeft: number | null; readonly itemsLeft: number }
export function mosaicCandidates(space: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[], caps: Caps): { readonly candidates: FillCandidate[]; readonly limitedBy: readonly ('items' | 'budget')[] };
// fill.ts
export function fill(req: FillRequest): FillResult;
```

Candidate `i` of `MOSAIC_CANDIDATES` (an algorithm the signatures leave open; plan's call):
1. `rng = createRng(FILL_GENERATOR_SEED + i)`. Panels: `choosePanels(space.rect, obstacles, minSide, gap)`, minSide = the smallest menu side. Kept frames (obstacles with role `'piece'`) are obstacles like any other, so panels meet the kept group's outer edges.
2. Each must-use frame goes to the largest panel that holds it (ties by panel order). In a panel, must-use frames of equal width share a fixed column; each fixed column is a forced cell in its stack.
3. Columns across a panel: fixed columns placed nearest the panel's centre (largest frame nearest), then the remaining widths closed with `closeStack` over all menu sides (gap stretch allowed), `pick` weighting each option by `PREFERENCE_WEIGHTS[pref][band] × (0.5 + rng.next())`.
4. When `i % MOSAIC_SPAN_EVERY === MOSAIC_SPAN_EVERY − 1`: for each adjacent column pair whose `w1 + gap + w2` is a menu side, one spanning cell of that width (a paired height chosen by `pick`) at the pair's top or bottom (`rng`), and the two sub-columns close the rest of the pair's height.
5. Outline height `H = commonLength(column options with forced cells, gap, panel.h, STRETCH_MAX)`; null → drop the column with the fewest options and try once more, else discard the candidate.
6. In each column, the largest cell goes where its centre is nearest `anchorY`, the others alternate above and below by size; positions from `layoutStack`. A shorter outline slides vertically to put its centre nearest `anchorY` inside the panel; a narrower one is centred across the panel; both on the quantum grid.
7. Discard a candidate that leaves out a must-use frame, costs more than `budgetLeft` (note `'budget'`) or adds more than `itemsLeft` (note `'items'`). If every candidate of the full panel set is discarded for a cap, retry with the smallest panel dropped, down to one panel.
8. Score with `measureFill` and `fillScore`.

`fill(req)` (plan's call):
1. `checkFillRequest`, then `assignSpaces`; return their failures.
2. Spaces in order. A space whose clear rectangles take no menu size either way and that has no must-use frame contributes nothing. Every space contributing nothing → `'nothing-fits'` with `largestClear` (over all spaces) and `smallestSize` (smallest menu area).
3. Per space: candidates by style (`'salon'` throws `Error('Dense salon is not built yet')` until Task 11), `rankPool`, `count_i`. Overall `count = max(count_i)`, `index = variantIndex(seed, count)`, space i uses `index mod count_i`. Frames placed in earlier spaces are obstacles (role `'void'`, clearance gap) for later ones; `budgetLeft` and `itemsLeft` carry over.
4. Additions numbered in reading order per space; `limitedBy` is the union of the spaces' notes.

- [ ] **Step 1: Write the failing tests** (`fill.mosaic.test.ts`; menus from `fill.helpers.ts`, e.g. the 8x10/11x14/16x20/18x24 outer sizes `144x176`, `176x224`, `256x320`, `304x400`):
  - `'tiles a clear 60" × 40" space with menu sizes, evenly spaced'`: `validateFill(req, r)` → `[]`; every addition's `sizeId` in the menu; `r.spaces[0].coverage >= 0.7`; every vertical gap between cells of one column in `[32, 32 + STRETCH_MAX + 2]`.
  - `'uses every must-use frame at its size and orientation'`: placements cover both ids; sizes unchanged.
  - `'keeps a fill under the budget, and says the budget limited it'`: `r.costCents <= 20000`; `r.limitedBy` contains `'budget'`.
  - `'adds at most maxAdditions'`: `r.additions.length <= 5`; `'items'` in `limitedBy`.
  - `'is deterministic and the seed picks seed mod count'`: two calls deep-equal; seed `count + 1` equals seed 1.
  - `'Shuffle: seeds 0..count-1 are pairwise different fills'`: `sameFill` false for every pair; `count >= 2`.
  - `'says nothing fits, and why'`: space `rect(0,0,160,160)`, menu `[m(144,176)]` → `{ ok: false, reason: 'nothing-fits', largestClear: { w: 160, h: 160 }, smallestSize: { w: 144, h: 176 } }`.
  - `'an owned frame outside every area goes to the nearest area with room'`.
  - `'kept frames are never moved, and the mosaic meets the kept group's edges'`: no placement for kept ids; some addition's left or right edge is the kept group's bounds edge ± gap.
  - `'every position is on the 1/8" grid'`.
  - `fill.property.test.ts`: `'every mosaic fill of a random space, obstacles and menu validates'` (fast-check, 50 runs): ok results give `validateFill(...) = []`.
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project layout packages/layout/test/fill.mosaic.test.ts packages/layout/test/fill.property.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `pool.ts`, `mosaic.ts` and `fill.ts` as described.
- [ ] **Step 4: Run to pass.** Same command, then `pnpm vitest run --project layout`. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add packages/layout/src/fill packages/layout/test/fill.mosaic.test.ts packages/layout/test/fill.property.test.ts
git commit -m "Fill a wall as a mosaic: panels tiled in bands of real sizes, owned frames as fixed cells, a pool Shuffle can walk"
```

---

### Task 10: The fill harness: fixture walls, metrics, renders, timing

**When:** after arrangement-quality (after Task 9). **Model:** sonnet / high.

**Files:**
- Create: `packages/layout/test/fillHarness.ts` (walls, menus, runs), `packages/layout/test/fillMetrics.ts`, `packages/layout/test/fillRender.ts` (SVG text, pure), `packages/layout/test/fillMenu.ts` (menus as data), `packages/layout/test/fill.harness.test.ts`, `packages/layout/test/fill.timing.test.ts`
- Create: `apps/web/src/doc/fillMenuFixture.test.ts` (pins `fillMenu.ts` to the inventory), `apps/web/src/debug/fillRenders.test.ts` (writes SVGs only when `FILL_RENDERS=1`; the layout package has no Node types)

**Interfaces:**
- Consumes: `fill`, `validateFill`, the types (Tasks 7, 9); `defaultRoomAreas` (`src/fixtures.ts`); Task 1 catalogue (web tests only).
- Produces:
```ts
// fillMenu.ts
export const FILL_MENU_BLACK: readonly MenuSize[]; // black family of today's inventory, priced sizes; cheapest price per size
export const FILL_MENU_ALL: readonly MenuSize[];   // every family
// fillHarness.ts
export interface FillWall { readonly name: string; readonly spaces: readonly FillSpace[]; readonly obstacles: readonly Obstacle[]; readonly mustUse: readonly FillFrame[] }
export const FILL_WALLS: readonly FillWall[];
export function fillRequestFor(wall: FillWall, style: FillStyle, pref: SizePreference, menu: readonly MenuSize[], seed?: number): FillRequest; // gap 32, anchorY 928, budget null, maxAdditions 500
// fillMetrics.ts
export interface FillMetrics { readonly coverage: number; readonly gapSpread: number /* max − min facing separation, sixteenths */; readonly lowFrames: number /* centred below anchorY − 288 */; readonly costCents: number; readonly additions: number; readonly unpriced: number }
export function measureFillResult(req: FillRequest, result: FillSuccess): FillMetrics;
export function formatFillTable(rows: readonly { readonly label: string; readonly m: FillMetrics }[]): string;
// fillRender.ts
export function renderFillSvg(req: FillRequest, result: FillResult, title: string): string; // spaces outlined, obstacles grey, keep-clear hatched, kept pieces dark, must-use frames ink, additions tinted by size band, the centerline dashed
```
- `FILL_WALLS` (plan's call; sixteenths, gap 32, anchor 928):
  - `example-room`: `defaultRoomAreas`' two areas as spaces, its obstacles.
  - `blank`: space `rect(48, 80, 2208, 1280)` (138" × 80").
  - `sofa`: `blank` + `{ id: 'sofa', rect: rect(480, 80, 1344, 544), clearance: 0, role: 'void' }`.
  - `window`: `blank` + `{ id: 'window', rect: rect(816, 480, 576, 768), clearance: 32 }`.
  - `narrow`: space `rect(48, 80, 768, 1280)`.
  - `owned`: `blank` + must-use `o1` 256×320 home centred, `o2` 176×224 home at the left.
  - `kept`: `blank` + three role-`'piece'` obstacles (clearance 32) clustered on the centre: 384×480 at (960, 640), 256×320 at (720, 800), 256×320 at (1376, 800).

- [ ] **Step 1: Write the failing tests.**
  - `fillMenuFixture.test.ts` `'the harness menus are today's inventory'`: from `CATALOG`, distinct `sizeKey`s with cheapest priced price, black family and all families (priced only) equal `FILL_MENU_BLACK` / `FILL_MENU_ALL`; on mismatch the failure message prints the TypeScript to paste.
  - `fill.harness.test.ts`: `describe.each(FILL_WALLS)` × styles `['mosaic']` × `['smaller','medium','larger']`: every result ok and `validateFill` empty; the table printed; loose bounds `coverage >= 0.5` on `blank`, `sofa`, `window`; `lowFrames` printed only.
  - `fillRender.ts` unit test: `renderFillSvg` output starts with `<svg` and has one `<rect` per frame and obstacle plus one per space.
  - `fill.timing.test.ts` `'example room, whole wall: median under 20 s on any runner (budget 1000 ms on a developer machine)'`, mosaic, medium, 5 runs, median printed.
  - `fillRenders.test.ts` `it.skipIf(process.env.FILL_RENDERS !== '1')`: writes `docs/spikes/fill/<wall>-<style>-<pref>.svg` for every harness run (imports `../../../../packages/layout/test/fillHarness` and `fillRender`).
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project layout packages/layout/test/fill.harness.test.ts packages/layout/test/fill.timing.test.ts` and `pnpm vitest run --project web apps/web/src/doc/fillMenuFixture.test.ts`. Expected: FAIL, missing modules.
- [ ] **Step 3: Implement** the harness files; paste the menus the fixture test prints.
- [ ] **Step 4: Run to pass.** Same commands, plus `FILL_RENDERS=1 pnpm vitest run --project web apps/web/src/debug/fillRenders.test.ts` once, to see the pictures. Paste the printed baseline table into the header comment of `fill.harness.test.ts`.
- [ ] **Step 5: Commit** (renders are not committed here; Task 16 commits the chosen ones).
```bash
git add packages/layout/test/fill* apps/web/src/doc/fillMenuFixture.test.ts apps/web/src/debug/fillRenders.test.ts
git commit -m "Add the fill harness: fixture walls, real menus, coverage and gap metrics, pictures and a timing bound"
```

---

### Task 11: Dense salon

**When:** after arrangement-quality (after Task 10). **Model:** opus / high.

**Files:**
- Create: `packages/layout/src/fill/salon.ts`
- Modify: `packages/layout/src/fill/fill.ts` (the `'salon'` case)
- Modify: `packages/layout/test/fill.harness.test.ts`, `packages/layout/test/fill.timing.test.ts`, `packages/layout/test/fill.property.test.ts` (add the style)
- Test: `packages/layout/test/fill.salon.test.ts`

**Interfaces:**
- Consumes, from the arrangement-quality plan: `canonicalOrder` (`salon/layout.ts`), `makeEnv`, `choosePlan` (`salon/plan.ts`), `buildPool(env, plan, items): Pool` (`salon/pool.ts`; `Pool.layouts: Ranked[]`, at most `POOL_SIZE` 16, each valid by Salon's contract), `lines` (via `measureFill`). From this plan: Tasks 7 and 9 (`FillCandidate`, `rankPool`, `measureFill`, `fillScore`, `Caps`, tuning). Also `clearRegions`, `roomOf`, `keepOuts`.
- Produces:
```ts
export interface SetPiece { readonly size: MenuSize; readonly w: Sx; readonly h: Sx } // as hung
export function chooseSet(space: Rect, capacity: number, mustUseArea: number, menu: readonly MenuSize[], pref: SizePreference, caps: Caps): SetPiece[]; // anchors first, then the graded mix, largest first
export function salonCandidates(space: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[], caps: Caps): { readonly candidates: FillCandidate[]; readonly limitedBy: readonly ('items' | 'budget')[] } | FillFailure;
```

Algorithm (plan's call):
1. `chooseSet`: target area `TARGET_COVERAGE.salon × capacity − mustUseArea`. Anchors: `SALON_ANCHORS[pref]` copies of the largest menu size whose long side ≤ `SALON_ANCHOR_SHARE × min(space.w, space.h)`. Then the mix: band quotas = target × `PREFERENCE_WEIGHTS[pref]` normalised to sum 1; walk menu sizes largest area first, adding one of a size while its band is under quota and the set is under target; repeat the walk until nothing more is added. Within a band prefer the cheaper size when a budget is set. Stop at `SALON_MAX_FRAMES − must-use count`, `caps.itemsLeft` and `caps.budgetLeft`. Every third turnable size added hangs landscape.
2. Rounds (≤ `SALON_ROUNDS`): `items = canonicalOrder(must-use ∪ set)`; `env = makeEnv(obstacles, space.rect, { mode: 'salon', gap, anchorY, seed: 0, quantum })`; `pool = buildPool(env, choosePlan(env, items), items)`. An empty pool → drop the smallest set piece (ties: the last added) and go round again. Rounds used up with the must-use frames still unplaced → `'no-room-for-frame'` naming the first unplaced must-use frame.
3. For every pool layout, close pockets (≤ `SALON_CLOSE_ROUNDS` passes): regions = `clearRegions(space.rect, obstacles ∪ placed frames at clearance gap)`, largest first; a region qualifies when it touches at least two of {a placed frame, the space edge}, at least one being a frame, and lies inside the frames' bounds grown by the largest menu side. Put in it the largest menu size (either way, if turnable) that fits, flush against the frame side(s) so it sits exactly one gap away, while budget and items allow.
4. Each closed layout is a `FillCandidate` (must-use frames as placements, the rest as additions), scored with `measureFill` / `fillScore`; the space's pool is `rankPool` of them. The set does not depend on the seed, so Shuffle walks this pool.

- [ ] **Step 1: Write the failing tests** (`fill.salon.test.ts`):
  - `'chooses anchors sized to the space, then a mix graded to the preference'`: on `blank` with `FILL_MENU_BLACK`, pref `larger`: the first set piece has the largest long side ≤ 0.45 × 1280; large-band area ≥ half of the set area; set area within `[target − largest piece area, target + largest piece area]`.
  - `'packs to a coverage well above a normal arrange'`: `blank`, medium: `coverage >= 0.44`.
  - `'uses every must-use frame'` (`owned` wall); `'stays under the budget'`; `'never adds more than maxAdditions'`.
  - `'pocket additions sit exactly one gap from a frame'`: every pocket addition has a neighbour at separation in `[32, 34]`.
  - `'drops the smallest piece when the set does not fit, at most four times'`: on `narrow` with target forced high, result ok with fewer additions than `chooseSet` gave.
  - `'Shuffle walks the Salon pool: seeds 0..count-1 differ'`.
  - Property test (style `'salon'`, 30 runs): ok results validate.
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project layout packages/layout/test/fill.salon.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `salon.ts`; wire `'salon'` in `fill.ts`; add `'salon'` to the harness, timing and property tests.
- [ ] **Step 4: Run to pass.** `pnpm vitest run --project layout`, including `salon.timing`, `areas.timing`, `fill.timing`. Expected: PASS. Measure the example room's whole-wall dense salon on a developer machine; if over 1000 ms, lower `SALON_MAX_FRAMES` to 36 and say so in tuning.ts.
- [ ] **Step 5: Commit.**
```bash
git add packages/layout/src/fill packages/layout/test/fill*
git commit -m "Fill a wall as a dense salon: a graded set arranged by Salon's own pool, then the pockets closed with sizes that fit"
```

---

### Task 12: From sizes to products: menu, finish family, matching

**When:** after arrangement-quality (after Task 7). **Model:** opus / high.

**Files:**
- Create: `apps/web/src/doc/fillMenu.ts`, `apps/web/src/doc/fillMatch.ts`
- Test: `apps/web/src/doc/fillMenu.test.ts`, `apps/web/src/doc/fillMatch.test.ts`
- Modify: `apps/web/src/doc/fillMenuFixture.test.ts` (build the expected menus with `buildFillMenu`)

**Interfaces:**
- Consumes: `MenuSize`, `FillAddition`, `SIZE_BAND_SMALL_BELOW`, `SIZE_BAND_LARGE_ABOVE`, `createRng` (`@salon/layout`); Task 1 catalogue; `frameFamily` (Task 2).
- Produces:
```ts
// fillMenu.ts
export const FILL_FAMILY_MIN_SIZES = 6; // a family the fill may pick by itself offers at least this many sizes
export function hashString(text: string): number; // FNV-1a, 32-bit, unsigned
export function buildFillMenu(entries: readonly CatalogEntry[], family: FinishFamily | 'mixed', budgetSet: boolean): MenuSize[]; // one per sizeKey in the family (or all when 'mixed'); offers = entries of that size; priceCents = cheapest priced; a size with no priced entry has null, and is left out when budgetSet; turnable = w !== h; sorted by area then id
export function chooseFillFamily(doc: WallDoc, entries: readonly CatalogEntry[], mixed: boolean): FinishFamily | 'mixed'; // mixed → 'mixed'; else the family with most frames on the wall (frameFamily) among those `entries` offer, ties by FINISH_FAMILIES order; none → among families offering >= FILL_FAMILY_MIN_SIZES sizes, index hashString(doc.id) mod count in FINISH_FAMILIES order; none qualifies → the family with most sizes
// fillMatch.ts
export interface ProductMatch { readonly additionId: string; readonly entry: CatalogEntry }
export function matchProducts(additions: readonly FillAddition[], entries: readonly CatalogEntry[], family: FinishFamily | 'mixed', seed: number, budgetCents: number | null): ProductMatch[] | { readonly missing: string };
```
- Matching (plan's call; the app's constants block is `FILL_FAMILY_MIN_SIZES` plus the rules here, in `fillMatch.ts`'s header):
  1. Candidates per addition: entries of the family (all when mixed) with `sizeKey` equal to the addition's; priced ones only, when any is priced.
  2. Line preference: for each `lineKey`, the number of distinct needed sizes it offers; an addition's preferred candidate is from the line covering most, ties by the order of `createRng(seed)`-shuffled candidate ids.
  3. No budget: take the preferred candidate. With a budget: start from the cheapest candidate per addition (ties seeded); then, additions largest first, upgrade to the preferred candidate while the total stays ≤ budget.
  4. An addition without candidates → `{ missing: additionId }` (the session then commits nothing).

- [ ] **Step 1: Write the failing tests.**
```ts
// fillMenu.test.ts: black 9×11 $55 and $40, black 11×14 unpriced, white 9×11 $20, black 12×12 $30
expect(buildFillMenu(es, 'black', false)).toEqual([
  { id: '144x176', w: 144, h: 176, offers: 2, priceCents: 4000, turnable: true },
  { id: '192x192', w: 192, h: 192, offers: 1, priceCents: 3000, turnable: false },
  { id: '176x224', w: 176, h: 224, offers: 1, priceCents: null, turnable: true },
]);
expect(buildFillMenu(es, 'black', true).map((s) => s.id)).toEqual(['144x176', '192x192']);
expect(buildFillMenu(es, 'mixed', false)[0]).toMatchObject({ id: '144x176', offers: 3, priceCents: 2000 });
expect(buildFillMenu(onlyUnpriced, 'black', true)).toEqual([]);
// the catalogue's SIZE_BAND_* imported as CATALOG_SMALL_BELOW / CATALOG_LARGE_ABOVE
expect([SIZE_BAND_SMALL_BELOW, SIZE_BAND_LARGE_ABOVE]).toEqual([CATALOG_SMALL_BELOW, CATALOG_LARGE_ABOVE]); // engine and catalogue agree
expect(chooseFillFamily(docWith2BlackGeneric1Walnut, catalog.entries, false)).toBe('black');
expect(chooseFillFamily(emptyDoc('wall-a'), catalog.entries, false)).toBe(chooseFillFamily(emptyDoc('wall-a'), catalog.entries, false));
expect(hashString('abc')).toBe(0x1a47e90b);
// fillMatch.test.ts: line L1 offers A ($50) and B ($60); line L2 offers A ($30)
expect(matchProducts([addA, addB], es, 'black', 0, null)).toEqual([{ additionId: addA.id, entry: l1A }, { additionId: addB.id, entry: l1B }]);
expect(matchProducts([addA, addB], es, 'black', 0, 9000)).toEqual([{ additionId: addA.id, entry: l2A }, { additionId: addB.id, entry: l1B }]);
expect(matchProducts([addOdd], es, 'black', 0, null)).toEqual({ missing: addOdd.id });
// 'every match has exactly the addition's outer size, either way up'; 'the same seed gives the same matches'
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc/fillMenu.test.ts apps/web/src/doc/fillMatch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by the signatures; switch `fillMenuFixture.test.ts` to `buildFillMenu(CATALOG.entries, 'black' | 'mixed', true)`.
- [ ] **Step 4: Run to pass.** `pnpm vitest run --project web apps/web/src/doc`. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/doc/fillMenu.ts apps/web/src/doc/fillMenu.test.ts apps/web/src/doc/fillMatch.ts apps/web/src/doc/fillMatch.test.ts apps/web/src/doc/fillMenuFixture.test.ts
git commit -m "Turn the filtered catalogue into the fill's menu of sizes, choose one finish family, and match each added size to a product"
```

---

### Task 13: The fill request from the wall, applying a fill as one undo step, remembered answers

**When:** after arrangement-quality (after Task 12). **Model:** opus / high.

**Files:**
- Create: `apps/web/src/doc/toFillRequest.ts`; Test: `apps/web/src/doc/toFillRequest.test.ts`
- Create: `apps/web/src/store/actions/fill.ts`; Test: `apps/web/src/store/actions/fill.test.ts`
- Create: `apps/web/src/store/fillPrefs.ts`; Test: `apps/web/src/store/fillPrefs.test.ts`
- Modify: `apps/web/src/doc/toLayoutRequest.ts:266-275` (export `stayingPiece` and `wallObstacles`; no behaviour change)
- Modify: `apps/web/src/app/session.ts:185-187` (`forgetFillPrefs(storage, id)` beside `forgetScaleCue`)

**Interfaces:**
- Consumes: `FillRequest`, `FillSuccess`, `FillStyle`, `SizePreference` (`@salon/layout`); Tasks 1, 2, 12; `usableAreas`, `intersection`, `aboveCeilingMargin` (`toAreasRequest.ts`); `selectArrangeArea`; `itemsInArea`, `areaOf`; `isEffectivelyLocked`, `parentGroupId`; `gapFromTv`; `MAX_ITEMS`, `growthProblem`; `removeItemFromDraft` (`items.ts:361`); `settleDraft`; `PrefsStorage` (`scaleCuePrefs.ts`).
- Produces:
```ts
// toFillRequest.ts
export type FillScope = { readonly kind: 'wall' } | { readonly kind: 'area'; readonly id: AreaId };
export interface FillAnswers { readonly keepLayout: boolean; readonly sizePreference: SizePreference; readonly style: FillStyle; readonly budgetCents: number | null; readonly mixedFinishes: boolean }
export const DEFAULT_FILL_ANSWERS: FillAnswers; // { keepLayout: true, sizePreference: 'medium', style: 'mosaic', budgetCents: null, mixedFinishes: false }
export interface FillPlan { readonly removals: readonly ItemId[]; readonly mustUse: readonly ItemId[]; readonly staying: readonly ItemId[] }
export function fillPlan(doc: WallDoc, scope: FillScope, keepLayout: boolean): FillPlan;
export interface BuiltFillRequest { readonly ok: true; readonly request: FillRequest; readonly scope: FillScope; readonly removals: readonly ItemId[]; readonly family: FinishFamily | 'mixed'; readonly entries: readonly CatalogEntry[] }
export type FillRequestProblem = { readonly ok: false; readonly reason: 'no-layout-area' | 'area-above-ceiling' | 'not-a-layout-area' };
export function buildFillRequest(doc: WallDoc, scope: FillScope, answers: FillAnswers, catalog: Catalog, filter: CatalogFilter, seed: number, gap: Sx): BuiltFillRequest | FillRequestProblem;
// store/actions/fill.ts
export interface FillApplication { readonly removals: readonly ItemId[]; readonly moves: readonly { readonly id: ItemId; readonly x: Sx; readonly y: Sx }[]; readonly additions: readonly FrameItem[] }
export function fillApplication(doc: WallDoc, built: BuiltFillRequest, result: FillSuccess, matches: readonly ProductMatch[]): FillApplication; // additions via productFrameItem at (x, y), orientation from w > h, labels numbered on in addition order
export function applyFill(store: DocStore, application: FillApplication, label: string): ItemId[] | null; // ONE commit: removals (removeItemFromDraft), moves, additions at the front of the z-order, settleDraft; null and no commit when growthProblem refuses
export function fillCommitLabel(added: number, areaName?: string): string; // 'Fill the wall with 14 frames', 'Fill Above the sofa with 1 frame'
// store/fillPrefs.ts
export interface FillPrefs { readonly answers: FillAnswers; readonly seed: number }
export const fillPrefsKey: (wallId: string) => string; // `salon:fill:${wallId}`
export function readFillPrefs(storage: PrefsStorage | null, wallId: string): FillPrefs | null; // null: never answered, or unreadable
export function writeFillPrefs(storage: PrefsStorage | null, wallId: string, prefs: FillPrefs): void;
export function forgetFillPrefs(storage: PrefsStorage | null, wallId: string): void;
```
- Request rules (spec plus plan's calls):
  - Spaces: wall scope → each usable layout area `{ id: area.id, rect }` in `areaOrder`; none → `{ id: 'wall', rect: selectArrangeArea(doc) }`; no arrange area → `'no-layout-area'`. Area scope: not a layout area → `'not-a-layout-area'`; `aboveCeilingMargin` → `'area-above-ceiling'`; else `intersection(area.rect, arrange)`.
  - Frames a fill may touch: top-level frames (no group, not on a shelf; Questions 3) in scope (area scope: `itemsInArea`).
  - Keep layout yes: every item is an obstacle (`stayingPiece`, clearance `gap`, a TV `gapFromTv(gap)`); no must-use, no removals.
  - Keep layout no: of the frames a fill may touch, effectively locked → obstacle; owned → must-use (`FillFrame` with `home: rect`); otherwise → removal. Every other item → obstacle.
  - Obstacles also carry `wallObstacles(doc)` (keep-outs, keep-clear areas as `'void'`).
  - Menu: `filtered = applyFilter(catalog, filter)`; `family = chooseFillFamily(doc, filtered, mixedFinishes)`; `menu = buildFillMenu(filtered, family, budgetCents !== null)`; `entries` = filtered in the family (all when mixed).
  - Options: style, preference, `gap` (an area's own gap for area scope, else the given gap), `anchorY = constraints.centerlineHeight`, seed, budget, `maxAdditions = MAX_ITEMS − (item count − removals)`, `quantum = LAYOUT_QUANTUM`.

- [ ] **Step 1: Write the failing tests.**
```ts
// toFillRequest.test.ts: frames L (locked), O (owned), P (plain), canvas C, TV T; no areas; gap 32
const no = buildFillRequest(doc, { kind: 'wall' }, { ...DEFAULT_FILL_ANSWERS, keepLayout: false }, catalog, EMPTY_FILTER, 0, sx(32));
expect(no.ok && no.removals).toEqual([P]);
expect(no.ok && no.request.mustUse.map((f) => f.id)).toEqual([O]);
expect(no.ok && no.request.obstacles.filter((o) => o.role === 'piece').map((o) => [o.id, o.clearance])).toEqual(expect.arrayContaining([[L, 32], [C, 32], [T, gapFromTv(sx(32))]]));
expect(no.ok && no.request.spaces).toEqual([{ id: 'wall', rect: selectArrangeArea(doc) }]);
expect(no.ok && no.request.options.maxAdditions).toBe(500 - (5 - 1));
const yes = buildFillRequest(doc, { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0, sx(32));
expect(yes.ok && [yes.removals, yes.request.mustUse]).toEqual([[], []]);
// 'a frame in a group or on a shelf stays put whatever the answers'; 'an area fill touches only the frames in it'
// 'two usable areas are two spaces, in areaOrder'; 'a wall at 500 pieces with keep layout asks for 0 additions'
expect(fillPlan(doc, { kind: 'wall' }, false)).toEqual({ removals: [P], mustUse: [O], staying: expect.arrayContaining([L, C, T]) });
// fill.test.ts 'a fill lands as one undo step: frames moved, removed and added'
const ids = applyFill(store, application, fillCommitLabel(2));
expect(store.getState().undoStack.length).toBe(before + 1);
expect(ids!.map((id) => store.getState().doc.items[id])).toEqual([expect.objectContaining({ productRef: expect.any(Object), label: 'Frame 4' }), expect.objectContaining({ label: 'Frame 5' })]);
expect(ids!.every((id) => { const i = store.getState().doc.items[id]!; return i.owned !== true && !i.locked; })).toBe(true);
store.getState().undo(); expect(store.getState().doc).toEqual(docBefore);
expect([fillCommitLabel(14), fillCommitLabel(1, 'Above the sofa')]).toEqual(['Fill the wall with 14 frames', 'Fill Above the sofa with 1 frame']);
// fillPrefs.test.ts: round trip; garbage → null; blocked storage ignored; forget removes the key
```
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/doc/toFillRequest.test.ts apps/web/src/store/actions/fill.test.ts apps/web/src/store/fillPrefs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by the signatures and rules.
- [ ] **Step 4: Run to pass.** `pnpm vitest run --project web`. Expected: PASS, `toLayoutRequest.test.ts` unchanged.
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/doc/toFillRequest.ts apps/web/src/doc/toFillRequest.test.ts apps/web/src/store/actions/fill.ts apps/web/src/store/actions/fill.test.ts apps/web/src/store/fillPrefs.ts apps/web/src/store/fillPrefs.test.ts apps/web/src/doc/toLayoutRequest.ts apps/web/src/app/session.ts
git commit -m "Build the fill's request from the wall and the answers, apply a fill as one undo step, and remember the answers per wall"
```

---

### Task 14: The fill job in the worker, and the fill session

**When:** after arrangement-quality (after Task 13). **Model:** opus / high.

**Files:**
- Modify: `apps/web/src/worker/protocol.ts:10-24` (`fill?: undefined` on the two arrange jobs) and new types; `handleRequest.ts:15-33`; `jobTracker.ts` (job and response types widen to `AnyJob` / `AnyResponse`); `layoutClient.ts` (new `runFill`); `layout.worker.ts`
- Create: `apps/web/src/doc/fillMessages.ts`; Test: `apps/web/src/doc/fillMessages.test.ts`
- Create: `apps/web/src/store/fillSession.ts`; Test: `apps/web/src/store/fillSession.test.ts`
- Create: `apps/web/src/app/fillSession.ts` (the app's one session, as `app/layoutSession.ts` does)
- Modify: `apps/web/src/store/uiStore.ts` (`fill`, `setFill`; `reset` returns it to idle)
- Tests: `apps/web/src/worker/layoutClient.test.ts`, `apps/web/src/worker/handleRequest` cases

**Interfaces:**
- Consumes: `fill`, `validateFill`, `FillRequest`, `FillResult`, `FillFailure` (`@salon/layout`); Tasks 12 and 13; `NO_LAYOUT_AREA`, `AREA_ABOVE_CEILING_MARGIN` (`store/layoutSession.ts`, read-only import); `describeFilter`, `formatPrice` (Task 1).
- Produces:
```ts
// worker/protocol.ts
export interface FillJob { readonly fill: FillRequest; readonly items?: undefined; readonly zone?: undefined; readonly areas?: undefined }
export interface FillDone { readonly jobId: number; readonly ok: true; readonly fill: FillResult; readonly ms: number }
export type FillResponse = FillDone | LayoutError;
export type FillOutcome = FillResponse | Superseded;
export type AnyJob = LayoutJob | FillJob; export type AnyResponse = WorkerResponse | FillResponse;
export function isFillDone(response: AnyResponse): response is FillDone;
// LayoutJob, LayoutOutcome and WorkerResponse keep their meaning; layoutSession.ts is untouched.
// worker/layoutClient.ts
export function runFill(job: FillJob): Promise<FillOutcome>; // same tracker as runLayout, latest wins across both
// worker/handleRequest.ts
export function handleRequest(req: AnyJob & { readonly jobId: number }, engine: LayoutFn, now?: () => number, areasEngine?: AreasFn, fillEngine?: (req: FillRequest) => FillResult /* default fill */): AnyResponse;
// doc/fillMessages.ts
export interface FillSummary { readonly added: number; readonly costCents: number; readonly unpriced: number; readonly moved: number; readonly removed: number; readonly variants: { readonly index: number; readonly count: number }; readonly limitedBy: readonly ('items' | 'budget')[]; readonly budgetCents: number | null; readonly scopeKey: string; readonly addedIds: readonly string[] }
export type FillRunState = { readonly status: 'idle' } | { readonly status: 'running'; readonly since: number; readonly scopeKey: string } | { readonly status: 'done'; readonly revision: number; readonly summary: FillSummary } | { readonly status: 'failed'; readonly revision: number; readonly scopeKey: string; readonly message: string };
export function describeFillSummary(summary: FillSummary): string[];
export function describeFillFailure(failure: FillFailure, ctx: { readonly filterText: string; readonly unit: UnitSystem; readonly frameName?: string; readonly budgetCents: number | null }): string;
export const FILL_INVALID = 'The fill came back invalid, so nothing was changed. Please report this.';
// store/fillSession.ts
export type FillRunOutcome = 'committed' | 'failed' | 'invalid' | 'stale' | 'superseded' | 'unanswered';
export interface FillSessionDeps { readonly doc: DocStore; readonly ui: UiStore; readonly runFill: (job: FillJob) => Promise<FillOutcome>; readonly loadCatalog: () => Promise<Catalog>; readonly storage: PrefsStorage | null; readonly askAnswers: (scope: FillScope) => void; readonly gestureInFlight?: () => boolean; readonly now?: () => number; readonly reportInvalid?: (message: string, details: unknown) => void }
export interface FillSession { run(scope: FillScope, options?: { readonly shuffle?: boolean }): Promise<FillRunOutcome> }
export function createFillSession(deps: FillSessionDeps): FillSession;
// uiStore: readonly fill: FillRunState; setFill(state: FillRunState): void;
```
- Wording (exact):
  - Summary lines, in order, each only when it applies: `Added 14 frames, $812.` (`Added 1 frame, $55.`; nothing priced: `Added 3 frames.`); `2 of them have no price.`; `3 of your frames moved.` (`1 of your frames moved.`); `Removed 2 frames.` (`Removed 1 frame.`); `Fewer frames were added than would fit: a wall holds at most 500 pieces.`; `Kept under your $800 budget.`; `Fill 1 of 9.`
  - Failures: `no-space` → `NO_LAYOUT_AREA`; `no-menu` → `No frames match the pool you are choosing from (${filterText}). Widen the filter in the Library.`; `nothing-fits` → `No frame in your pool fits here: the largest clear space is ${a}, and the smallest frame is ${b}.` (sizes by `formatDocSize`); `no-room-for-frame` → `${frameName} is one of your frames, and no layout area has room for it. Move it into an area, make an area bigger, or untick "I already have this".`; `over-budget` → `Nothing fits a ${budget} budget: the cheapest frame in your pool is ${cheapest}.`; `no-items-left` → `This wall already holds 500 pieces, the most a wall can.`; request problems `area-above-ceiling` → `AREA_ABOVE_CEILING_MARGIN`, `no-layout-area` → `NO_LAYOUT_AREA`.
- `run` (plan's call), in order:
  1. `prefs = readFillPrefs(storage, doc.id)`; null → `askAnswers(scope)`, return `'unanswered'`.
  2. Shuffle with a result on show for this scope (`shown.revision === doc.revision`): `base = shown.baseDoc`, `seed = (shown.seed + 1) mod shown.count`. Shuffle without one (the wall was edited since, or nothing shown): `base = current doc`, `seed = prefs.seed + 1`, and nothing is undone. A plain run: `base = current doc`, `seed = prefs.seed`.
  3. `catalog = await loadCatalog()`; `built = buildFillRequest(base, scope, prefs.answers, catalog, ui.catalogFilter, seed, ui.layoutGap ?? minGap)`; a problem → `setFill failed`, `'failed'`.
  4. `setFill running`; `outcome = await runFill({ fill: built.request })`.
  5. Superseded or a newer run started → `'superseded'`. The doc's revision changed since step 1, or a gesture is in flight → `setFill idle`, `'stale'`. Engine error → `failed` with the error text, `'failed'`. A fill failure → `failed` with `describeFillFailure`, `'failed'`.
  6. `validateFill` not empty → `reportInvalid`, `failed` with `FILL_INVALID`, `'invalid'`. `matchProducts` returns `missing` → the same.
  7. Replacing a shown fill: `doc.undo()` then `applyFill`, so one undo step remains; otherwise `applyFill`. `applyFill` null → `failed` with the limits sentence.
  8. `writeFillPrefs({ answers, seed: result.variants.index })`; remember `shown = { revision, scopeKey, baseDoc: base, seed: index, count }`; select the added frames; `setFill done` with the summary.

- [ ] **Step 1: Write the failing tests** (fake `runFill` calling `fill` directly or returning canned results; in-memory storage):
  - `'with no answers saved, it asks and runs nothing'`: outcome `'unanswered'`, `askAnswers` called with the scope, no job sent.
  - `'a fill is one undo step; one undo restores the wall exactly'`.
  - `'Shuffle replaces the fill on show: still one undo step, and one undo returns to the wall before the first fill'`: second run seed 1; `undoStack.length` unchanged from after the first.
  - `'Shuffle after the person moved a piece keeps the move and undoes nothing'` (Review Focus 1).
  - `'a result for a wall that changed meanwhile is dropped'` → `'stale'`.
  - `'an arrange run started meanwhile supersedes the fill, and the fill one'` (`JobTracker` shared, in `layoutClient.test.ts`).
  - `'an invalid result changes nothing and is reported'`; `'a size with no product changes nothing'`.
  - `'a near-full wall: the summary says fewer were added'` (Review Focus 3): 495 pieces, keep layout → `describeFillSummary` contains the 500 sentence.
  - `'a filter that matches nothing says so, naming the filter'` (Review Focus 5): message `No frames match the pool you are choosing from (matching "zzzz": 0 products). Widen the filter in the Library.`
  - `fillMessages.test.ts`: every line and failure sentence above, exactly.
- [ ] **Step 2: Run to fail.** `pnpm vitest run --project web apps/web/src/store/fillSession.test.ts apps/web/src/doc/fillMessages.test.ts apps/web/src/worker`. Expected: FAIL.
- [ ] **Step 3: Implement** the protocol, worker, client, messages, session and `app/fillSession.ts` (`askAnswers: openFillSetup` arrives in Task 15; until then pass a function that sets `ui.notice`).
- [ ] **Step 4: Run to pass.** `pnpm vitest run --project web`. Expected: PASS, `layoutSession.test.ts` unchanged.
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/worker apps/web/src/doc/fillMessages.ts apps/web/src/doc/fillMessages.test.ts apps/web/src/store/fillSession.ts apps/web/src/store/fillSession.test.ts apps/web/src/app/fillSession.ts apps/web/src/store/uiStore.ts
git commit -m "Run fills in the layout worker, latest wins, and commit each as one undo step; Shuffle replaces the fill on show"
```

---

### Task 15: The setup step and the fill controls

**When:** after arrangement-quality (after Task 14). **Model:** opus / high.

**Files:**
- Create: `apps/web/src/app/FillSetupDialog.tsx` (self-mounting like `ShoppingListDialog.tsx:46-56`; exports `openFillSetup`)
- Create: `apps/web/src/panels/inspector/FillControls.tsx`
- Modify: `apps/web/src/panels/inspector/AutoArrangeSection.tsx:280` (render `<FillControls scope={{ kind: 'wall' }} />` after `LayoutRunStatus`)
- Modify: `apps/web/src/panels/inspector/AreaInspector.tsx:133-140` (render `<FillControls scope={{ kind: 'area', id: area.id }} />` after the Shuffle row)
- Modify: `apps/web/src/app/fillSession.ts` (`askAnswers: openFillSetup`)
- E2E: create `apps/web/e2e/fill.spec.ts`; modify `apps/web/e2e/a11y.spec.ts`

**Interfaces:**
- Consumes: `fillSession` (Task 14); `fillPlan`, `DEFAULT_FILL_ANSWERS`, `FillScope`, `FillAnswers` (Task 13); `readFillPrefs`, `writeFillPrefs` (Task 13); `CatalogFilters` (Task 3); `describeFilter`, `filteredProducts` (Task 1); `describeFillSummary` (Task 14); `addSuggestedAreas` (`store/actions/areas.ts:69`); `setOwned`; `openShoppingList`.
- Produces:
```ts
export function openFillSetup(scope: FillScope): void; // opens the dialog with the saved answers (or DEFAULT_FILL_ANSWERS); "Fill" writes them (seed 0 when the answers changed, else kept) and runs fillSession.run(scope)
export function FillControls({ scope }: { scope: FillScope }): JSX.Element;
```
- Setup dialog (plan's call for layout; spec for content), `data-testid="fill-setup"`, title `Fill the wall` (area: `Fill ${area.name}`), description `Salon uses every frame you already have, then chooses frames you can buy to fill the space.` Sections top to bottom:
  1. `Have you marked every frame you already have?`: one `CheckField` per frame in scope (`${itemName} · ${size}`), bound to `setOwned`; in a scroll box of at most 12rem; none: `There are no frames here yet.`
  2. `Keep your current layout where it is?`: `Segmented` Yes / No. Under No: `${n} frames that are neither locked nor yours will be removed and replaced.` (`1 frame that is…`; 0: `Nothing will be removed: every frame is locked or yours.`), n from `fillPlan(doc, scope, false).removals.length`, live.
  3. `Frame size`: `Segmented` `Mostly smaller` / `Mostly medium` / `Mostly larger`.
  4. `Style`: `Segmented` `Mosaic` / `Dense salon`; with Yes and Mosaic, the note `Dense salon suits growing an organic wall; a mosaic tiles the space around it.`
  5. `Frames to choose from`: the `describeFilter` sentence; an `Edit filters` disclosure holding `CatalogFilters`; `Budget (optional)` (dollars, whole or cents; empty = none; `$` prefix); `CheckField` `Mixed finishes`.
  6. When the wall has no layout and no keep-clear areas: a `Callout` `The fill will cover the whole wall, from just above the baseboard to the ceiling margin. Mark areas to keep clear first, or let Salon suggest layout areas.` with a `Suggest areas` button (`addSuggestedAreas`).
  - Footer: `Cancel`, `Fill` (primary). Focus returns to the opener on close.
- `FillControls`: a `Fill the wall` button (`data-testid="fill-wall"`; area: `Fill this area`); while running, "Filling…" with `role="status"`; when done for this scope (`data-testid="fill-summary"`), `describeFillSummary` lines, then `Shuffle` (runs with `shuffle: true`), `Shopping list` (`openShoppingList`) and a `Change answers` link (`openFillSetup`); when failed, the message in a `Callout`.

- [ ] **Step 1: Write the failing e2e tests** (`fill.spec.ts`):
  - `'Fill the wall asks four questions, then fills in one undo step'`: blank wall; `showAnySizes`; add two 8x10 frames; tick "I already have this" on Frame 1; Fill the wall → the dialog; No, Mostly larger, Mosaic, Fill → more than 2 pieces, Frame 2 gone, Frame 1 present; Ctrl+Z once → exactly Frame 1 and Frame 2 at their old positions.
  - `'the removal count follows the owned ticks'`: with No, ticking Frame 2 changes `2 frames that…` to `1 frame that…`.
  - `'the shopping list lists the added frames with prices and a total'`.
  - `'Shuffle shows another fill, and one undo still returns to the wall before the fill'`.
  - `'Fill again does not ask; Change answers reopens the questions; a reload remembers them'`.
  - `'a filter that matches nothing says why and adds nothing'`: search `zzzz` in Real frames; Fill → the no-menu sentence, piece count unchanged.
  - `'an area's inspector fills only that area'`.
  - `'keyboard only: open, answer and fill without the mouse'`.
  - `a11y.spec.ts` `'axe: the fill setup step, and the summary after a fill'`: no serious or critical violations.
- [ ] **Step 2: Run to fail.** `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e fill.spec.ts`. Expected: FAIL (no Fill button).
- [ ] **Step 3: Implement** the dialog and controls as described.
- [ ] **Step 4: Run to pass.** `E2E_PORT=4391 E2E_OUT_DIR=dist-e2e-refresh pnpm e2e`, `pnpm test`, `pnpm lint`, `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.**
```bash
git add apps/web/src/app/FillSetupDialog.tsx apps/web/src/app/fillSession.ts apps/web/src/panels/inspector apps/web/e2e/fill.spec.ts apps/web/e2e/a11y.spec.ts
git commit -m "Add Fill the wall: four questions, the owned checklist and the pool, then the fill, its summary and Shuffle"
```

---

### Task 16: Tuning pass against the harness pictures

**When:** after arrangement-quality (after Tasks 11 and 15). **Model:** opus / high.

**Files:**
- Modify: `packages/layout/src/fill/tuning.ts` (values and their comments), `packages/layout/test/fill.harness.test.ts` (bounds, header table)
- Create: `docs/spikes/fill-tuning.md`; selected renders under `docs/spikes/fill/`

**Interfaces:**
- Consumes: the harness (Task 10), both generators (Tasks 9, 11), the renders writer.
- Produces: tuned constants; harness bounds at the measured values × 0.9 (coverage) or × 1.1 (spreads, low frames); the spike note.

- [ ] **Step 1: Record the starting point.** `pnpm vitest run --project layout packages/layout/test/fill.harness.test.ts` and `FILL_RENDERS=1 pnpm vitest run --project web apps/web/src/debug/fillRenders.test.ts`. Paste the table into `docs/spikes/fill-tuning.md` under "Starting weights", with the `tuning.ts` values.
- [ ] **Step 2: Look at every picture** against the spec's anti-goals (timid cluster; filler around an arrangement; ragged edges; odd sizes with no composition; finishes reading as a set) and the owner's "make sick gallery walls". Write one line per wall and style on what is wrong.
- [ ] **Step 3: Change one constant at a time**, re-run, keep or revert. For each kept change, one line in the note: the constant, old → new, what it fixed, what it cost, the before/after picture names. Re-measure the example room's whole wall in both styles on a developer machine against the 1000 ms budget.
- [ ] **Step 4: Pin the bounds** in `fill.harness.test.ts` and run `pnpm test`, `pnpm lint`, `pnpm typecheck`. Expected: PASS, timing tests green.
- [ ] **Step 5: Commit.**
```bash
git add packages/layout/src/fill/tuning.ts packages/layout/test/fill.harness.test.ts docs/spikes/fill-tuning.md docs/spikes/fill
git commit -m "Tune the fill against the harness pictures, and record the starting weights and every change"
```

---

## Questions for the owner

1. **Which Library tab opens first?** The spec makes "Frame sizes" two tabs but does not say which shows first. Opening on "Real frames" serves the feature's purpose. It also hides the generic tiles that 26 e2e specs click, so they need a one-line `showAnySizes(page)` each. **Recommended: "Real frames" first.** Task 3 is written that way, sweep included. The other answer drops the sweep and the `libraryFrameTab` default becomes `'any'`.
2. **Low frames against a fill of the whole wall.** "The space, decided by the owner" fills from just above the baseboard and measures coverage against that space. The scoring says "no frame centred at knee height". A wall covered to the baseboard always has frames centred at knee height, so taken literally the two contradict. **Recommended: only large frames (long side 16" or more) centred below the low line (centerline − 18") count against a fill.** Small frames may sit low, so a full-height mosaic grades down to small sizes at the bottom. Tasks 7 and 16 are written that way (`LOW_LARGE_SIDE`), and the tuning pictures will show whether it looks right.
3. **Frames inside a group or on a shelf.** The spec says only frames are moved or removed. It does not say what happens to a frame that belongs to a group or stands on a shelf; arranging moves those as part of their block. **Recommended: such frames stay where they are as obstacles, are never removed, and are not counted for removal.** Moving one alone would break its group or shelf. Task 13 is written that way.
4. **Does changing a product frame's colour detach it?** The spec detaches on size, moulding or mat only. A product frame recoloured by hand is no longer the product it names, but the shopping list would still sell it as that product. **Recommended: frame colour detaches too.** Task 2 is written that way. To keep the spec's list, delete the `frameColor` clause and its test.
