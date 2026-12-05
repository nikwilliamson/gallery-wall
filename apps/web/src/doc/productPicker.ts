/**
 * The frame picker's rules, apart from how it is drawn: how a length in inches reads, what a
 * size chip says, which sizes of a product are distinct frames, how a price reads, the line
 * that counts what is shown, which filters are in force, and where the arrow keys go among
 * the chips. Pure TS: no React
 * and no catalogue data (entries come in as arguments). Lengths are sixteenths of an inch,
 * prices whole cents.
 */
import { EMPTY_FILTER, finishKey, formatPrice, sizeKey, type CatalogEntry, type CatalogFilter } from './catalog';
import type { ColorFamily } from './colorFamilies';
import type { Orientation } from './framing';
import { finishName } from './productEdit';
import type { ChipCell } from './windowRange';

// ── Inches ────────────────────────────────────────────────────────

const EIGHTHS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];
const SUPERSCRIPT = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
const GLYPH_VALUE: Readonly<Record<string, number>> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };

/**
 * Inches the picker's way, one style for the chips and the outside size alike: whole inches
 * and a fraction glyph (`8¼`, `17⅜`, `¾`), an odd sixteenth as `¹⁄₁₆`-style (`9³⁄₁₆`), and
 * anything that is not a sixteenth as a decimal (`16.4`). No unit: the caller adds one.
 */
export function inchText(inches: number): string {
  const sixteenths = Math.round(inches * 16);
  if (Math.abs(inches * 16 - sixteenths) > 1e-6) return String(Number(inches.toFixed(2)));
  const whole = Math.floor(sixteenths / 16);
  const rest = sixteenths - whole * 16;
  const superscript = (n: number): string => [...String(n)].map((d) => SUPERSCRIPT[Number(d)] ?? '').join('');
  const fraction = rest % 2 === 0 ? (EIGHTHS[rest / 2] ?? '') : `${superscript(rest)}⁄₁₆`;
  return whole === 0 && fraction !== '' ? fraction : `${whole}${fraction}`;
}

/** A length as written in the retailer's list: `8`, `10.375`, `8¼`. NaN for anything else. */
function inchesOf(text: string): number {
  const glyph = GLYPH_VALUE[text.slice(-1)];
  if (glyph === undefined) return Number(text);
  return (text.length > 1 ? Number(text.slice(0, -1)) : 0) + glyph;
}

// ── Chips ─────────────────────────────────────────────────────────

/**
 * A size as the retailer writes it, `8x10`, `10.375x12.375`, read the app's way, `8 × 10`,
 * `10⅜ × 12⅜` (`inchText`), and turned for landscape (`10 × 8`). A label that is not two
 * sizes stays as it is.
 */
