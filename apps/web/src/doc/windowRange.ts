/**
 * The arithmetic of a windowed list: where each row starts, which rows meet the part of the
 * scroller in view (and a margin round it), how a product tile's size chips fall into a grid,
 * how many lines its text takes, and so how tall it is. Only the rows near the view are
 * rendered. Pure TS; lengths are CSS pixels.
 */

/** A product tile's padding (8px top and bottom), the gap over its chips (6px) and its rule (1px), less the gap under the last chip row. */
export const TILE_CHROME_PX = 19;
/** One line of a tile's text: the name (one or two lines), the retailer and finish, the price when it has a line of its own. */
export const TEXT_LINE_PX = 16;
/** One row of size chips: a 24px chip and the 4px under it. */
export const CHIP_ROW_PX = 28;
/** One row of finish swatches: 4px over it (or between rows) and a 24px swatch. */
export const SWATCH_ROW_PX = 28;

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

/** The first index in `[from, to)` whose value `pass`es, in a list where every later value passes too; `to` when none does. */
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
 * The rows `[start, end)` that meet `[scrollTop - overscan, scrollTop + viewport + overscan)`
 * of the scroller, for a list that starts `listTop` pixels down the scroller's content.
 * A row that only touches the band at an edge is not in it. Scrolled past either end, or
 * with no rows, it is empty (`start === end`).
 */
export function windowRange(
  offsets: readonly number[],
  scrollTop: number,
  viewport: number,
  overscan: number,
  listTop = 0,
): { start: number; end: number } {
  const rows = offsets.length - 1;
  const top = scrollTop - listTop - overscan;
  const bottom = scrollTop - listTop + viewport + overscan;
  // Row i spans [offsets[i], offsets[i + 1]): the first to end below `top`, and the first to start at or past `bottom`.
  const start = firstPassing(offsets, 1, rows + 1, (end) => end > top) - 1;
  const end = firstPassing(offsets, 0, rows, (begin) => begin >= bottom);
  return { start, end: Math.max(start, end) };
}

/** Where a chip sits in its tile's grid: its row, its first column and how many columns it spans. */
export interface ChipCell {
  readonly row: number;
  readonly col: number;
  readonly span: number;
  /** Where its middle is across the tile, in pixels, when rows of different cells are compared (finish swatches over chips). */
  readonly x?: number;
}

/**
 * How chips fall into a grid `columns` wide, in order, as CSS grid places them: a chip
 * spanning more columns than are left on the row starts the next row, and nothing goes back
 * to fill the gap. A span is at least 1 and at most `columns` (and `columns` at least 1).
 */
export function chipGrid(spans: readonly number[], columns: number): { cells: ChipCell[]; rows: number } {
  const cols = Math.max(1, columns);
  const cells: ChipCell[] = [];
  let row = 0;
  let col = 0;
  for (const want of spans) {
    const span = Math.min(cols, Math.max(1, want));
    if (col + span > cols) {
      row += 1;
      col = 0;
    }
    cells.push({ row, col, span });
    col += span;
  }
  return { cells, rows: spans.length === 0 ? 0 : row + 1 };
}

/** How a tile's text is laid out, from how wide each part is set and how wide the text column is. */
export interface TileText {
  readonly nameLines: 1 | 2;
  readonly metaLines: 1 | 2;
  /** The price sits at the right of a one-line name; otherwise it has a line of its own. */
  readonly priceBesideName: boolean;
  readonly lines: number;
}

/**
 * The name takes one line if it fits, else two (and is cut after two). The price goes at the
 * right of the name only when both fit on one line, so the price never makes the name wrap or
 * cut; else it has its own line. The retailer and finish line takes the full width, and a
 * second line if it needs one.
 */
export function tileText(widths: { readonly name: number; readonly meta: number; readonly price: number }, column: number, gap: number): TileText {
  const priceBesideName = widths.name + gap + widths.price <= column;
  const nameLines = widths.name <= column ? 1 : 2;
  const metaLines = widths.meta <= column ? 1 : 2;
  return { nameLines, metaLines, priceBesideName, lines: nameLines + metaLines + (priceBesideName ? 0 : 1) };
}

/** A product tile's height: its chrome, its lines of text, its rows of finish swatches (none for one finish) and its rows of chips. */
export function tileHeight(textLines: number, chipRows: number, swatchRows = 0): number {
  return TILE_CHROME_PX + textLines * TEXT_LINE_PX + swatchRows * SWATCH_ROW_PX + chipRows * CHIP_ROW_PX;
}
