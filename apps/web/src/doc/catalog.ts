/**
 * The retailer frame list as one catalogue: every drawable row an entry with a stable id,
 * a finish family, prices in cents and the art sizes it holds (a row that lists several
 * finishes, `natural, black, gray`, is an entry for each); entries gathered into products
 * (one retailer's frame, in its finishes and sizes); and the filter the picker and Fill the
 * wall share. Pure TS with no file in it: the list itself lives in
 * `catalogData.ts`, which only `loadCatalog` reaches, so it stays out of the main bundle.
 * Lengths are sixteenths of an inch (`Sx`); prices are whole cents.
 */
import { catalogFrameItem, parseSizePair, type CatalogFrame, type InchSize, type SizeClass } from './frameCatalog';
import type { FrameItem, Sx } from './types';

// ── Finish families ───────────────────────────────────────────────

export type FinishFamily = 'black' | 'white' | 'natural-wood' | 'dark-wood' | 'brass-gold' | 'silver-chrome' | 'colour' | 'other';

export const FINISH_FAMILIES: readonly FinishFamily[] = ['black', 'white', 'natural-wood', 'dark-wood', 'brass-gold', 'silver-chrome', 'colour', 'other'];

export const FINISH_FAMILY_NAMES: Readonly<Record<FinishFamily, string>> = {
  black: 'Black',
  white: 'White',
  'natural-wood': 'Natural wood',
  'dark-wood': 'Dark wood',
  'brass-gold': 'Brass and gold',
  'silver-chrome': 'Silver and chrome',
  colour: 'Colour',
  other: 'Other',
};

/** The first keyword a finish contains, as whole words, decides its family, so the more specific come first. */
const FAMILY_KEYWORDS: readonly (readonly [keyword: string, family: FinishFamily, pattern: RegExp])[] = (
  [
    ['marble', 'other'],
    ['travertine', 'other'],
    ['graphite', 'black'],
    ['black', 'black'],
    ['white', 'white'],
    ['ivory', 'white'],
    ['cream', 'white'],
    ['bone', 'white'],
    ['light walnut', 'natural-wood'],
    ['walnut', 'dark-wood'],
    ['dark ash', 'dark-wood'],
    ['dark oak', 'dark-wood'],
    ['dark brown', 'dark-wood'],
    ['burlwood', 'dark-wood'],
    ['brown', 'dark-wood'],
    ['brass', 'brass-gold'],
    ['gold', 'brass-gold'],
    ['bronze', 'brass-gold'],
    ['silver', 'silver-chrome'],
    ['chrome', 'silver-chrome'],
    ['nickel', 'silver-chrome'],
    ['natural', 'natural-wood'],
    ['oak', 'natural-wood'],
    ['ash', 'natural-wood'],
    ['birch', 'natural-wood'],
    ['pine', 'natural-wood'],
    ['wheat', 'natural-wood'],
    ['light wood', 'natural-wood'],
    ['lightwood', 'natural-wood'],
    ['rattan', 'natural-wood'],
    ['acacia', 'natural-wood'],
    ['tan', 'natural-wood'],
    ['gray-blue', 'colour'],
    ['gray-green', 'colour'],
    ['olive', 'colour'],
    ['green', 'colour'],
    ['red', 'colour'],
    ['multicolored', 'colour'],
  ] as const satisfies readonly (readonly [string, FinishFamily])[]
).map(([keyword, family]) => [keyword, family, new RegExp(`\\b${keyword}\\b`)] as const);

const keywordFamily = (text: string): FinishFamily | undefined => FAMILY_KEYWORDS.find(([, , pattern]) => pattern.test(text))?.[1];

/**
 * The family of a finish. A list of finishes (`brass, black, silver`, `Black/Brass`) counts
 * as its first; anything not recognised (gray, acrylic, clear, blank) is `other`.
 */
export function finishFamily(finish: string): FinishFamily {
  const first = (finish.split(/[,/&]/)[0] ?? '').trim().toLowerCase();
  return first === '' ? 'other' : (keywordFamily(first) ?? 'other');
}

/**
 * The family of a listed row: its finish's, except that a blank finish reads the product
 * name the same way (`Antique Brass Rope Gallery Frame`). A finish that is there is never
 * overridden by the name.
 */