export function chipLabel(sizeLabel: string, orientation: Orientation): string {
  const match = /^\s*([\d.]+[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞])\s*[x×]\s*([\d.]+[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞])\s*$/i.exec(sizeLabel);
  if (match === null) return sizeLabel.trim();
  const a = inchesOf(match[1] ?? '');
  const b = inchesOf(match[2] ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return sizeLabel.trim();
  const [short, long] = a <= b ? [a, b] : [b, a];
  return orientation === 'portrait' ? `${inchText(short)} × ${inchText(long)}` : `${inchText(long)} × ${inchText(short)}`;
}

/** A frame's outside size in inches, in the chips' style with the unit once: `Outside 17¼ × 21¼ in`. Lengths in sixteenths. */
export function outsideText(w: number, h: number): string {
  return `Outside ${inchText(w / 16)} × ${inchText(h / 16)} in`;
}

/** One chip: the entry it hands out, and every entry of the product that is the same frame (one listed each way up). */
export interface SizeChoice {
  readonly entry: CatalogEntry;
  readonly entries: readonly CatalogEntry[];
}

/**
 * What makes two entries the same frame: the size it is sold as and the outside size, each
 * either way up, and the moulding. Two sizes that happen to share an outside (a 4 × 4 and a
 * 4 × 6 in one 6 × 8 frame) are still two chips: they are sold, and priced, apart.
 */
function frameKey(entry: CatalogEntry): string {
  const { rect, frameWidth } = entry.item;
  return `${chipLabel(entry.row.sizeLabel, 'portrait')}|${sizeKey(rect.w, rect.h)}|${frameWidth}`;
}

/** A product's sizes as distinct frames, in its order: an entry listed both ways up (`16x20` and `20x16`) is one chip, the first listed. */
export function distinctSizes(entries: readonly CatalogEntry[]): SizeChoice[] {
  const byKey = new Map<string, { entry: CatalogEntry; entries: CatalogEntry[] }>();
  for (const entry of entries) {
    const key = frameKey(entry);
    const found = byKey.get(key);
    if (found === undefined) byKey.set(key, { entry, entries: [entry] });
    else found.entries.push(entry);
  }
  return [...byKey.values()];
}

// ── Prices ────────────────────────────────────────────────────────

/** A price or a range, with an en dash: `$40`, `$40–$63`, or null with no price. */
export function priceRange(min: number | null, max: number | null): string | null {
  if (min === null || max === null) return null;
  return min === max ? formatPrice(min) : `${formatPrice(min)}–${formatPrice(max)}`;
}

/**
 * What a product costs as the tile shows it: the range of what it sells for now, null with
 * no price. When any of its sizes is on sale: one price throughout shows what it was, to be
 * struck through (`$39.99`, was `$49.99`); a range shows the regular range struck through
 * only when both its ends differ from the sale range, and otherwise a "Sale" tag (`sale`),
 * so a range never reads as two that overlap.
 */
export function productPrices(entries: readonly CatalogEntry[]): { now: string | null; was: string | null; sale: boolean } {
  let min: number | null = null;
  let max: number | null = null;
  let wasMin: number | null = null;
  let wasMax: number | null = null;
  let onSale = false;
  for (const e of entries) {
    if (e.priceCents === null) continue;
    const regular = e.regPriceCents ?? e.priceCents;
    if (e.regPriceCents !== null && e.regPriceCents > e.priceCents) onSale = true;
    min = min === null ? e.priceCents : Math.min(min, e.priceCents);
    max = max === null ? e.priceCents : Math.max(max, e.priceCents);
    wasMin = wasMin === null ? regular : Math.min(wasMin, regular);
    wasMax = wasMax === null ? regular : Math.max(wasMax, regular);
  }
  const now = priceRange(min, max);
  if (!onSale || min === null || max === null || wasMin === null || wasMax === null) return { now, was: null, sale: false };
  if (min === max) return { now, was: wasMax === max ? null : formatPrice(wasMax), sale: false };
  return wasMin !== min && wasMax !== max ? { now, was: priceRange(wasMin, wasMax), sale: false } : { now, was: null, sale: true };
}

/** One size's price: `$40`, or null with none; `was` its regular price when it is on sale. */
export function entryPrices(entry: CatalogEntry): { now: string | null; was: string | null } {
  if (entry.priceCents === null) return { now: null, was: null };
  const onSale = entry.regPriceCents !== null && entry.regPriceCents > entry.priceCents;
  return { now: formatPrice(entry.priceCents), was: onSale && entry.regPriceCents !== null ? formatPrice(entry.regPriceCents) : null };
}

// ── Finish ────────────────────────────────────────────────────────

/** A finish as it is read out and shown: `dark-walnut` is `dark walnut`. */
export { finishName } from './productEdit';

/** A finish at the start of a line (`Dark walnut`, `Black`): `finishName` with its first letter in capitals. */
export function finishLabel(finish: string): string {
  const name = finishName(finish);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Whether a search names a finish: a word of the search begins a word of the finish
 * (`wal` and `walnut` name `dark-walnut`). A one-letter word must be the whole word, so a
 * stray letter picks nothing.
 */
export function searchNamesFinish(finish: string, search: string): boolean {
  const words = finishKey(finish).split(/[\s/&]+/).filter(Boolean);
  const asked = search.toLowerCase().split(/\s+/).filter(Boolean);
  return asked.some((a) => words.some((w) => (a.length > 1 ? w.startsWith(a) : w === a)));
}

/**
 * Which of a product's finishes a tile shows first: the shopper's own choice on it, if it is
 * still there; else one the search names; else one in a ticked colour family; else one in a
 * family the wall already has; else the first. Returns its index.
 */
export function defaultFinish(
  finishes: readonly { readonly finish: string; readonly families: readonly ColorFamily[] }[],
  context: { readonly search: string; readonly families: readonly ColorFamily[]; readonly wallFamilies: ReadonlySet<ColorFamily>; readonly chosen?: string },
): number {
  const pick = (test: (f: { readonly finish: string; readonly families: readonly ColorFamily[] }) => boolean): number => finishes.findIndex(test);
  const order = [
    (f: { readonly finish: string }) => context.chosen !== undefined && finishKey(f.finish) === finishKey(context.chosen),
    (f: { readonly finish: string }) => searchNamesFinish(f.finish, context.search),
    (f: { readonly families: readonly ColorFamily[] }) => f.families.some((c) => context.families.includes(c)),
    (f: { readonly families: readonly ColorFamily[] }) => f.families.some((c) => context.wallFamilies.has(c)),
  ];
  for (const test of order) {
    const i = pick(test);
    if (i >= 0) return i;
  }
  return 0;
}

// ── Filters ───────────────────────────────────────────────────────

/** A minimum price above the maximum: the two limits cannot both hold, so neither is used. */
export function priceLimitsCross(filter: CatalogFilter): boolean {
  return filter.minPriceCents !== null && filter.maxPriceCents !== null && filter.minPriceCents > filter.maxPriceCents;
}

/**
 * The filter as it is applied: a minimum of $0 is no limit, and limits that cross (min above
 * max) are left out rather than leaving nothing. The picker lists, and the fill draws from,
 * this; the filter as typed stays in the boxes.
 */
export function effectiveFilter(filter: CatalogFilter): CatalogFilter {
  if (priceLimitsCross(filter)) return { ...filter, minPriceCents: null, maxPriceCents: null };
  if (filter.minPriceCents === 0) return { ...filter, minPriceCents: null };
  return filter;
}

/**
 * How many filters are in force (`effectiveFilter`), counting each ticked retailer, finish
 * and size once, and an art size, a price limit (either end or both), "on sale" and a shape
 * once each. The search is not a filter: it has its own box.
 */
export function activeFilterCount(typed: CatalogFilter): number {
  const filter = effectiveFilter(typed);
  return (
    filter.retailers.length +
    filter.families.length +
    filter.sizeClasses.length +
    (filter.artSize !== null ? 1 : 0) +
    (filter.minPriceCents !== null || filter.maxPriceCents !== null ? 1 : 0) +
    (filter.onSale ? 1 : 0) +
    (filter.shape !== 'any' ? 1 : 0)
  );
}

/** Every filter off, the search kept. */
export function clearedFilters(filter: CatalogFilter): CatalogFilter {
  return { ...EMPTY_FILTER, text: filter.text };
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * How many products the list shows, and how many filters it is under: `235 products`,
 * `16 products, 2 filters`, `No products match`. The search is not repeated: it is in its box.
 */
export function countLine(filter: CatalogFilter, productCount: number): string {
  if (productCount === 0) return 'No products match';
  const on = activeFilterCount(filter);
  return on === 0 ? plural(productCount, 'product') : `${plural(productCount, 'product')}, ${plural(on, 'filter')}`;
}

// ── Arrow keys ────────────────────────────────────────────────────

/** A chip's place in the list: which tile, and which chip of it. */
export interface ChipAt {
  readonly tile: number;
  readonly chip: number;
}

export type ChipKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';

export const CHIP_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

/** Where a cell's middle is across its tile: its own `x` when it has one (in pixels, so a row of finish swatches and a row of chips compare), else its column. */
const centre = (c: ChipCell): number => c.x ?? c.col + (c.span - 1) / 2;

/** The chip in `row` whose centre is nearest `target`, the first of a tie. */
function nearestInRow(cells: readonly ChipCell[], row: number, target: number): number {
  let best = -1;
  let gap = Infinity;
  cells.forEach((c, i) => {
    if (c.row !== row) return;
    const d = Math.abs(centre(c) - target);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return Math.max(0, best);
}

/**
 * Where a key moves from `at`: Left and Right along the tile's chips, stopping at its ends; Up
 * and Down to the nearest chip in the row above or below, into the tile before or after past
 * its first or last row; Home and End to the list's first and last chip; Page Up and Page Down
 * a `page` of pixels up or down the list (at least a tile), to the nearest chip in that tile's
 * first row. `tiles` holds each tile's chip cells, `offsets` where each tile starts.
 */
export function chipMove(
  tiles: readonly { readonly cells: readonly ChipCell[]; readonly rows: number }[],
  offsets: readonly number[],
  at: ChipAt,
  key: ChipKey,
  page: number,
): ChipAt {
  const last = tiles.length - 1;
  const tile = tiles[at.tile];
  if (tile === undefined || last < 0) return at;
  const cell = tile.cells[at.chip];
  if (cell === undefined) return at;
  const target = centre(cell);
  const firstRowOf = (t: number): ChipAt => ({ tile: t, chip: nearestInRow(tiles[t]?.cells ?? [], 0, target) });
  switch (key) {
    case 'ArrowLeft':
      return { tile: at.tile, chip: Math.max(0, at.chip - 1) };
    case 'ArrowRight':
      return { tile: at.tile, chip: Math.min(tile.cells.length - 1, at.chip + 1) };
    case 'ArrowUp': {
      if (cell.row > 0) return { tile: at.tile, chip: nearestInRow(tile.cells, cell.row - 1, target) };
      if (at.tile === 0) return at;
      const above = tiles[at.tile - 1];
      return { tile: at.tile - 1, chip: nearestInRow(above?.cells ?? [], (above?.rows ?? 1) - 1, target) };
    }
    case 'ArrowDown': {
      if (cell.row < tile.rows - 1) return { tile: at.tile, chip: nearestInRow(tile.cells, cell.row + 1, target) };
      return at.tile === last ? at : firstRowOf(at.tile + 1);
    }
    case 'Home':
      return { tile: 0, chip: 0 };
    case 'End':
      return { tile: last, chip: Math.max(0, (tiles[last]?.cells.length ?? 1) - 1) };
    case 'PageDown': {
      if (at.tile === last) return { tile: last, chip: at.chip };
      const y = (offsets[at.tile] ?? 0) + page;
      let t = at.tile + 1;
      while (t < last && (offsets[t + 1] ?? Infinity) <= y) t += 1;
      return firstRowOf(t);
    }
    case 'PageUp': {
      if (at.tile === 0) return { tile: 0, chip: at.chip };
      const y = (offsets[at.tile] ?? 0) - page;
      let t = at.tile - 1;
      while (t > 0 && (offsets[t] ?? 0) > y) t -= 1;
      return firstRowOf(t);
    }
  }
}
