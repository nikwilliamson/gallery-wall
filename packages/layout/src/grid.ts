/**
 * Grid layout mode (PLAN A-17, A-21).
 *
 * The algorithm, in the order it runs:
 *
 * 1. Cells. Every cell is (largest item width) x (largest item height). The
 *    column pitch is cellW + gapX and the row pitch is cellH + gapY, each
 *    rounded UP to the quantum so that every cell corner lands on a quantum
 *    multiple (when cell + gap is already a multiple, which is the normal case,
 *    the pitch is exactly cell + gap). gapX/gapY default to `opts.gap`.
 *    Rounding up means the real gap is never smaller than the one asked for.
 *
 * 2. Block. A grid of cols x rows cells is a "block" of size
 *    ((cols-1)*pitchX + cellW) x ((rows-1)*pitchY + cellH). It is centered
 *    horizontally in the zone and vertically on `opts.anchorY` (default: the
 *    zone's vertical center), rounded to the quantum, then clamped so the whole
 *    block is inside the zone. If the clamp moved it off a given anchorY the
 *    result carries an `off-centerline` warning. A block "fits" when it can sit
 *    inside the zone with its corner on a quantum multiple.
 *
 * 3. Usable cells. A cell is unusable when the full cell rect is closer than
 *    `clearance` to any obstacle (the same `separation` rule the validator
 *    uses). Items are never placed in unusable cells.
 *
 * 4. Candidates. For each cols in 1..N the candidate is the smallest rows
 *    (starting at ceil(N/cols), growing while the block still fits) whose block
 *    has at least N usable cells. Items fill usable cells in input order,
 *    reading order: top row first, left to right.
 *
 * 5. Choice. The best candidate is picked by, in order:
 *      (1) fewest unusable cells skipped before the last item's cell,
 *      (2) "well-shaped" candidates before the rest: the block's aspect ratio
 *          is within a factor of 2 of the zone's, i.e.
 *          1/2 <= (blockW/blockH) / (zoneW/zoneH) <= 2,
 *      (3) fewer empty cells in the row holding the last item, so a full grid
 *          beats a ragged one of slightly better shape,
 *      (4) smallest aspect error |ln((blockW/blockH) / (zoneW/zoneH))|,
 *      (5) fewer rows,
 *      (6) fewer columns (the enumeration order; only reachable on exact ties).
 *    Both aspect tests are exact: cross-multiplied integers (BigInt), no floats.
 *
 * 6. Placement. Each item is centered in its cell, with the offset rounded down
 *    to the quantum, so it stays inside the cell and every cell-level guarantee
 *    (zone, gap, clearance) carries over to the item. When no cell was skipped
 *    and the last row is not full, that row is shifted right to center it in
 *    the block (rounded down to the quantum); if a shifted cell would come
 *    within clearance of an obstacle the row is left unshifted instead.
 *    Skipping any cell adds one `cells-skipped` warning.
 *
 * 7. Failure. If no candidate exists the result is `ok: false` and nothing is
 *    placed. The reason is 'overflow' when no block of N cells fits the zone,
 *    and 'blocked' when one does but obstacles leave too few usable cells in
 *    every candidate (overflow is then 0/0). Overflow is measured on the block for N cells (ignoring obstacles)
 *    that needs the least extra zone area: overflowW/H is how far that block
 *    exceeds the usable zone extent on each axis. When some block for N cells
 *    fits geometrically but obstacles leave too few usable cells in every
 *    candidate, overflow is therefore 0/0 and `unplaced` carries the signal.
 *    `unplaced` is the items left over, in input order, after filling the
 *    largest grid that fits the zone (at most N x N cells); if not even one
 *    cell fits, that is every item. `gapThatFits` is the largest quantum
 *    multiple g with 0 <= g < opts.gap for which this same algorithm succeeds
 *    with g on both axes, found by re-running from the top down.
 *
 * 8. Clear-region fallback. Steps 1-6 are the first choice. It is returned as it is unless it
 *    fails, or more than MAX_BLOCKED_SHARE of its block's cells are blocked by obstacles (a block
 *    stretched across a door or a TV to reach enough free cells), or it has a poor shape (step 9).
 *    Then every rows x cols block is
 *    also tried inside each clear region of the zone (regions.ts): centered in the region
 *    horizontally and as near `anchorY` as the region allows vertically. Inside a clear region no
 *    cell is blocked. The first choice and the region candidates are ranked by:
 *      (1) no skipped cells before any skipped cells,
 *      (2) distance of the center of the cells that hold items from (zone center x, `anchorY`), each axis divided by
 *          the zone's size on that axis (exact: squared and cross-multiplied, BigInt),
 *      (3) the higher of two equally distant blocks (above a TV rather than below it),
 *      (4) the ranking of step 5, aspect measured against the zone.
 *    Ties keep the first choice, then the larger region, then fewer columns. A block that ends up
 *    off `anchorY` vertically carries an `off-centerline` warning with the distance.
 *    A failure therefore means that no block of N cells fits unbroken in any clear region either;
 *    it carries `largestClear` and `needed` (the N-cell block that needs the least area beyond
 *    the zone, as in step 7, and of those the smallest). `gapThatFits` counts a gap that works in some region.
 *
 * 9. Shape before position. A first choice can fit with nothing skipped, dead on the centerline,
 *    and still be what nobody would hang: six frames in one column 70" tall, squeezed between a
 *    door and a window, when a 3 x 2 block fits in clear space a foot to one side. So a candidate
 *    of poor shape loses to one of good shape, wherever on the wall that one is. A candidate has
 *    a GOOD shape when all of these hold:
 *      - no cell was skipped;
 *      - it is "well-shaped" as in step 5 (2), measured against the zone, taking the block as the
 *        columns and rows its items span (a block padded with rows to reach past an obstacle is
 *        judged by the cells it uses);
 *      - it is not a single line of three or more pieces, where a line is one column, or one row
 *        that is taller than it is wide. This last test only applies when some candidate with
 *        two or more rows AND two or more columns, and nothing skipped, fits somewhere: a column
 *        is what a narrow wall gets when nothing else fits. One row that is at least as wide as
 *        it is tall is never a line in this sense: a horizontal row of a few frames is a choice.
 *    A first choice that is well-shaped and not such a line is kept exactly as in step 8, skipped
 *    cells or not: only a poor shape sends the search on. Otherwise the region candidates
 *    are gathered as in step 8, and if any candidate (the first choice or a region's) has a good
 *    shape, the best of those by step 8's ranking is returned, even off the centerline or in
 *    another clear region (it then carries `off-centerline`, as in step 8). If none has, the
 *    result is exactly what steps 1-8 give: nothing here applies.
 *
 * The validator checks items against `opts.gap` only. If gapX or gapY is
 * smaller than `opts.gap`, validate with the smallest of the three.
 *
 * 10. Pool (look/grid.ts `pooledGrid`). Steps 1-9 are today's layout, and seed 0 always gives it. The same steps
 *     run again on other orders of the pieces (height bands, area, width, seeded shuffles), which fill the same cells
 *     differently; the valid, distinct results are scored (look/score.ts `scoreLook`) and walked after today's. The
 *     result carries `variants`, and `seed mod count` picks the layout. A failure is today's: no other order is tried.
 *
 * 11. Spread (`opts.spread`, look/grid.ts `gridSpread`). The pieces are shared among the zone's clear panels and each
 *     panel gets steps 1-10 on its own (look/search.ts `arrangeSpread`), wrapped in look/swap.ts `withSwaps`. When no
 *     share finds room for every piece, the result is the pool of step 10 for the whole zone, failure and all.
 *
 * Everything is integer math and fully deterministic.
 */