export function rowFamily(row: Pick<CatalogFrame, 'finish' | 'product'>): FinishFamily {
  const family = finishFamily(row.finish);
  if (row.finish.trim() !== '') return family;
  return keywordFamily(row.product.trim().toLowerCase()) ?? 'other';
}

/**
 * The finishes a row comes in. A list separated by commas (`natural, black, gray, white,
 * dark-walnut`) is that many finishes, each sold on its own. A slash or an ampersand is one
 * finish with two names: two-tone (`Black/Brass`, `Black & Gold`, `Ivory/Antique Brass`,
 * `oak effect/dark-brown`) or a finish and what comes with it (`Antique Gold/Mat`). Blank is
 * one blank finish.
 */
export function splitFinishes(finish: string): string[] {
  const parts = finish.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 ? parts : [finish];
}

// ── Ids, sizes and prices ─────────────────────────────────────────

const tidy = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A finish as compared with another: lower case, spaces collapsed, a hyphen read as a space (`antique-bronze` is `Antique Bronze`). */
export const finishKey = (finish: string): string => tidy(finish.replace(/-/g, ' '));

/** A row's stable id: its retailer, product, finish and size label, lower-cased, spaces collapsed, joined with `|`. */
export function catalogId(row: Pick<CatalogFrame, 'retailer' | 'product' | 'finish' | 'sizeLabel'>): string {
  return [row.retailer, row.product, row.finish, row.sizeLabel].map(tidy).join('|');
}

/** An outer size as a key with the short side first, in sixteenths: `144x176`. */
export function sizeKey(w: Sx, h: Sx): string {
  return `${Math.min(w, h)}x${Math.max(w, h)}`;
}

/** Dollars as whole cents. */
export function toCents(dollars: number | null): number | null {
  return dollars === null ? null : Math.round(dollars * 100);
}

/** Cents as a price: `$80`, `$63.50`, `$1,234`. */
export function formatPrice(cents: number): string {
  const whole = Math.floor(cents / 100);
  const rest = cents - whole * 100;
  const dollars = whole.toLocaleString('en-US');
  return rest === 0 ? `$${dollars}` : `$${dollars}.${String(rest).padStart(2, '0')}`;
}

const artKey = (s: InchSize): string => `${Math.min(s.w, s.h)}x${Math.max(s.w, s.h)}`;

// ── Entries and products ──────────────────────────────────────────

export interface CatalogEntry {
  readonly id: string;
  /** The row as listed, with `finish` the one finish of this entry when the row lists several. */
  readonly row: CatalogFrame;
  readonly family: FinishFamily;
  /** `catalogFrameItem`'s drawing, at the origin, as listed, in this entry's finish. */
  readonly item: FrameItem;
  /** `${retailer}\u0000${product}\u0000${finish}`: one finish of a product (`CatalogFinish.key`). */
  readonly productKey: string;
  /** `${retailer}\u0000${product}` */
  readonly lineKey: string;
  readonly priceCents: number | null;
  readonly regPriceCents: number | null;
  /**
   * Whether its price and link are those of a row that lists another finish first (a row
   * listing `natural, black, gray` has one price and one page): the shopper chooses this
   * finish on that page, and the price may differ. False for the first-listed finish of a row.
   */
  readonly sharedListing: boolean;
  /** Art sizes it holds, short side first, in inches: `8x10`, `4.5x6.5`. */
  readonly artSizes: readonly string[];
  /** The list's size class for it (`CatalogFrame.sizeClass`): a filter and a sorting aid, not shown as its size. */
  readonly sizeClass: SizeClass | null;
}

/** One finish of a product, in its sizes. */
export interface CatalogFinish {
  /** `CatalogEntry.productKey`: retailer, product and this finish. */
  readonly key: string;
  readonly finish: string;
  readonly family: FinishFamily;
  /** Smallest outer area first, then id. */
  readonly entries: readonly CatalogEntry[];
  readonly minPriceCents: number | null;
  readonly maxPriceCents: number | null;
}

/**
 * One retailer's frame: a product name at a retailer, in each finish it comes in. The same
 * name is two products when its finishes share no outside size, or a shared size has another
 * moulding (`buildCatalog`).
 */
