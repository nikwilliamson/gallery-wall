/**
 * Mosaic bands: a panel is tiled as columns (or rows) whose cross sides are menu sides, each column a
 * stack of menu lengths that closes to the panel's length with the gaps between.
 *
 * A stack of cells c1..cn measures Σc + gap × (n − 1). It closes to a target when it measures exactly
 * the target, or falls short by no more than the stretch the gaps may absorb: STRETCH_MAX per gap,
 * so a single cell (no gap) closes only exactly. Which lengths a set of cells can measure is a 1D
 * dynamic programme; this module keeps, per length, the most cells a stack of that length can hold,
 * since more cells mean more gaps to stretch.
 */
import type { MenuSize } from './types';

/**
 * The other side of every menu size with a side exactly `side`, ascending and unique. `along` says which
 * side `side` is: 'width' (a column of cells that wide; the result is their heights) or 'height' (a row
 * of cells that tall; the result is their widths). As listed a size is `w` wide and `h` tall; it is read
 * turned (`h` wide, `w` tall) only when it is turnable.
 */
export function sideOptions(menu: readonly MenuSize[], side: number, along: 'width' | 'height' = 'width'): number[] {
  const out = new Set<number>();
  for (const s of menu) {
    const [mine, other] = along === 'width' ? [s.w, s.h] : [s.h, s.w];
    if (mine === side) out.add(other);
    if (s.turnable && other === side) out.add(mine);
  }
  return [...out].sort((a, b) => a - b);
}

/** Positive cell lengths, ascending and unique. */
const cellsOf = (lengths: readonly number[]): number[] => [...new Set(lengths)].filter((c) => c > 0).sort((a, b) => a - b);

/** t[L] = the most cells in a stack measuring exactly L (0 when none does), 0 <= L <= limit. `cells` ascending. */
function cellTable(cells: readonly number[], gap: number, limit: number): Uint16Array {
  const t = new Uint16Array(Math.max(0, limit) + 1);
  for (let L = 1; L <= limit; L++) {
    let best = 0;
    for (const c of cells) {
      if (c > L) break;
      if (c === L) best = Math.max(best, 1);
      const rest = L - gap - c;
      if (rest > 0 && t[rest]! > 0) best = Math.max(best, t[rest]! + 1);
    }
    t[L] = best;
  }
  return t;
}

/** r[L] = 1 when some stack of at least one cell from `lengths` measures exactly L (cells plus gaps between), 0 <= L <= limit. */
export function reachable(lengths: readonly number[], gap: number, limit: number): Uint8Array {
  return Uint8Array.from(cellTable(cellsOf(lengths), gap, limit), (n) => (n > 0 ? 1 : 0));
}

/** `closeStack`'s table for `lengths`, good for every target up to `limit`: pass it when the same lengths close many targets. */
export const stackTable = (lengths: readonly number[], gap: number, limit: number): Uint16Array => cellTable(cellsOf(lengths), gap, limit);

/** Whether a stack measuring L with at most `n` cells closes to `target`. */
const closes = (L: number, n: number, target: number, stretchMax: number): boolean =>
  n > 0 && (L === target || (n >= 2 && target - L <= stretchMax * (n - 1)));

export interface Stack {
  readonly cells: readonly number[];
  /** Σ cells + gap × (cells − 1). */
  readonly length: number;
}

/**
 * A stack of cells from `lengths` that closes to `target`: it measures at most `target`, and
 * target − length <= stretchMax × (cells − 1); a single cell only when it measures `target` exactly.
 * The longest such length is chosen (least stretch). The cells are picked from the start: at each
 * step `pick` is given the cells (ascending) that still leave a stack able to close, and returns one
 * of them. Null when nothing closes. `table`: `stackTable` of the same lengths and gap, reaching `target` or further.
 * `skip`: pass over that many of the longest closing lengths (more stretch, other cells).
 */
