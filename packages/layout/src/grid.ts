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
 * The validator checks items against `opts.gap` only. If gapX or gapY is
 * smaller than `opts.gap`, validate with the smallest of the three.
 *
 * Everything is integer math and fully deterministic; `opts.seed` is unused.
 */
import { rect, separation, sx, type Rect } from '@salon/geometry';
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
    return {
      cols,
      rows,
      originX: origin.x,
      originY: origin.y,
      offCenter: origin.offCenter,
      slots,
      skipped: last + 1 - f.n,
      lastRowEmpty: cols - inLastRow,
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
    anchorY2: opts.anchorY !== undefined ? 2 * opts.anchorY : 2 * zone.y + zone.h,
    anchorGiven: opts.anchorY !== undefined,
  };
}

/** Overflow of the N-cell block (obstacles ignored) that needs the least extra zone area. */
function overflow(f: Frame): { w: number; h: number } {
  const zw = Math.max(0, f.availW);
  const zh = Math.max(0, f.availH);
  let best: { bw: number; bh: number; extra: number } | null = null;
  for (let cols = 1; cols <= f.n; cols++) {
    const bw = blockW(f, cols);
    const bh = blockH(f, Math.ceil(f.n / cols));
    const extra = Math.max(bw, zw) * Math.max(bh, zh) - zw * zh;
    if (
      best === null ||
      extra < best.extra ||
      (extra === best.extra && compareAspect(f, bw, bh, best.bw, best.bh) < 0)
    ) {
      best = { bw, bh, extra };
    }
  }
  // n >= 1 here, so `best` is always set; the fallback only satisfies the type checker.
  const { bw, bh } = best ?? { bw: 0, bh: 0 };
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

export const layoutGrid: LayoutFn = (items, obstacles, zone, opts): LayoutResult => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [] };

  const frame = makeFrame(items, obstacles, zone, opts, opts.gapX ?? opts.gap, opts.gapY ?? opts.gap);
  const chosen = bestCandidate(frame);

  if (chosen !== null) {
    const warnings: LayoutWarning[] = [];
    if (chosen.offCenter) {
      warnings.push({
        code: 'off-centerline',
        detail: 'The grid was moved off the centerline to stay inside the layout zone.',
      });
    }
    if (chosen.skipped > 0) {
      warnings.push({
        code: 'cells-skipped',
        detail: `${chosen.skipped} grid ${chosen.skipped === 1 ? 'cell was' : 'cells were'} skipped to keep clear of obstacles.`,
      });
    }
    return { ok: true, placements: place(frame, items, chosen), warnings };
  }

  let gapThatFits: number | null = null;
  for (let g = floorQ(opts.gap - 1, frame.q); g >= 0; g -= frame.q) {
    if (bestCandidate(makeFrame(items, obstacles, zone, opts, g, g)) !== null) {
      gapThatFits = g;
      break;
    }
  }

  const over = overflow(frame);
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
  };
  return failure;
};