import { rect, separation, sx, type Rect } from '@salon/geometry';
import { gridSpread, pooledGrid } from './look/grid';
import { clearRegions, inchesText, largestClear } from './regions';
import type {
  LayoutFailure,
  LayoutFn,
  LayoutItem,
  LayoutOptions,
  LayoutResult,
  LayoutWarning,
  Obstacle,
  Placement,
} from './types';

const DEFAULT_QUANTUM = 2;

/** A first-choice block with more than this share of its cells blocked (a quarter) is compared with clear regions. */
export const MAX_BLOCKED_SHARE = { num: 1, den: 4 } as const;

/** Largest multiple of q that is <= n. The `+ 0` turns -0 into 0. */
const floorQ = (n: number, q: number): number => Math.floor(n / q) * q + 0;
/** Smallest multiple of q that is >= n. */
const ceilQ = (n: number, q: number): number => Math.ceil(n / q) * q + 0;
/** The multiple of q nearest to n2 / 2 (ties go up). Takes the doubled value so halves stay integers. */
const roundHalfQ = (n2: number, q: number): number => Math.floor((n2 + q) / (2 * q)) * q + 0;

/** Everything about one run that doesn't depend on the rows x cols choice. */
interface Frame {
  readonly n: number;
  readonly q: number;
  readonly zone: Rect;
  readonly obstacles: readonly Obstacle[];
  readonly cellW: number;
  readonly cellH: number;
  readonly pitchX: number;
  readonly pitchY: number;
  /** Lowest quantum-aligned corner inside the zone. */
  readonly minX: number;
  readonly minY: number;
  /** Zone extent available to a block whose corner is quantum-aligned. */
  readonly availW: number;
  readonly availH: number;
  /** Twice the y the block should be centered on. */
  readonly anchorY2: number;
  readonly anchorGiven: boolean;
}