export interface CatalogProduct {
  /** `${retailer}\u0000${product}`, and `\u0000#2`, `#3`… for a second product of the same name. */
  readonly key: string;
  readonly retailer: string;
  readonly product: string;
  /** Its finishes in the order the file first lists them. */
  readonly finishes: readonly CatalogFinish[];
  /** The first finish's name and family. */
  readonly finish: string;
  readonly family: FinishFamily;
  /** Every finish's entries, finish by finish. */
  readonly entries: readonly CatalogEntry[];
  readonly minPriceCents: number | null;
  readonly maxPriceCents: number | null;
}

export interface Catalog {
  /** File order (a row's finishes in their listed order), drawable rows only. */
  readonly entries: readonly CatalogEntry[];
  readonly byId: ReadonlyMap<string, CatalogEntry>;
  /** In the order of each product's first row. */
  readonly products: readonly CatalogProduct[];
  readonly undrawn: readonly { readonly row: CatalogFrame; readonly reason: string }[];
  /** First-appearance order. */
  readonly retailers: readonly string[];
  /** By area, then key. */
  readonly artSizes: readonly string[];
}

const area = (e: CatalogEntry): number => e.item.rect.w * e.item.rect.h;

function priceRange(entries: readonly CatalogEntry[]): { min: number | null; max: number | null } {
  let min: number | null = null;
  let max: number | null = null;
  for (const e of entries) {
    if (e.priceCents === null) continue;
    if (min === null || e.priceCents < min) min = e.priceCents;
    if (max === null || e.priceCents > max) max = e.priceCents;
  }
  return { min, max };
}

