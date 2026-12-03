/**
 * The frame picker's rules, apart from how it is drawn: what a size chip says, which sizes of
 * a product are distinct frames, how a price reads, the sentence that counts what is shown,
 * how many filters are on, and where the arrow keys go among the chips. Pure TS: no React
 * and no catalogue data (entries come in as arguments). Lengths are sixteenths of an inch,
 * prices whole cents.
 */
import { EMPTY_FILTER, FINISH_FAMILY_NAMES, formatPrice, sizeKey, type CatalogEntry, type CatalogFilter } from './catalog';
import type { Orientation } from './framing';
import type { ChipCell } from './windowRange';

// ── Chips ─────────────────────────────────────────────────────────

/** A size as the retailer writes it, `8x10`, `8¼x11¾`, read the app's way, `8 × 10`, and turned for landscape (`10 × 8`). A square, or a label that is not two sizes, stays as it is. */
export function chipLabel(sizeLabel: string, orientation: Orientation): string {
  const match = /^\s*([\d.]+[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞])\s*[x×]\s*([\d.]+[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞])\s*$/i.exec(sizeLabel);
  if (match === null) return sizeLabel.trim();
  const [a = '', b = ''] = [match[1], match[2]];
  const value = (s: string): number => {
    const frac: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
    const last = s.slice(-1);
    const f = frac[last];
    return f === undefined ? Number(s) : (s.length > 1 ? Number(s.slice(0, -1)) : 0) + f;
  };
  const [short, long] = value(a) <= value(b) ? [a, b] : [b, a];
  return orientation === 'portrait' ? `${short} × ${long}` : `${long} × ${short}`;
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
 * What a product costs as the tile shows it: the range of what it sells for now, and, when
 * any of its sizes is on sale, the range it was (each size at its regular price, or its price
 * if not on sale) to be struck through. `now` is null with no price.
 */
export function productPrices(entries: readonly CatalogEntry[]): { now: string | null; was: string | null } {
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
  const was = onSale ? priceRange(wasMin, wasMax) : null;
  return { now, was: was === now ? null : was };
}

/** One size's price: `$40`, or null with none; `was` its regular price when it is on sale. */
export function entryPrices(entry: CatalogEntry): { now: string | null; was: string | null } {
  if (entry.priceCents === null) return { now: null, was: null };
  const onSale = entry.regPriceCents !== null && entry.regPriceCents > entry.priceCents;
  return { now: formatPrice(entry.priceCents), was: onSale && entry.regPriceCents !== null ? formatPrice(entry.regPriceCents) : null };
}

// ── Finish ────────────────────────────────────────────────────────

/**
 * The finish as a tile shows it. A list of the finishes it comes in (`black, gray, white,
 * natural, dark-walnut`) shows its first and how many more (`black +4`); `full` is the list.
 * One finish, two-tone ones too (`Black/Brass`), shows whole.
 */
export function finishShown(finish: string): { shown: string; full: string } {
  const full = finish.trim();
  const parts = full.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 ? { shown: `${parts[0]} +${parts.length - 1}`, full } : { shown: full, full };
}

// ── Filters ───────────────────────────────────────────────────────

/**
 * How many filters are on, counting each ticked retailer, finish and size once, and an art
 * size, a price limit (either end or both), "on sale" and a shape once each. The search is
 * not a filter: it has its own box.
 */
export function activeFilterCount(filter: CatalogFilter): number {
  return (
    filter.retailers.length +
    filter.families.length +
    filter.sizeBands.length +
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
 * What the list shows, as the start of a sentence, and the search to quote after it (the UI
 * may cut the quote short): `235 products`; `60 products in black` (one or two finishes and
 * nothing else); `12 products with 3 filters`; then ` matching “…”` for a search.
 */
export function countSentence(filter: CatalogFilter, productCount: number): { lead: string; search: string | null } {
  const on = activeFilterCount(filter);
  const families = filter.families.length;
  let lead = plural(productCount, 'product');
  if (on > 0 && on === families && families <= 2) lead += ` in ${filter.families.map((f) => FINISH_FAMILY_NAMES[f].toLowerCase()).join(' or ')}`;
  else if (on > 0) lead += ` with ${plural(on, 'filter')}`;
  const text = filter.text.trim();
  return { lead, search: text === '' ? null : text };
}

// ── Arrow keys ────────────────────────────────────────────────────

/** A chip's place in the list: which tile, and which chip of it. */
export interface ChipAt {
  readonly tile: number;
  readonly chip: number;
}

export type ChipKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';

export const CHIP_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

const centre = (c: ChipCell): number => c.col + (c.span - 1) / 2;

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