interface Candidate {
  readonly cols: number;
  readonly rows: number;
  readonly originX: number;
  readonly originY: number;
  readonly offCenter: boolean;
  /** Cell index (reading order) for each item, in input order. */
  readonly slots: readonly number[];
  readonly skipped: number;
  readonly lastRowEmpty: number;
  /** Cells of the block that an obstacle makes unusable, used or not. */
  readonly blocked: number;
  /** Twice the center of the cells that hold items (their bounding box), which is the block's unless rows were added to get past obstacles. */
  readonly usedCenterX2: number;
  readonly usedCenterY2: number;
  /** How many columns and rows the cells that hold items span: the block's, unless rows were added to get past obstacles. */
  readonly usedCols: number;
  readonly usedRows: number;
}

const blockW = (f: Frame, cols: number): number => (cols - 1) * f.pitchX + f.cellW;
const blockH = (f: Frame, rows: number): number => (rows - 1) * f.pitchY + f.cellH;

/** Most columns (or rows) of cells that fit in `avail`, capped at n. */
function maxCount(avail: number, cell: number, pitch: number, n: number): number {
  if (avail < cell) return 0;
  return pitch > 0 ? Math.min(n, Math.floor((avail - cell) / pitch) + 1) : n;
}

/** r = (w*zoneH)/(h*zoneW) as an exact fraction, flipped so that hi >= lo: max(r, 1/r) = hi/lo. */
function aspectParts(f: Frame, w: number, h: number): [bigint, bigint] {
  const num = BigInt(w) * BigInt(f.zone.h);
  const den = BigInt(h) * BigInt(f.zone.w);
  return num > den ? [num, den] : [den, num];
}

/**
 * Sign of aspectError(a) - aspectError(b), exactly. With r = (bw*zoneH)/(bh*zoneW),
 * the error |ln r| orders the same as max(r, 1/r) = hi/lo, and two such
 * fractions compare by cross-multiplication.
 */
function compareAspect(f: Frame, aw: number, ah: number, bw: number, bh: number): number {
  const [aHi, aLo] = aspectParts(f, aw, ah);
  const [bHi, bLo] = aspectParts(f, bw, bh);
  const l = aHi * bLo;
  const r = bHi * aLo;
  return l < r ? -1 : l > r ? 1 : 0;
}

/** True when the block's aspect ratio is within a factor of 2 of the zone's: hi/lo <= 2. */
function wellShaped(f: Frame, w: number, h: number): boolean {
  const [hi, lo] = aspectParts(f, w, h);
  return hi <= 2n * lo;
}

function cellUsable(f: Frame, x: number, y: number): boolean {
  const cell = rect(x, y, f.cellW, f.cellH);
  return f.obstacles.every((o) => separation(cell, o.rect) >= o.clearance);
}