export function closeStack(
  lengths: readonly number[],
  gap: number,
  target: number,
  stretchMax: number,
  pick: (options: readonly number[]) => number,
  table?: Uint16Array,
  skip = 0,
): Stack | null {
  const cells = cellsOf(lengths);
  const t = table ?? cellTable(cells, gap, target);
  let L = target;
  for (let left = skip; ; left--, L--) {
    while (L > 0 && !closes(L, t[L]!, target, stretchMax)) L--;
    if (L <= 0) return null;
    if (left === 0) break;
  }
  // The fewest cells that still close: the stretch per gap is at most stretchMax.
  let need = L === target ? 1 : Math.ceil((target - L) / stretchMax) + 1;
  const out: number[] = [];
  let rest = L;
  while (rest > 0) {
    const options = cells.filter((c) => (c === rest && need <= 1) || (rest - gap - c > 0 && t[rest - gap - c]! >= Math.max(need - 1, 1)));
    const c = pick(options);
    out.push(c);
    rest = c === rest ? 0 : rest - gap - c;
    need--;
  }
  return { cells: out, length: L };
}

/** c[L] = 1 when a stack of cells from `lengths` closes to L (as closeStack would find one), 0 <= L <= max. */
export function closable(lengths: readonly number[], gap: number, max: number, stretchMax: number): Uint8Array {
  const limit = Math.max(0, max);
  const t = cellTable(cellsOf(lengths), gap, limit);
  const c = new Uint8Array(limit + 1);
  // A stack of L' with n cells covers [L', L' + stretchMax × (n − 1)]; sweep up keeping the furthest cover.
  let cover = 0;
  for (let L = 1; L <= limit; L++) {
    const n = t[L]!;
    if (n >= 2) cover = Math.max(cover, L + stretchMax * (n - 1));
    if (n > 0 || cover >= L) c[L] = 1;
  }
  return c;
}

/** The longest L <= max that every column (a set of cell lengths) can close, as closeStack would; null when there is none. */
export function commonLength(columns: readonly (readonly number[])[], gap: number, max: number, stretchMax: number): number | null {
  const ok = new Uint8Array(Math.max(0, max) + 1).fill(1);
  for (const column of columns) {
    const c = closable(column, gap, max, stretchMax);
    for (let L = 1; L < ok.length; L++) if (c[L] === 0) ok[L] = 0;
  }
  for (let L = ok.length - 1; L > 0; L--) if (ok[L] === 1) return L;
  return null;
}

/** ⌈a / q⌉ × q, for integers. */
const up = (a: number, q: number): number => Math.ceil(a / q) * q;
/** ⌊a / q⌋ × q, for integers. */
const down = (a: number, q: number): number => Math.floor(a / q) * q;

/**
 * Start positions of `cells` stacked from `start` over `target`. The extra length
 * (target − Σcells − gap × (n − 1)) is spread evenly over the gaps, each start rounded up to the
 * quantum grid; no gap is less than `gap` and the last cell ends at or before start + target.
 * Empty when the cells cannot sit on the grid inside that length (odd sizes with too little extra).
 */
export function layoutStack(cells: readonly number[], start: number, target: number, gap: number, quantum: number): number[] {
  const n = cells.length;
  if (n === 0) return [];
  const end = start + target;
  // The latest each start may be and still leave room for the cells after it.
  const latest: number[] = new Array<number>(n);
  latest[n - 1] = down(end - cells[n - 1]!, quantum);
  for (let k = n - 2; k >= 0; k--) latest[k] = down(latest[k + 1]! - gap - cells[k]!, quantum);
  const extra = target - cells.reduce((s, c) => s + c, 0) - gap * (n - 1);
  const out: number[] = [];
  let before = 0;
  for (let k = 0; k < n; k++) {
    // The even spread, in whole numbers: start + Σc(<k) + k × (gap + extra / (n − 1)), rounded up.
    const even = n === 1 ? up(start, quantum) : up((start + before) * (n - 1) + k * (gap * (n - 1) + extra), quantum * (n - 1)) / (n - 1);
    const earliest = k === 0 ? up(start, quantum) : up(out[k - 1]! + cells[k - 1]! + gap, quantum);
    const p = Math.min(latest[k]!, Math.max(earliest, even));
    if (p < earliest) return [];
    out.push(p);
    before += cells[k]!;
  }
  return out;
}