const byAreaThenId = (a: CatalogEntry, b: CatalogEntry): number => area(a) - area(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function finishOf(key: string, list: readonly CatalogEntry[]): CatalogFinish {
  const entries = [...list].sort(byAreaThenId);
  const first = entries[0] as CatalogEntry;
  const { min, max } = priceRange(entries);
  return { key, finish: first.row.finish, family: first.family, entries, minPriceCents: min, maxPriceCents: max };
}

function productOf(key: string, finishes: readonly CatalogFinish[]): CatalogProduct {
  const first = finishes[0] as CatalogFinish;
  const entries = finishes.flatMap((f) => f.entries);
  const { min, max } = priceRange(entries);
  const row = (first.entries[0] as CatalogEntry).row;
  return { key, retailer: row.retailer, product: row.product, finishes, finish: first.finish, family: first.family, entries, minPriceCents: min, maxPriceCents: max };
}

/** Mouldings this close are one moulding: what the list gives is rounded, and a moulding is worked out from it. */
const SAME_MOULDING = 2;

/**
 * Whether two finishes are one frame: they share an outside size, and every size they share
 * has the same moulding (to within `SAME_MOULDING`). A name whose finishes share no size, or
 * differ in the moulding of one they share, is more than one product under that name.
 */
function sameFrame(a: CatalogFinish, b: CatalogFinish): boolean {
  const moulding = new Map<string, number>();
  for (const e of a.entries) moulding.set(sizeKey(e.item.rect.w, e.item.rect.h), e.item.frameWidth);
  let shared = false;
  for (const e of b.entries) {
    const known = moulding.get(sizeKey(e.item.rect.w, e.item.rect.h));
    if (known === undefined) continue;
    if (Math.abs(known - e.item.frameWidth) > SAME_MOULDING) return false;
    shared = true;
  }
  return shared;
}

/**
 * The catalogue of a list of rows. A row listing several finishes is an entry for each; its
 * price and link are those of its first-listed finish (the page it was taken from), and the
 * other finishes take them too unless a row of their own lists them first for the same
 * product and size, which then wins (Pottery Barn lists Hagen from its brass page and again
 * from its silver page, at different prices). Throws `Duplicate catalogue id: <id>` when two
 * rows' own finishes share an id, naming both lines.
 */
export function buildCatalog(rows: readonly CatalogFrame[]): Catalog {
  const undrawn: { row: CatalogFrame; reason: string }[] = [];
  const byId = new Map<string, CatalogEntry>();
  const order = new Map<string, number>();
  /** Product, finish (`finishKey`) and size: a finish another row also lists is the same entry. */
  const taken = new Set<string>();
  const sameEntry = (row: CatalogFrame): string => [tidy(row.retailer), tidy(row.product), finishKey(row.finish), tidy(row.sizeLabel)].join('|');
  const make = (row: CatalogFrame, item: FrameItem, id: string, sharedListing: boolean): CatalogEntry => {
    const artSizes = new Set<string>();
    if (row.art !== null) artSizes.add(artKey(row.art));
    const mat = parseSizePair(row.matText);
    if (mat !== null) artSizes.add(artKey(mat));
    return {
      id,
      row,
      family: rowFamily(row),
      item,
      productKey: `${row.retailer}\u0000${row.product}\u0000${row.finish}`,
      lineKey: `${row.retailer}\u0000${row.product}`,
      priceCents: toCents(row.price),
      regPriceCents: toCents(row.regPrice),
      sharedListing,
      artSizes: [...artSizes],
      sizeClass: row.sizeClass,
    };
  };
  // Every row's own (first-listed) finish first, then the others it lists, where no row has them as its own.
  // In line order, so the file's order on disk changes nothing (of two rows listing a finish, the earlier line gives it).
  const byLine = [...rows].sort((a, b) => a.line - b.line);
  for (const own of [true, false]) {
    byLine.forEach((listed, index) => {
      const finishes = splitFinishes(listed.finish);
      finishes.forEach((finish, f) => {
        if ((f === 0) !== own) return;
        const row = finishes.length > 1 ? { ...listed, finish } : listed;
        const drawing = catalogFrameItem(row);
        if (!drawing.ok) {
          // A row that cannot be drawn is listed once, however many finishes it names.
          if (own) undrawn.push({ row: listed, reason: drawing.reason });
          return;
        }
        const id = catalogId(row);
        const twin = byId.get(id);
        if (own && twin !== undefined) throw new Error(`Duplicate catalogue id: ${id} (lines ${twin.row.line} and ${row.line})`);
        if (taken.has(sameEntry(row))) return;
        taken.add(sameEntry(row));
        byId.set(id, make(row, drawing.item, id, !own));
        order.set(id, index * 64 + f);
      });
    });
  }
  const entries = [...byId.values()].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  // Each finish of each product name, in the order the file first lists it (spellings of one finish together).
  const byFinish = new Map<string, CatalogEntry[]>();
  for (const e of entries) {
    const key = `${e.lineKey}\u0000${finishKey(e.row.finish)}`;
    const list = byFinish.get(key);
    if (list === undefined) byFinish.set(key, [e]);
    else list.push(e);
  }
  const byName = new Map<string, CatalogFinish[]>();
  for (const list of byFinish.values()) {
    const first = list[0] as CatalogEntry;
    byName.set(first.lineKey, [...(byName.get(first.lineKey) ?? []), finishOf(first.productKey, list)]);
  }
  // A name's finishes that are one frame (`sameFrame`), directly or through another, are one product.
  const products: CatalogProduct[] = [];
  for (const [line, finishes] of byName) {
    const group = finishes.map((_, i) => i);
    const root = (i: number): number => (group[i] === i ? i : root(group[i] as number));
    for (let i = 0; i < finishes.length; i++)
      for (let j = i + 1; j < finishes.length; j++)
        if (sameFrame(finishes[i] as CatalogFinish, finishes[j] as CatalogFinish)) group[root(j)] = root(i);
    const parts = new Map<number, CatalogFinish[]>();
    finishes.forEach((f, i) => parts.set(root(i), [...(parts.get(root(i)) ?? []), f]));
    [...parts.values()].forEach((part, n) => products.push(productOf(n === 0 ? line : `${line}\u0000#${n + 1}`, part)));
  }
  products.sort((a, b) => (a.entries[0]?.row.line ?? 0) - (b.entries[0]?.row.line ?? 0));

  const retailers = [...new Set(entries.map((e) => e.row.retailer))];
  const artAreas = new Map<string, number>();
  for (const e of entries)
    for (const key of e.artSizes) {
      const [short = 0, long = 0] = key.split('x').map(Number);
      artAreas.set(key, short * long);
    }
  const artSizes = [...artAreas.keys()].sort((a, b) => (artAreas.get(a) ?? 0) - (artAreas.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0));

  return { entries, byId, products, undrawn, retailers, artSizes };
}

/** The entries whose outer size is `key` (see `sizeKey`), in input order. */
export function entriesOfSize(entries: readonly CatalogEntry[], key: string): CatalogEntry[] {
  return entries.filter((e) => sizeKey(e.item.rect.w, e.item.rect.h) === key);
}

// ── Loading ───────────────────────────────────────────────────────

/** A loader that runs `load` once and hands every caller the same promise; a failure is forgotten, so the next call tries again. */
export function loadOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => {
    if (loading === null) {
      const attempt: Promise<T> = load().catch((error: unknown) => {
        if (loading === attempt) loading = null;
        throw error;
      });
      loading = attempt;
    }
    return loading;
  };
}