/** Where a fitting cols x rows block sits: centered, quantized, clamped into the zone. */
function blockOrigin(f: Frame, cols: number, rows: number): { x: number; y: number; offCenter: boolean } {
  const bw = blockW(f, cols);
  const bh = blockH(f, rows);
  const maxX = floorQ(f.zone.x + f.zone.w - bw, f.q);
  const maxY = floorQ(f.zone.y + f.zone.h - bh, f.q);
  const idealX = roundHalfQ(2 * f.zone.x + f.zone.w - bw, f.q);
  const idealY = roundHalfQ(f.anchorY2 - bh, f.q);
  const x = Math.min(Math.max(idealX, f.minX), maxX);
  const y = Math.min(Math.max(idealY, f.minY), maxY);
  return { x, y, offCenter: f.anchorGiven && y !== idealY };
}

/** Usability of every cell of a block, in reading order (row 0 is the top row). */
function usableCells(f: Frame, cols: number, rows: number, originX: number, originY: number): boolean[] {
  const cells: boolean[] = [];
  for (let r = 0; r < rows; r++) {
    const y = originY + (rows - 1 - r) * f.pitchY;
    for (let c = 0; c < cols; c++) cells.push(cellUsable(f, originX + c * f.pitchX, y));
  }
  return cells;
}

/** The candidate for a column count: the smallest fitting rows with at least n usable cells, or null. */
function candidateFor(f: Frame, cols: number): Candidate | null {
  if (blockW(f, cols) > f.availW) return null;
  const maxRows = f.pitchY > 0 ? Math.floor((f.availH - f.cellH) / f.pitchY) + 1 : f.n;
  for (let rows = Math.ceil(f.n / cols); rows <= maxRows && blockH(f, rows) <= f.availH; rows++) {
    const origin = blockOrigin(f, cols, rows);
    const usable = usableCells(f, cols, rows, origin.x, origin.y);
    const slots: number[] = [];
    for (let i = 0; i < usable.length && slots.length < f.n; i++) {
      if (usable[i] === true) slots.push(i);
    }
    if (slots.length < f.n) continue;
    const last = slots[f.n - 1] ?? 0;
    const lastRow = Math.floor(last / cols);
    const inLastRow = slots.filter((s) => Math.floor(s / cols) === lastRow).length;
    const firstRow = Math.floor((slots[0] ?? 0) / cols);
    const usedCols = slots.map((s) => s % cols);
    return {
      cols,
      rows,
      originX: origin.x,
      originY: origin.y,
      offCenter: origin.offCenter,
      slots,
      skipped: last + 1 - f.n,
      lastRowEmpty: cols - inLastRow,
      blocked: usable.filter((u) => !u).length,
      usedCenterX2: 2 * origin.x + (Math.min(...usedCols) + Math.max(...usedCols)) * f.pitchX + f.cellW,
      usedCenterY2: 2 * origin.y + (2 * (rows - 1) - firstRow - lastRow) * f.pitchY + f.cellH,
      usedCols: Math.max(...usedCols) - Math.min(...usedCols) + 1,
      usedRows: lastRow - firstRow + 1,
    };
  }
  return null;
}

/** Negative when `a` is the better candidate. */
function compareCandidates(f: Frame, a: Candidate, b: Candidate): number {
  if (a.skipped !== b.skipped) return a.skipped - b.skipped;
  const aw = blockW(f, a.cols);
  const ah = blockH(f, a.rows);
  const bw = blockW(f, b.cols);
  const bh = blockH(f, b.rows);
  const aGood = wellShaped(f, aw, ah);
  if (aGood !== wellShaped(f, bw, bh)) return aGood ? -1 : 1;
  if (a.lastRowEmpty !== b.lastRowEmpty) return a.lastRowEmpty - b.lastRowEmpty;
  const aspect = compareAspect(f, aw, ah, bw, bh);
  if (aspect !== 0) return aspect;
  return a.rows - b.rows;
}

function bestCandidate(f: Frame): Candidate | null {
  let best: Candidate | null = null;
  for (let cols = 1; cols <= f.n; cols++) {
    const c = candidateFor(f, cols);
    if (c !== null && (best === null || compareCandidates(f, c, best) < 0)) best = c;
  }
  return best;
}

