/**
 * The arithmetic of a windowed list: where each row starts, which rows meet the part of the
 * list scrolled into view (and a margin round it), and how tall a product tile is. Only
 * those rows are rendered; spacers stand in for the rest. Pure TS; lengths are CSS pixels.
 */

/** A product tile with no size chips: its padding, its picture and its two or three lines of text. */
export const TILE_BASE_PX = 72;
/** One row of size chips: a 24px chip and the 4px under it. */
export const CHIP_ROW_PX = 28;

/** Where each row starts and, last, where the list ends: running totals of `heights`, from 0, one longer than it. */
export function tileOffsets(heights: readonly number[]): number[] {
  const offsets = [0];
  let total = 0;
  for (const h of heights) {
    total += h;
    offsets.push(total);
  }
  return offsets;
}

/** The first index whose value `pass`es, in a list where every later value passes too; `length` when none does. */
function firstPassing(values: readonly number[], from: number, to: number, pass: (value: number) => boolean): number {
  let lo = from;
  let hi = to;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pass(values[mid] ?? 0)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * The rows `[start, end)` that meet `[scrollTop - overscan, scrollTop + viewport + overscan)`.
 * A row that only touches the band at an edge is not in it. Scrolled past either end, or
 * with no rows, it is empty (`start === end`).
 */
export function windowRange(offsets: readonly number[], scrollTop: number, viewport: number, overscan: number): { start: number; end: number } {
  const rows = offsets.length - 1;
  const top = scrollTop - overscan;
  const bottom = scrollTop + viewport + overscan;
  // Row i spans [offsets[i], offsets[i + 1]): the first to end below `top`, and the first to start at or past `bottom`.
  const start = firstPassing(offsets, 1, rows + 1, (end) => end > top) - 1;
  const end = firstPassing(offsets, 0, rows, (begin) => begin >= bottom);
  return { start, end: Math.max(start, end) };
}

/** A product tile's height: the tile itself and a row of chips for every `chipsPerRow` sizes (at least one to a row). */
export function productTileHeight(sizeCount: number, chipsPerRow: number): number {
  return TILE_BASE_PX + Math.ceil(sizeCount / Math.max(1, chipsPerRow)) * CHIP_ROW_PX;
}