/** The catalogue, fetched as its own chunk on first use and the same object after that. */
export const loadCatalog: () => Promise<Catalog> = loadOnce(() => import('./catalogData').then((m) => m.CATALOG));

// ── Size bands ────────────────────────────────────────────────────

/** The fill's three sizes (the engine's `SizePreference` bands). */
export type SizeBand = 'small' | 'medium' | 'large';

/** An outer long side under 14 inches is small. */
export const SIZE_BAND_SMALL_BELOW = 224;
/** An outer long side over 24 inches is large; in between is medium. */
export const SIZE_BAND_LARGE_ABOVE = 384;

/** The band of an outer size by its long side: what a size with no size class falls in. */
export function sizeBand(w: Sx, h: Sx): SizeBand {
  const long = Math.max(w, h);
  return long < SIZE_BAND_SMALL_BELOW ? 'small' : long > SIZE_BAND_LARGE_ABOVE ? 'large' : 'medium';
}

/** The band a size class puts a frame in: extra small and small are small. */
export const SIZE_CLASS_BAND: Readonly<Record<SizeClass, SizeBand>> = { xs: 'small', sm: 'small', md: 'medium', lg: 'large' };

// ── Filter ────────────────────────────────────────────────────────

export type ShapeFilter = 'any' | 'square' | 'rectangular';

/** The size classes in words, for the filter. */
export const SIZE_CLASS_NAMES: Readonly<Record<SizeClass, string>> = { xs: 'Extra small', sm: 'Small', md: 'Medium', lg: 'Large' };

/** Every list is "any of"; an empty list means no limit. */
export interface CatalogFilter {
  readonly retailers: readonly string[];
  readonly families: readonly FinishFamily[];
  /** The list's size classes (`CatalogEntry.sizeClass`); an entry with none passes only when the list is empty. */
  readonly sizeClasses: readonly SizeClass[];
  /** An art size key (`8x10`) the frame holds. */
  readonly artSize: string | null;
  readonly minPriceCents: number | null;
  readonly maxPriceCents: number | null;
  readonly onSale: boolean;
  readonly shape: ShapeFilter;
  readonly text: string;
}

export const EMPTY_FILTER: CatalogFilter = {
  retailers: [],
  families: [],
  sizeClasses: [],
  artSize: null,
  minPriceCents: null,
  maxPriceCents: null,
  onSale: false,
  shape: 'any',
  text: '',
};

/** Lower case, with `8 x 10` or `8×10` between digits written `8x10`. */
const searchable = (text: string): string => text.toLowerCase().replace(/(?<=\d)\s*[x×]\s*(?=\d)/g, 'x');

export function matchesFilter(entry: CatalogEntry, filter: CatalogFilter): boolean {
  const { row, item } = entry;
  if (filter.retailers.length > 0 && !filter.retailers.includes(row.retailer)) return false;
  if (filter.families.length > 0 && !filter.families.includes(entry.family)) return false;
  if (filter.sizeClasses.length > 0 && (entry.sizeClass === null || !filter.sizeClasses.includes(entry.sizeClass))) return false;
  if (filter.artSize !== null && !entry.artSizes.includes(filter.artSize)) return false;
  if (filter.minPriceCents !== null || filter.maxPriceCents !== null) {
    if (entry.priceCents === null) return false;
    if (filter.minPriceCents !== null && entry.priceCents < filter.minPriceCents) return false;
    if (filter.maxPriceCents !== null && entry.priceCents > filter.maxPriceCents) return false;
  }
  if (filter.onSale && entry.regPriceCents === null) return false;
  if (filter.shape !== 'any' && (item.rect.w === item.rect.h) !== (filter.shape === 'square')) return false;
  const query = searchable(filter.text).split(/\s+/).filter(Boolean);
  if (query.length > 0) {
    const haystack = searchable(`${row.retailer} ${row.product} ${row.finish} ${FINISH_FAMILY_NAMES[entry.family]} ${row.sizeLabel}`);
    if (!query.every((token) => haystack.includes(token))) return false;
  }
  return true;
}