/** Rightward shift that centers a partial last row, or 0 when it doesn't apply or would hit an obstacle. */
function lastRowShift(f: Frame, c: Candidate): number {
  if (c.skipped > 0 || c.lastRowEmpty === 0) return 0;
  const shift = floorQ((c.lastRowEmpty * f.pitchX) / 2, f.q);
  if (shift === 0) return 0;
  const lastRow = Math.floor((f.n - 1) / c.cols);
  const y = c.originY + (c.rows - 1 - lastRow) * f.pitchY;
  for (let col = 0; col < c.cols - c.lastRowEmpty; col++) {
    if (!cellUsable(f, c.originX + shift + col * f.pitchX, y)) return 0;
  }
  return shift;
}

function place(f: Frame, items: readonly LayoutItem[], c: Candidate): Placement[] {
  const lastRow = Math.floor((f.n - 1) / c.cols);
  const shift = lastRowShift(f, c);
  return items.map((item, i) => {
    const slot = c.slots[i] ?? 0;
    const row = Math.floor(slot / c.cols);
    const col = slot % c.cols;
    const cellX = c.originX + col * f.pitchX + (row === lastRow ? shift : 0);
    const cellY = c.originY + (c.rows - 1 - row) * f.pitchY;
    return {
      id: item.id,
      x: sx(cellX + floorQ((f.cellW - item.w) / 2, f.q)),
      y: sx(cellY + floorQ((f.cellH - item.h) / 2, f.q)),
    };
  });
}

function makeFrame(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
  gapX: number,
  gapY: number,
  /** Twice the y to center on. Given for a clear region, which centers on the zone's anchor, not its own middle. */
  anchorY2?: number,
): Frame {
  const q = Math.max(1, opts.quantum ?? DEFAULT_QUANTUM);
  const cellW = items.reduce((m, i) => Math.max(m, i.w), 0);
  const cellH = items.reduce((m, i) => Math.max(m, i.h), 0);
  const minX = ceilQ(zone.x, q);
  const minY = ceilQ(zone.y, q);
  return {
    n: items.length,
    q,
    zone,
    obstacles,
    cellW,
    cellH,
    pitchX: ceilQ(cellW + Math.max(0, gapX), q),
    pitchY: ceilQ(cellH + Math.max(0, gapY), q),
    minX,
    minY,
    availW: zone.x + zone.w - minX,
    availH: zone.y + zone.h - minY,
    anchorY2: anchorY2 ?? (opts.anchorY !== undefined ? 2 * opts.anchorY : 2 * zone.y + zone.h),
    anchorGiven: anchorY2 !== undefined || opts.anchorY !== undefined,
  };
}

/**
 * The N-cell block (obstacles ignored) that needs the least area beyond the zone. Ties go to the
 * block nearest the zone's aspect, or with `smallest` to the block of least area first.
 */
function tightestBlock(f: Frame, smallest: boolean): { bw: number; bh: number } {
  const zw = Math.max(0, f.availW);
  const zh = Math.max(0, f.availH);
  let best: { bw: number; bh: number; extra: number } | null = null;
  for (let cols = 1; cols <= f.n; cols++) {
    const bw = blockW(f, cols);
    const bh = blockH(f, Math.ceil(f.n / cols));
    const extra = Math.max(bw, zw) * Math.max(bh, zh) - zw * zh;
    const smaller = smallest && best !== null ? bw * bh - best.bw * best.bh : 0;
    if (
      best === null ||
      extra < best.extra ||
      (extra === best.extra && (smaller < 0 || (smaller === 0 && compareAspect(f, bw, bh, best.bw, best.bh) < 0)))
    ) {
      best = { bw, bh, extra };
    }
  }
  // n >= 1 here, so `best` is always set; the fallback only satisfies the type checker.
  return best ?? { bw: 0, bh: 0 };
}

/** Overflow of the N-cell block (obstacles ignored) that needs the least extra zone area. */
function overflow(f: Frame): { w: number; h: number } {
  const { bw, bh } = tightestBlock(f, false);
  return { w: Math.max(0, bw - f.availW), h: Math.max(0, bh - f.availH) };
}

/** Usable cells in the largest grid that fits the zone (at most n x n cells). */
function capacity(f: Frame): number {
  const cols = maxCount(f.availW, f.cellW, f.pitchX, f.n);
  const rows = maxCount(f.availH, f.cellH, f.pitchY, f.n);
  if (cols === 0 || rows === 0) return 0;
  const origin = blockOrigin(f, cols, rows);
  return usableCells(f, cols, rows, origin.x, origin.y).filter(Boolean).length;
}

/** A candidate with the frame it was built in: the zone's, or a clear region's. */
interface Choice {
  readonly frame: Frame;
  readonly c: Candidate;
}

/** Squared distance of the used cells' center from (zone center x, anchorY), each axis over the zone's size. */
function offCenter(zf: Frame, { c }: Choice): bigint {
  const dx2 = BigInt(c.usedCenterX2 - (2 * zf.zone.x + zf.zone.w));
  const dy2 = BigInt(c.usedCenterY2 - zf.anchorY2);
  const w = BigInt(zf.zone.w);
  const h = BigInt(zf.zone.h);
  return dx2 * dx2 * h * h + dy2 * dy2 * w * w;
}

/** Step 8's ranking. Negative when `a` is the better choice. */
function compareChoices(zf: Frame, a: Choice, b: Choice): number {
  if ((a.c.skipped === 0) !== (b.c.skipped === 0)) return a.c.skipped === 0 ? -1 : 1;
  const da = offCenter(zf, a);
  const db = offCenter(zf, b);
  if (da !== db) return da < db ? -1 : 1;
  // Equally far: above a TV or a sofa rather than below it.
  if (a.c.usedCenterY2 !== b.c.usedCenterY2) return b.c.usedCenterY2 - a.c.usedCenterY2;
  return compareCandidates(zf, a.c, b.c);
}

/** One column of three or more pieces, or one row of them that is taller than it is wide (step 9). */
function isLine(f: Frame, c: Candidate): boolean {
  if (f.n < 3) return false;
  return c.usedCols === 1 || (c.usedRows === 1 && blockW(f, c.usedCols) < blockH(f, c.usedRows));
}

/** Step 5's "well-shaped", of the cells that hold items: a block padded with rows to get past an obstacle is judged by what it uses. */
function usedWellShaped(zf: Frame, { frame, c }: Choice): boolean {
  return wellShaped(zf, blockW(frame, c.usedCols), blockH(frame, c.usedRows));
}

/** Steps 1-5, 8 and 9 for one pair of gaps: the block to use, or null when nothing fits anywhere. */
function choose(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  regions: readonly Rect[],
  opts: LayoutOptions,
  gapX: number,
  gapY: number,
): Choice | null {
  const zf = makeFrame(items, obstacles, zone, opts, gapX, gapY);
  const first = bestCandidate(zf);
  const firstChoice: Choice | null = first === null ? null : { frame: zf, c: first };
  // Step 8: the first choice stands unless too much of its block is blocked.
  const kept =
    firstChoice !== null && firstChoice.c.blocked * MAX_BLOCKED_SHARE.den <= firstChoice.c.cols * firstChoice.c.rows * MAX_BLOCKED_SHARE.num;
  // Step 9: a first choice that is a line may still be the best there is, which only the regions can say.
  if (kept && firstChoice !== null && usedWellShaped(zf, firstChoice) && !isLine(zf, firstChoice.c)) return firstChoice;

  const all: Choice[] = firstChoice === null ? [] : [firstChoice];
  for (const region of regions) {
    const rf = makeFrame(items, obstacles, region, opts, gapX, gapY, zf.anchorY2);
    for (let cols = 1; cols <= rf.n; cols++) {
      const c = candidateFor(rf, cols);
      if (c !== null) all.push({ frame: rf, c });
    }
  }
  // In order, and replaced only by a strictly better one: ties keep the first choice, then the larger region, then fewer columns.
  const bestOf = (choices: readonly Choice[]): Choice | null => {
    let best: Choice | null = null;
    for (const choice of choices) if (best === null || compareChoices(zf, choice, best) < 0) best = choice;
    return best;
  };
  const manyRowsAndCols = all.some(({ c }) => c.skipped === 0 && c.usedCols > 1 && c.usedRows > 1);
  const good = bestOf(
    all.filter((choice) => choice.c.skipped === 0 && usedWellShaped(zf, choice) && !(manyRowsAndCols && isLine(choice.frame, choice.c))),
  );
  if (good !== null) return good;
  return kept ? firstChoice : bestOf(all);
}