/** The entries that match, in file order. */
export function applyFilter(catalog: Catalog, filter: CatalogFilter): CatalogEntry[] {
  return catalog.entries.filter((e) => matchesFilter(e, filter));
}

/**
 * The products the filter leaves, each with only the finishes and sizes it leaves. The
 * finish families, size classes, art size, price, sale and shape narrow a product's finishes and
 * their entries; the search picks the products (one entry that passes everything, search
 * included), and does not narrow them further, so a tile still offers its other finishes.
 */
export function filteredProducts(catalog: Catalog, filter: CatalogFilter): CatalogProduct[] {
  const unsearched = filter.text.trim() === '' ? filter : { ...filter, text: '' };
  const out: CatalogProduct[] = [];
  for (const product of catalog.products) {
    const finishes: CatalogFinish[] = [];
    let found = unsearched === filter;
    for (const f of product.finishes) {
      const entries = f.entries.filter((e) => matchesFilter(e, unsearched));
      if (entries.length === 0) continue;
      if (!found && entries.some((e) => matchesFilter(e, filter))) found = true;
      const { min, max } = priceRange(entries);
      finishes.push({ ...f, entries, minPriceCents: min, maxPriceCents: max });
    }
    if (finishes.length === 0 || !found) continue;
    out.push(productOf(product.key, finishes));
  }
  return out;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Products already on the wall first (any finish of them), then those with a finish in a
 * family already on it, then cheapest first (unpriced last), then by retailer, product and
 * first finish. A product ranks by its best finish.
 */
export function sortProducts(
  products: readonly CatalogProduct[],
  onWall: { readonly productKeys: ReadonlySet<string>; readonly families: ReadonlySet<FinishFamily> },
): CatalogProduct[] {
  const onWallFinish = (f: CatalogFinish): boolean => onWall.productKeys.has(f.key) || f.entries.some((e) => onWall.productKeys.has(e.productKey));
  const rank = (p: CatalogProduct): number => Math.min(...p.finishes.map((f) => (onWallFinish(f) ? 0 : onWall.families.has(f.family) ? 1 : 2)));
  return [...products].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.minPriceCents !== b.minPriceCents) {
      if (a.minPriceCents === null) return 1;
      if (b.minPriceCents === null) return -1;
      return a.minPriceCents - b.minPriceCents;
    }
    return compare(a.retailer, b.retailer) || compare(a.product, b.product) || compare(a.finish, b.finish);
  });
}

// ── Saying it ─────────────────────────────────────────────────────

/** `A`, `A and B`, `A, B and C`. */
function list(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The filter in words, then how many products it leaves: `West Elm and CB2, black, under $80: 41 products`. */
export function describeFilter(filter: CatalogFilter, productCount: number): string {
  const parts: string[] = [];
  if (filter.retailers.length > 0) parts.push(list(filter.retailers));
  if (filter.families.length > 0) parts.push(list(filter.families.map((f) => FINISH_FAMILY_NAMES[f].toLowerCase())));
  if (filter.sizeClasses.length > 0) parts.push(list(filter.sizeClasses.map((c) => SIZE_CLASS_NAMES[c].toLowerCase())));
  if (filter.artSize !== null) parts.push(`for ${filter.artSize.replace('x', ' × ')} art`);
  const { minPriceCents: min, maxPriceCents: max } = filter;
  if (min !== null && max !== null) parts.push(`${formatPrice(min)} to ${formatPrice(max)}`);
  else if (max !== null) parts.push(`under ${formatPrice(max)}`);
  else if (min !== null) parts.push(`over ${formatPrice(min)}`);
  if (filter.onSale) parts.push('on sale');
  if (filter.shape !== 'any') parts.push(filter.shape);
  const text = filter.text.trim();
  if (text !== '') parts.push(`matching "${text}"`);
  const count = `${productCount} ${productCount === 1 ? 'product' : 'products'}`;
  return `${parts.length === 0 ? 'All frames' : parts.join(', ')}: ${count}`;
}