/**
 * Steps 1-9 for the pieces in the order given: today's grid, which the pool and the spread build on. The block depends
 * on the pieces only through their count and their largest width and height, never their order, so each formula
 * remembers its last block and places another order of the same pieces (the pool's) in it without choosing again.
 */
function gridFormula(): LayoutFn {
  let last: { readonly key: readonly unknown[]; readonly chosen: Choice } | null = null;
  return (items, obstacles, zone, opts): LayoutResult => {
    if (items.length === 0) return { ok: true, placements: [], warnings: [] };

    const frame = makeFrame(items, obstacles, zone, opts, opts.gapX ?? opts.gap, opts.gapY ?? opts.gap);
    const key = [obstacles, zone, opts, frame.n, frame.cellW, frame.cellH];
    const hit = last !== null && key.every((k, i) => k === last?.key[i]) ? last.chosen : null;
    // Only a block is remembered: a hit never reaches the failure below, which needs the regions.
    const regions = hit === null ? clearRegions(zone, obstacles) : [];
    const chosen = hit ?? choose(items, obstacles, zone, regions, opts, opts.gapX ?? opts.gap, opts.gapY ?? opts.gap);

    if (chosen !== null) {
      last = { key, chosen };
      const { c } = chosen;
      const warnings: LayoutWarning[] = [];
      if (c.offCenter) {
        const off2 = c.usedCenterY2 - frame.anchorY2;
        const distance = Math.trunc(off2 / 2);
        warnings.push({
          code: 'off-centerline',
          detail:
            chosen.frame.zone === zone
              ? 'The grid was moved off the centerline to stay inside the layout zone.'
              : `The grid is ${inchesText(distance)} ${off2 > 0 ? 'above' : 'below'} the centerline, in the nearest clear space that holds it.`,
          distance: sx(distance),
        });
      }
      if (c.skipped > 0) {
        warnings.push({
          code: 'cells-skipped',
          detail: `${c.skipped} grid ${c.skipped === 1 ? 'cell was' : 'cells were'} skipped to keep clear of obstacles.`,
        });
      }
      return { ok: true, placements: place(chosen.frame, items, c), warnings };
    }

    let gapThatFits: number | null = null;
    for (let g = floorQ(opts.gap - 1, frame.q); g >= 0; g -= frame.q) {
      if (choose(items, obstacles, zone, regions, opts, g, g) !== null) {
        gapThatFits = g;
        break;
      }
    }

    const over = overflow(frame);
    const need = tightestBlock(frame, true);
    const failure: LayoutFailure = {
      ok: false,
      reason: over.w === 0 && over.h === 0 ? 'blocked' : 'overflow',
      overflowW: sx(over.w),
      overflowH: sx(over.h),
      unplaced: items.slice(Math.min(capacity(frame), items.length)).map((i) => i.id),
      suggestion: {
        gapThatFits: gapThatFits === null ? null : sx(gapThatFits),
        zoneGrowth: { w: sx(over.w), h: sx(over.h) },
      },
      largestClear: largestClear(regions),
      needed: { w: sx(need.bw), h: sx(need.bh) },
    };
    return failure;
  };
}

/**
 * Grid mode: with `spread`, the pieces shared among the zone's clear panels, today's grid in each (step 11), and
 * without it, or when the spread finds no room, the pool of step 10. No pieces: an empty success with no `variants`.
 */
export const layoutGrid: LayoutFn = (items, obstacles, zone, opts): LayoutResult => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [] };
  if (opts.spread === true) {
    const spread = gridSpread(items, obstacles, zone, opts, gridFormula());
    if (spread !== null) return spread;
  }
  return pooledGrid(items, obstacles, zone, opts, gridFormula());
};
