import { contains, rect, separation, sx, type Rect, type Sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { gateWallEqual, gateWallMixed, gateWallMixedMedium, realisticQaSix } from '../src/fixtures';
import { layoutGrid } from '../src/grid';
import { createRng } from '../src/rng';
import type {
  LayoutItem,
  LayoutOptions,
  LayoutResult,
  LayoutSuccess,
  Obstacle,
  Placement,
} from '../src/types';
import { validatePlacements } from '../src/validate';

const IN = 16;

/** seed picks from the pool (seed 0 is today's layout). */
const options = (gap: number, extra: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'grid',
  gap: sx(gap),
  seed: 0,
  ...extra,
});

const equalItems = (n: number, w: number, h: number): LayoutItem[] =>
  Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, w: sx(w), h: sx(h) }));

/** The gap the validator should use: the smallest of gap, gapX and gapY. */
const effectiveGap = (o: LayoutOptions): Sx => sx(Math.min(o.gap, o.gapX ?? o.gap, o.gapY ?? o.gap));

function expectOk(
  result: LayoutResult,
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
): LayoutSuccess {
  if (!result.ok) throw new Error(`expected a layout, got ${JSON.stringify(result)}`);
  expect(validatePlacements(items, result.placements, obstacles, zone, effectiveGap(opts))).toEqual([]);
  const q = opts.quantum ?? 2;
  for (const p of result.placements) {
    expect(Math.abs(p.x % q)).toBe(0);
    expect(Math.abs(p.y % q)).toBe(0);
  }
  return result;
}

const uniq = (ns: readonly number[]): number[] => [...new Set(ns)].sort((a, b) => a - b);
const xsOf = (ps: readonly Placement[]): number[] => uniq(ps.map((p) => p.x));
/** Distinct y values, top row first. */
const ysOf = (ps: readonly Placement[]): number[] => uniq(ps.map((p) => p.y)).reverse();
/** Grid shape of an obstacle-free result: columns are the items in the top row. */
const shapeOf = (ps: readonly Placement[]): { cols: number; rows: number } => {
  const ys = ysOf(ps);
  return { cols: ps.filter((p) => p.y === ys[0]).length, rows: ys.length };
};
const topRowXs = (ps: readonly Placement[]): number[] => {
  const ys = ysOf(ps);
  return ps.filter((p) => p.y === ys[0]).map((p) => p.x);
};
const diffs = (ns: readonly number[]): number[] => ns.slice(1).map((n, i) => Math.abs(n - (ns[i] ?? 0)));

/**
 * Independent brute force for equal items and no obstacles: the cols x rows
 * that fits the zone and ranks best by: within a factor of 2 of the zone's
 * aspect, then fewest empty cells, then smallest aspect error, then fewer rows.
 * Computed with floats.
 * Null when nothing fits.
 */
function bruteForceShape(
  n: number,
  w: number,
  h: number,
  gap: number,
  zone: Rect,
): { cols: number; rows: number } | null {
  let best: { cols: number; rows: number; err: number; empty: number; good: boolean } | null = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const bw = cols * w + (cols - 1) * gap;
    const bh = rows * h + (rows - 1) * gap;
    if (bw > zone.w || bh > zone.h) continue;
    const err = Math.abs(Math.log(bw / bh / (zone.w / zone.h)));
    const empty = cols * rows - n;
    const good = err <= Math.log(2) + 1e-9;
    let better: boolean;
    if (best === null) better = true;
    else if (good !== best.good) better = good;
    else if (empty !== best.empty) better = empty < best.empty;
    else if (Math.abs(err - best.err) > 1e-9) better = err < best.err;
    else better = rows < best.rows;
    if (better) best = { cols, rows, err, empty, good };
  }
  return best === null ? null : { cols: best.cols, rows: best.rows };
}

describe('layoutGrid: choosing rows x cols', () => {
  const items = equalItems(12, 8 * IN, 10 * IN);
  const opts = options(2 * IN);

  it('picks 3 rows x 4 cols for 12 equal frames in a wide zone', () => {
    const zone = rect(0, 0, 1200, 1000);
    const expected = bruteForceShape(12, 128, 160, 32, zone);
    expect(expected).toEqual({ cols: 4, rows: 3 });

    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(result.warnings).toEqual([]);
    const xs = xsOf(result.placements);
    const ys = ysOf(result.placements);
    expect({ cols: xs.length, rows: ys.length }).toEqual(expected);
    expect(diffs(xs)).toEqual([160, 160, 160]);
    expect(diffs(ys)).toEqual([192, 192]);
    // Block 608 x 544, centered in the zone.
    expect(xs[0]).toBe((1200 - 608) / 2);
    expect(ys[ys.length - 1]).toBe((1000 - 544) / 2);
  });

  it('flips to 4 rows x 3 cols in a tall zone', () => {
    const zone = rect(0, 0, 1000, 1600);
    const expected = bruteForceShape(12, 128, 160, 32, zone);
    expect(expected).toEqual({ cols: 3, rows: 4 });

    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    const xs = xsOf(result.placements);
    const ys = ysOf(result.placements);
    expect({ cols: xs.length, rows: ys.length }).toEqual(expected);
    expect(diffs(xs)).toEqual([160, 160]);
    expect(diffs(ys)).toEqual([192, 192, 192]);
  });

  it('matches the brute force over a range of zones', () => {
    for (let w = 300; w <= 2400; w += 150) {
      for (let h = 300; h <= 2400; h += 150) {
        const zone = rect(0, 0, w, h);
        const result = layoutGrid(items, [], zone, opts);
        const expected = bruteForceShape(12, 128, 160, 32, zone);
        if (expected === null) {
          expect(result.ok).toBe(false);
        } else {
          const ok = expectOk(result, items, [], zone, opts);
          expect(shapeOf(ok.placements)).toEqual(expected);
        }
      }
    }
  });

  it('prefers a full 4 x 3 over a ragged 5 x 3 of slightly better aspect', () => {
    // Zone aspect 1.6: 5 x 3 (768 x 544, aspect 1.41) is closer than 4 x 3 (608 x 544, aspect 1.12),
    // but both are well-shaped and only 4 x 3 has a full last row.
    const zone = rect(0, 0, 1600, 1000);
    expect(bruteForceShape(12, 128, 160, 32, zone)).toEqual({ cols: 4, rows: 3 });
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(shapeOf(result.placements)).toEqual({ cols: 4, rows: 3 });
    expect(xsOf(result.placements)).toHaveLength(4);
  });

  it('uses a single row in a very wide, short zone rather than a full but badly shaped grid', () => {
    // Zone aspect 6. 6 x 2 (928 x 352) is full but off by a factor of 2.3; 12 x 1 (1888 x 160) is within 2.
    const zone = rect(0, 0, 2400, 400);
    expect(bruteForceShape(12, 128, 160, 32, zone)).toEqual({ cols: 12, rows: 1 });
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(shapeOf(result.placements)).toEqual({ cols: 12, rows: 1 });
  });

  it('prefers a ragged well-shaped grid over a full strip that is not well-shaped', () => {
    // 7 squares in a square zone: 7 x 1 and 1 x 7 are full but far too long; 3 x 3 is within a factor of 2.
    const seven = equalItems(7, 100, 100);
    const zone = rect(0, 0, 900, 900);
    const o = options(20);
    expect(bruteForceShape(7, 100, 100, 20, zone)).toEqual({ cols: 3, rows: 3 });
    const result = expectOk(layoutGrid(seven, [], zone, o), seven, [], zone, o);
    expect(shapeOf(result.placements)).toEqual({ cols: 3, rows: 3 });
  });

  it('fills in input order, top row first, left to right', () => {
    const zone = rect(0, 0, 1200, 1000);
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    const xs = xsOf(result.placements);
    const ys = ysOf(result.placements);
    result.placements.forEach((p, i) => {
      expect(p.id).toBe(`i${i + 1}`);
      expect(p.x).toBe(xs[i % 4]);
      expect(p.y).toBe(ys[Math.floor(i / 4)]);
    });
    expect(ys[0]).toBeGreaterThan(ys[1] ?? Infinity);
  });

  it('breaks an exact aspect tie by fewer rows', () => {
    // Square cells in a square zone: 2x3 and 3x2 have the same aspect error.
    const six = equalItems(6, 100, 100);
    const zone = rect(0, 0, 600, 600);
    const o = options(20);
    const result = expectOk(layoutGrid(six, [], zone, o), six, [], zone, o);
    expect(shapeOf(result.placements)).toEqual({ cols: 3, rows: 2 });
  });

  it('breaks an exact aspect tie by fewer empty cells in the last row', () => {
    // Zone aspect 2. 3x1 is 400x100 (aspect 4) and 2x2 is 250x250 (aspect 1): both off by a factor of 2.
    const three = equalItems(3, 100, 100);
    const zone = rect(0, 0, 800, 400);
    const o = options(50);
    const result = expectOk(layoutGrid(three, [], zone, o), three, [], zone, o);
    expect(ysOf(result.placements)).toHaveLength(1);
    expect(xsOf(result.placements)).toEqual([200, 350, 500]);
  });
});

describe('layoutGrid: partial last row', () => {
  it('centers the last row of 7 items within the block', () => {
    const items = equalItems(7, 100, 100);
    const zone = rect(0, 0, 600, 300);
    const opts = options(20);
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(result.warnings).toEqual([]);

    const full = result.placements.slice(0, 4);
    const last = result.placements.slice(4);
    expect(xsOf(full)).toHaveLength(4);
    expect(uniq(last.map((p) => p.y))).toHaveLength(1);
    expect(last[0]?.y).toBeLessThan(full[0]?.y ?? -Infinity);

    const blockLeft = Math.min(...full.map((p) => p.x));
    const blockRight = Math.max(...full.map((p) => p.x)) + 100;
    const lastLeft = Math.min(...last.map((p) => p.x));
    const lastRight = Math.max(...last.map((p) => p.x)) + 100;
    expect(lastLeft - blockLeft).toBe(blockRight - lastRight);
    expect(lastLeft - blockLeft).toBe(60);
    expect(diffs(last.map((p) => p.x))).toEqual([120, 120]);
    // The block itself is centered in the zone.
    expect(blockLeft).toBe(zone.w - blockRight);
  });

  it('leaves the last row unshifted when the centered position would hit an obstacle', () => {
    const items = equalItems(3, 100, 100);
    const zone = rect(0, 0, 220, 220);
    const opts = options(20);
    // Sits in the unused bottom-right cell, which the centered item would overlap.
    const obstacles: Obstacle[] = [{ id: 'o', rect: rect(150, 40, 10, 10), clearance: sx(0) }];
    const result = expectOk(layoutGrid(items, obstacles, zone, opts), items, obstacles, zone, opts);
    expect(result.warnings).toEqual([]);
    expect(result.placements).toEqual([
      { id: 'i1', x: 0, y: 120 },
      { id: 'i2', x: 120, y: 120 },
      { id: 'i3', x: 0, y: 0 },
    ]);
  });

  it('does not shift when half a pitch is below the quantum', () => {
    const items = equalItems(3, 2, 2);
    const zone = rect(0, 0, 4, 4);
    const opts = options(0);
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(result.placements).toEqual([
      { id: 'i1', x: 0, y: 2 },
      { id: 'i2', x: 2, y: 2 },
      { id: 'i3', x: 0, y: 0 },
    ]);
  });
});

describe('layoutGrid: mixed sizes and per-axis gaps', () => {
  it('centers each item in a max-size cell', () => {
    const items: LayoutItem[] = [
      { id: 'a', w: sx(256), h: sx(160) },
      { id: 'b', w: sx(80), h: sx(320) },
      { id: 'c', w: sx(128), h: sx(128) },
      { id: 'd', w: sx(176), h: sx(224) },
      { id: 'e', w: sx(77), h: sx(113) },
      { id: 'f', w: sx(255), h: sx(319) },
    ];
    const zone = rect(0, 0, 1000, 800);
    const opts = options(32);
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);

    // Cell 256 x 320, pitch 288 x 352: recover each item's cell from its center.
    const centersX2 = result.placements.map((p, i) => 2 * p.x + (items[i]?.w ?? 0));
    const centersY2 = result.placements.map((p, i) => 2 * p.y + (items[i]?.h ?? 0));
    const originX2 = Math.min(...centersX2);
    const originY2 = Math.min(...centersY2);
    const q = 2;
    for (let i = 0; i < items.length; i++) {
      const offX2 = ((centersX2[i] ?? 0) - originX2) % (2 * 288);
      const offY2 = ((centersY2[i] ?? 0) - originY2) % (2 * 352);
      // Within one quantum of the cell center (doubled units, either side of the reference item).
      expect(Math.min(offX2, 2 * 288 - offX2)).toBeLessThanOrEqual(2 * q);
      expect(Math.min(offY2, 2 * 352 - offY2)).toBeLessThanOrEqual(2 * q);
    }
    // The full-size item 'a' spans its cell horizontally and 'b' vertically; even-sized items are centered exactly.
    const [a, b, c] = result.placements;
    expect(c?.x).toBe((a?.x ?? 0) + 2 * 288 + (256 - 128) / 2);
    expect(c?.y).toBe((b?.y ?? 0) + (320 - 128) / 2);
    expect(a?.y).toBe((b?.y ?? 0) + (320 - 160) / 2);
  });

  it('uses gapX and gapY for the column and row pitch', () => {
    const items = equalItems(12, 128, 160);
    const zone = rect(0, 0, 1600, 1000);
    const opts = options(32, { gapX: sx(16), gapY: sx(48) });
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    const xs = topRowXs(result.placements);
    const ys = ysOf(result.placements);
    expect(xs.length).toBeGreaterThan(1);
    expect(ys.length).toBeGreaterThan(1);
    expect(uniq(diffs(xs))).toEqual([128 + 16]);
    expect(uniq(diffs(ys))).toEqual([160 + 48]);
  });
});

describe('layoutGrid: obstacles', () => {
  const items = equalItems(6, 128, 160);
  const zone = rect(0, 0, 1000, 700);
  const opts = options(32);
  // An outlet-sized plate where the top-middle cell of the 3x2 grid would be.
  const outlet: Obstacle = { id: 'outlet', rect: rect(480, 400, 44, 72), clearance: sx(48) };

  it('skips the cell an outlet blocks and warns', () => {
    const free = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(shapeOf(free.placements)).toEqual({ cols: 3, rows: 2 });

    const result = expectOk(layoutGrid(items, [outlet], zone, opts), items, [outlet], zone, opts);
    expect(result.warnings.map((w) => w.code)).toEqual(['cells-skipped']);
    expect(result.warnings[0]?.detail).toMatch(/^1 grid cell was skipped/);
    for (const [i, p] of result.placements.entries()) {
      const r = rect(p.x, p.y, items[i]?.w ?? 0, items[i]?.h ?? 0);
      expect(separation(r, outlet.rect)).toBeGreaterThanOrEqual(48);
    }

    // 5 cols x 2 rows with the third cell of the top row left empty.
    const xs = xsOf(result.placements);
    const ys = ysOf(result.placements);
    expect(xs).toEqual([116, 276, 596, 756]);
    expect(ys).toEqual([366, 174]);
    const top = result.placements.filter((p) => p.y === ys[0]).map((p) => p.x);
    expect(top).toEqual([116, 276, 596, 756]);
    expect(result.placements.slice(4).map((p) => [p.x, p.y])).toEqual([
      [116, ys[1]],
      [276, ys[1]],
    ]);
    // The skipped cell really is the one the outlet blocks.
    expect(separation(rect(436, ys[0] ?? 0, 128, 160), outlet.rect)).toBeLessThan(48);
  });

  it('pluralizes the warning when several cells are skipped', () => {
    // A single column that only clears the tall obstacle with four rows: the middle two are skipped.
    const two = equalItems(2, 100, 100);
    const z = rect(0, 0, 100, 460);
    const o = options(20);
    const tall: Obstacle[] = [{ id: 'tall', rect: rect(40, 150, 10, 160), clearance: sx(0) }];
    const result = expectOk(layoutGrid(two, tall, z, o), two, tall, z, o);
    expect(result.warnings.map((w) => w.code)).toEqual(['cells-skipped']);
    expect(result.warnings[0]?.detail).toMatch(/^2 grid cells were skipped/);
    expect(result.placements.map((p) => p.y)).toEqual([360, 0]);
  });

  it('prefers a grid with no skipped cells over a better-shaped one with a skipped cell', () => {
    const four = equalItems(4, 100, 100);
    const z = rect(0, 0, 400, 460);
    const o = options(20);
    // Without the obstacles the 2x2 grid wins.
    const free = expectOk(layoutGrid(four, [], z, o), four, [], z, o);
    expect(shapeOf(free.placements)).toEqual({ cols: 2, rows: 2 });

    // One each side, at mid height: they block a cell of every 2- and 3-column grid centered on the zone, and
    // leave no clear space that holds a 2 x 2 (200 between them, 205 above and below). The single column is clear.
    const obstacles: Obstacle[] = [
      { id: 'left', rect: rect(70, 225, 10, 10), clearance: sx(20) },
      { id: 'right', rect: rect(320, 225, 10, 10), clearance: sx(20) },
    ];
    const result = expectOk(layoutGrid(four, obstacles, z, o), four, obstacles, z, o);
    expect(result.warnings).toEqual([]);
    expect(xsOf(result.placements)).toEqual([150]);
    expect(ysOf(result.placements)).toEqual([360, 240, 120, 0]);
  });

  it('moves the 2 x 2 beside a single obstacle rather than stand the four in a column (L3)', () => {
    const four = equalItems(4, 100, 100);
    const z = rect(0, 0, 400, 500);
    const o = options(20);
    // Blocks a left-column cell of every 2- and 3-column grid centered on the zone; the single column is clear,
    // and so are the 300 to the right of the obstacle, which hold the 2 x 2 (220) whole.
    const obstacles: Obstacle[] = [{ id: 'o', rect: rect(70, 290, 10, 10), clearance: sx(20) }];
    const result = expectOk(layoutGrid(four, obstacles, z, o), four, obstacles, z, o);
    expect(result.warnings).toEqual([]);
    expect(xsOf(result.placements)).toEqual([140, 260]);
    expect(ysOf(result.placements)).toEqual([260, 140]);
  });

  it('ignores an obstacle that is far enough from every cell', () => {
    const far: Obstacle = { id: 'far', rect: rect(0, 0, 10, 10), clearance: sx(48) };
    const a = layoutGrid(items, [], zone, opts);
    const b = expectOk(layoutGrid(items, [far], zone, opts), items, [far], zone, opts);
    expect(b).toEqual(a);
  });
});

describe('layoutGrid: fit failure', () => {
  const zone = rect(0, 0, 600, 560);

  it('reports overflow, unplaced items and a gap that fits', () => {
    const items = equalItems(12, 128, 160);
    const opts = options(32);
    const result = layoutGrid(items, [], zone, opts);
    if (result.ok) throw new Error('expected a failure');
    expect(result.reason).toBe('overflow');
    // 4 cols x 3 rows at a 2" gap is 608 x 544: half an inch too wide.
    expect(result.overflowW).toBe(8);
    expect(result.overflowH).toBe(0);
    expect(result.suggestion.zoneGrowth).toEqual({ w: 8, h: 0 });
    // The largest grid that fits is 3 x 3.
    expect(result.unplaced).toEqual(['i10', 'i11', 'i12']);

    const g = result.suggestion.gapThatFits;
    expect(g).toBe(28);
    if (g === null) throw new Error('expected a gap');
    const tighter = options(g);
    expectOk(layoutGrid(items, [], zone, tighter), items, [], zone, tighter);
    expect(layoutGrid(items, [], zone, options(g + 2)).ok).toBe(false);

    // Growing the zone by the suggestion makes the requested gap fit.
    const grown = rect(zone.x, zone.y, zone.w + result.overflowW, zone.h + result.overflowH);
    expectOk(layoutGrid(items, [], grown, opts), items, [], grown, opts);
  });

  it('returns a null gap when a 13th item cannot fit at any gap', () => {
    const items = equalItems(13, 128, 160);
    const result = layoutGrid(items, [], zone, options(32));
    if (result.ok) throw new Error('expected a failure');
    // 5 cols x 3 rows (768 x 544) needs the least extra area.
    expect(result.overflowW).toBe(168);
    expect(result.overflowH).toBe(0);
    expect(result.unplaced).toEqual(['i10', 'i11', 'i12', 'i13']);
    expect(result.suggestion).toEqual({ gapThatFits: null, zoneGrowth: { w: 168, h: 0 } });
    expect(layoutGrid(items, [], zone, options(0)).ok).toBe(false);
  });

  it('reports 0/0 overflow and the unplaced ids when only obstacles prevent a fit', () => {
    const items = equalItems(4, 100, 100);
    const z = rect(0, 0, 220, 220);
    const obstacles: Obstacle[] = [{ id: 'o', rect: rect(20, 20, 10, 10), clearance: sx(0) }];
    const result = layoutGrid(items, obstacles, z, options(20));
    expect(result).toEqual({
      ok: false,
      reason: 'blocked',
      overflowW: 0,
      overflowH: 0,
      unplaced: ['i4'],
      suggestion: { gapThatFits: null, zoneGrowth: { w: 0, h: 0 } },
      // Above the obstacle the zone is clear for 220 x 190 (as large as the 190 x 220 beside it); 2 x 2 needs 220 x 220.
      largestClear: { w: 220, h: 190 },
      needed: { w: 220, h: 220 },
    });
  });

  it('leaves every item unplaced when not even one cell fits', () => {
    const items = equalItems(2, 300, 300);
    const result = layoutGrid(items, [], rect(0, 0, 200, 1000), options(20));
    if (result.ok) throw new Error('expected a failure');
    expect(result.unplaced).toEqual(['i1', 'i2']);
    expect(result.overflowW).toBe(100);
    expect(result.overflowH).toBe(0);
    expect(result.suggestion.gapThatFits).toBeNull();
  });

  it('fails cleanly with zero-size items when an obstacle covers the zone', () => {
    const items = equalItems(3, 0, 0);
    const z = rect(0, 0, 10, 10);
    const obstacles: Obstacle[] = [{ id: 'o', rect: rect(0, 0, 10, 10), clearance: sx(1) }];
    const result = layoutGrid(items, obstacles, z, options(0));
    if (result.ok) throw new Error('expected a failure');
    expect(result.unplaced).toEqual(['i1', 'i2', 'i3']);
    expect(result.suggestion.gapThatFits).toBeNull();

    const clear = options(0);
    expectOk(layoutGrid(items, [], z, clear), items, [], z, clear);
  });

  it('accounts for a quantum-misaligned zone edge in the overflow', () => {
    // Zone spans x 1..201, but the first aligned corner is x = 2, leaving 199 usable.
    const items = equalItems(1, 200, 100);
    const z = rect(1, 0, 200, 200);
    const result = layoutGrid(items, [], z, options(20));
    if (result.ok) throw new Error('expected a failure');
    expect(result.overflowW).toBe(1);
    const grown = rect(1, 0, 201, 200);
    expectOk(layoutGrid(items, [], grown, options(20)), items, [], grown, options(20));
  });
});

describe('layoutGrid: anchorY', () => {
  const items = equalItems(4, 100, 100);
  const zone = rect(0, 0, 1000, 1600);

  it('centers the block on anchorY', () => {
    const opts = options(20, { anchorY: sx(600) });
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(result.warnings).toEqual([]);
    const ys = result.placements.map((p) => p.y);
    expect(Math.min(...ys) + Math.max(...ys) + 100).toBe(2 * 600);
  });

  it('defaults to the vertical center of the zone', () => {
    const opts = options(20);
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    const ys = result.placements.map((p) => p.y);
    expect(Math.min(...ys) + Math.max(...ys) + 100).toBe(1600);
  });

  it('clamps into the zone and warns when anchorY is too low or too high', () => {
    const low = options(20, { anchorY: sx(50) });
    const a = expectOk(layoutGrid(items, [], zone, low), items, [], zone, low);
    expect(a.warnings.map((w) => w.code)).toEqual(['off-centerline']);
    expect(Math.min(...a.placements.map((p) => p.y))).toBe(0);

    const high = options(20, { anchorY: sx(5000) });
    const b = expectOk(layoutGrid(items, [], zone, high), items, [], zone, high);
    expect(b.warnings.map((w) => w.code)).toEqual(['off-centerline']);
    expect(Math.max(...b.placements.map((p) => p.y)) + 100).toBe(1600);
  });
});

describe('layoutGrid: quantum', () => {
  const items: LayoutItem[] = [
    { id: 'a', w: sx(127), h: sx(161) },
    { id: 'b', w: sx(95), h: sx(77) },
    { id: 'c', w: sx(33), h: sx(201) },
    { id: 'd', w: sx(127), h: sx(201) },
    { id: 'e', w: sx(61), h: sx(59) },
  ];

  it.each([1, 2, 4, 16])('keeps every placement on a multiple of %i with odd inputs', (quantum) => {
    for (const zone of [rect(3, 5, 1001, 807), rect(-501, -333, 777, 1213)]) {
      const opts = options(33, { quantum: sx(quantum), anchorY: sx(zone.y + 401) });
      const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
      for (const p of result.placements) {
        expect(Number.isInteger(p.x / quantum)).toBe(true);
        expect(Number.isInteger(p.y / quantum)).toBe(true);
        expect(Object.is(p.x, -0) || Object.is(p.y, -0)).toBe(false);
      }
    }
  });

  it('rounds an odd pitch up to the quantum, never below cell + gap', () => {
    const three = equalItems(3, 127, 161);
    const zone = rect(3, 5, 1001, 207);
    const opts = options(33);
    const result = expectOk(layoutGrid(three, [], zone, opts), three, [], zone, opts);
    expect(diffs(xsOf(result.placements))).toEqual([160, 160]);
  });
});

describe('layoutGrid: basics', () => {
  it('returns an empty success for zero items', () => {
    expect(layoutGrid([], [], rect(0, 0, 10, 10), options(32))).toEqual({ ok: true, placements: [], warnings: [] });
  });

  it('is deterministic and ignores the seed', () => {
    const { items, obstacles, zone } = gateWallMixed;
    const opts = options(32, { anchorY: sx(912) });
    const a = layoutGrid(items, obstacles, zone, opts);
    const b = layoutGrid(items, obstacles, zone, opts);
    expect(b).toEqual(a);
    expect(layoutGrid(items, obstacles, zone, { ...opts, seed: 999 })).toEqual(a);

    const failing = layoutGrid(equalItems(80, 128, 160), obstacles, zone, opts);
    expect(failing.ok).toBe(false);
    expect(layoutGrid(equalItems(80, 128, 160), obstacles, zone, opts)).toEqual(failing);
  });
});

describe('layoutGrid: gate wall fixtures', () => {
  const opts = options(32, { anchorY: sx(912) });

  it('lays out 12 equal frames as a full 3 rows x 4 cols with nothing skipped', () => {
    const { items, obstacles, zone } = gateWallEqual;
    const result = expectOk(layoutGrid(items, obstacles, zone, opts), items, obstacles, zone, opts);
    expect(result.warnings).toEqual([]);
    expect(shapeOf(result.placements)).toEqual({ cols: 4, rows: 3 });
    expect(xsOf(result.placements)).toEqual([1224, 1384, 1544, 1704]);
    expect(ysOf(result.placements)).toEqual([1024, 832, 640]);
  });

  it('cannot fit 12 mixed frames as a max-cell grid and says so', () => {
    // Cells are 16x20" (256 x 320) on a 288 x 352 pitch. The zone (1456 x 1152) holds at most
    // 5 cols x 3 rows = 15 cells: a 6th column needs 1696 and a 4th row needs 1376. Of those 15,
    // the vent blocks two top-row cells and the switch blocks two left-column cells, leaving 11.
    const { items, obstacles, zone } = gateWallMixed;
    const result = layoutGrid(items, obstacles, zone, opts);
    expect(result).toEqual({
      ok: false,
      reason: 'blocked',
      overflowW: 0,
      overflowH: 0,
      unplaced: ['m12'],
      // With no gap at all, 5 cols x 3 rows (1280 x 960) fits the clear space right of the switch and below the vent.
      suggestion: { gapThatFits: 0, zoneGrowth: { w: 0, h: 0 } },
      // That space: x 57.75"..141", y 21"..81". The 4 x 3 block at a 2" gap is 70" x 64".
      largestClear: { w: 1332, h: 960 },
      needed: { w: 1120, h: 1024 },
    });
    const touching = { ...opts, gap: sx(0) };
    expectOk(layoutGrid(items, obstacles, zone, touching), items, obstacles, zone, touching);
    // Without the fixtures the same frames fit.
    expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    // One fewer frame fits around them, skipping the blocked cells.
    const eleven = items.slice(0, 11);
    const ok = expectOk(layoutGrid(eleven, obstacles, zone, opts), eleven, obstacles, zone, opts);
    expect(ok.warnings.map((w) => w.code)).toEqual(['cells-skipped']);
  });
});

describe('layoutGrid: gate wall, medium mixed frames', () => {
  it('lays out 12 mixed frames in 14x14" cells', () => {
    const { items, obstacles, zone } = gateWallMixedMedium;
    const opts = options(32, { anchorY: sx(912) });
    const result = expectOk(layoutGrid(items, obstacles, zone, opts), items, obstacles, zone, opts);
    expect(result.warnings).toEqual([]);
    // Cells are 224 x 224 on a 256 pitch: a full 4 x 3 block of 992 x 736 at (1032, 544).
    const cells = result.placements.map((p, i) => {
      const item = items[i];
      if (item === undefined) throw new Error('missing item');
      return {
        col: (p.x - (224 - item.w) / 2 - 1032) / 256,
        row: 2 - (p.y - (224 - item.h) / 2 - 544) / 256,
      };
    });
    expect(cells).toEqual(Array.from({ length: 12 }, (_, i) => ({ col: i % 4, row: Math.floor(i / 4) })));
  });
});

describe('layoutGrid: randomized sweep', () => {
  it('always returns a valid layout or a well-formed failure', () => {
    const rng = createRng(20260401);
    let okCount = 0;
    let failCount = 0;
    let skippedCount = 0;
    for (let n = 0; n < 600; n++) {
      const zone = rect(rng.int(400) - 200, rng.int(400) - 200, 200 + rng.int(2400), 200 + rng.int(1800));
      const uniform = rng.int(3) === 0;
      const baseW = 20 + rng.int(300);
      const baseH = 20 + rng.int(300);
      const items: LayoutItem[] = Array.from({ length: rng.int(16) }, (_, i) => ({
        id: `r${i}`,
        w: sx(uniform ? baseW : 10 + rng.int(320)),
        h: sx(uniform ? baseH : 10 + rng.int(320)),
      }));
      const obstacles: Obstacle[] = Array.from({ length: rng.int(4) }, (_, i) => ({
        id: `o${i}`,
        rect: rect(
          zone.x - 100 + rng.int(zone.w + 200),
          zone.y - 100 + rng.int(zone.h + 200),
          1 + rng.int(200),
          1 + rng.int(200),
        ),
        clearance: sx(rng.int(60)),
      }));
      const quantum = [1, 2, 2, 4, 8][rng.int(5)] ?? 2;
      const gap = rng.int(80);
      const opts = options(gap, {
        quantum: sx(quantum),
        ...(rng.int(3) === 0 ? { gapX: sx(rng.int(80)) } : {}),
        ...(rng.int(3) === 0 ? { gapY: sx(rng.int(80)) } : {}),
        ...(rng.int(2) === 0 ? { anchorY: sx(zone.y - 50 + rng.int(zone.h + 100)) } : {}),
      });

      const result = layoutGrid(items, obstacles, zone, opts);
      expect(layoutGrid(items, obstacles, zone, opts)).toEqual(result);

      if (result.ok) {
        okCount++;
        expectOk(result, items, obstacles, zone, opts);
        expect(result.placements.map((p) => p.id)).toEqual(items.map((i) => i.id));
        if (result.warnings.some((w) => w.code === 'cells-skipped')) skippedCount++;
        for (const [i, p] of result.placements.entries()) {
          expect(contains(zone, rect(p.x, p.y, items[i]?.w ?? 0, items[i]?.h ?? 0))).toBe(true);
        }
      } else {
        failCount++;
        expect(result.reason).toBe(result.overflowW + result.overflowH > 0 ? 'overflow' : 'blocked');
        expect(result.overflowW).toBeGreaterThanOrEqual(0);
        expect(result.overflowH).toBeGreaterThanOrEqual(0);
        expect(result.suggestion.zoneGrowth).toEqual({ w: result.overflowW, h: result.overflowH });
        expect(result.unplaced.length + result.overflowW + result.overflowH).toBeGreaterThan(0);
        const ids = items.map((i) => i.id);
        expect(ids.slice(ids.length - result.unplaced.length)).toEqual(result.unplaced);

        const g = result.suggestion.gapThatFits;
        if (g !== null) {
          expect(g).toBeLessThan(gap);
          expect(g % quantum).toBe(0);
          const tighter: LayoutOptions = { mode: 'grid', gap: g, seed: 1, quantum: sx(quantum) };
          if (opts.anchorY !== undefined) {
            expectOk(layoutGrid(items, obstacles, zone, { ...tighter, anchorY: opts.anchorY }), items, obstacles, zone, tighter);
          } else {
            expectOk(layoutGrid(items, obstacles, zone, tighter), items, obstacles, zone, tighter);
          }
        }
      }
    }
    // The sweep must exercise every outcome, not just one.
    expect(okCount).toBeGreaterThan(100);
    expect(failCount).toBeGreaterThan(50);
    expect(skippedCount).toBeGreaterThan(10);
  });
});

describe('layoutGrid: clear-region fallback', () => {
  const zone = rect(0, 0, 2000, 1000);
  const six = equalItems(6, 100, 100);
  const opts = options(20);

  it('puts the whole grid beside a door in the middle of the wall instead of straddling it', () => {
    // 900..1100 wide and 800 tall, on the floor: the centered 3 x 2 block would sit on it.
    const door: Obstacle[] = [{ id: 'door', rect: rect(900, 0, 200, 800), clearance: sx(0) }];
    const result = expectOk(layoutGrid(six, door, zone, opts), six, door, zone, opts);
    // 3 cols x 2 rows (340 x 220) centered in the 900 left of the door, on the centerline (500).
    // The right side is as near; the left wins the tie. Above the door (y 800..1000) is further.
    expect(xsOf(result.placements)).toEqual([280, 400, 520]);
    expect(ysOf(result.placements)).toEqual([510, 390]);
    expect(result.warnings).toEqual([]);
  });

  it('goes above a wide obstacle on the centerline, as low as it can, and says how far off it is', () => {
    // 1200 wide and 300 tall across the centerline: 400 is left on each side, 350 above and below.
    const tv: Obstacle[] = [{ id: 'tv', rect: rect(400, 350, 1200, 300), clearance: sx(0) }];
    const result = expectOk(layoutGrid(six, tv, zone, opts), six, tv, zone, opts);
    // Beside it, a block is at least 0.4 of the zone's width from the center. Above it, one row of
    // six at y 650..750 is 0.2 of the height away, but a row 700 x 100 is not well-shaped in a 2:1 zone
    // and 3 x 2 is (L3): 3 x 2 at y 650..870 is 0.26 of the height away; below, the same. Above wins the tie.
    expect(xsOf(result.placements)).toEqual([830, 950, 1070]);
    expect(ysOf(result.placements)).toEqual([770, 650]);
    expect(result.warnings).toEqual([
      {
        code: 'off-centerline',
        detail: 'The grid is 16 1/4" above the centerline, in the nearest clear space that holds it.',
        distance: 260,
      },
    ]);
  });

  it('still takes one row of six above the obstacle when no clear space holds a well-shaped block', () => {
    // 1400 wide and 600 tall: 300 is left on each side and 200 above and below, so 3 x 2 (340 x 220) fits nowhere.
    const tv: Obstacle[] = [{ id: 'tv', rect: rect(300, 200, 1400, 600), clearance: sx(0) }];
    const result = expectOk(layoutGrid(six, tv, zone, opts), six, tv, zone, opts);
    // Beside it, 2 cols x 3 rows is 0.425 of the width away; the row above is 0.35 of the height away.
    expect(xsOf(result.placements)).toEqual([650, 770, 890, 1010, 1130, 1250]);
    expect(ysOf(result.placements)).toEqual([800]);
    expect(result.warnings).toEqual([
      {
        code: 'off-centerline',
        detail: 'The grid is 21 7/8" above the centerline, in the nearest clear space that holds it.',
        distance: 350,
      },
    ]);
  });

  it('keeps a first choice with skipped cells when no clear space holds a whole block', () => {
    // The pluralized-warning wall: half the column's cells are blocked, and neither the 150 below
    // the obstacle nor the 150 above it holds two 100-tall cells.
    const two = equalItems(2, 100, 100);
    const z = rect(0, 0, 100, 460);
    const tall: Obstacle[] = [{ id: 'tall', rect: rect(40, 150, 10, 160), clearance: sx(0) }];
    const result = expectOk(layoutGrid(two, tall, z, opts), two, tall, z, opts);
    expect(result.warnings.map((w) => w.code)).toEqual(['cells-skipped']);
  });

  it('measures the first choice by the cells it uses, and warns with the distance when it is clamped', () => {
    const four = equalItems(4, 100, 100);
    const z = rect(0, 0, 400, 300);
    const o = options(20, { anchorY: sx(0) });
    const result = expectOk(layoutGrid(four, [], z, o), four, [], z, o);
    // 2 x 2 is 220 tall: its center is 110 above an anchor on the zone's floor.
    expect(result.warnings).toEqual([
      {
        code: 'off-centerline',
        detail: 'The grid was moved off the centerline to stay inside the layout zone.',
        distance: 110,
      },
    ]);
  });

  it('suggests a gap that fits a clear space', () => {
    // Left of the door there is 300: 3 cols x 2 rows needs 340 at a gap of 20 and 300 at a gap of 0.
    const z = rect(0, 0, 700, 240);
    const door: Obstacle[] = [{ id: 'door', rect: rect(300, 0, 400, 240), clearance: sx(0) }];
    const result = layoutGrid(six, door, z, opts);
    if (result.ok) throw new Error('expected a failure');
    expect(result.reason).toBe('blocked');
    expect(result.suggestion.gapThatFits).toBe(0);
    expect(result.largestClear).toEqual({ w: 300, h: 240 });
    // Of the blocks that fit the bare zone, one row of six has the least area.
    expect(result.needed).toEqual({ w: 700, h: 100 });
    const touching = options(0);
    const retry = expectOk(layoutGrid(six, door, z, touching), six, door, z, touching);
    expect(xsOf(retry.placements)).toEqual([0, 100, 200]);
  });

  it('reports no clear space at all when the keep-outs cover the zone', () => {
    const z = rect(0, 0, 200, 200);
    const all: Obstacle[] = [{ id: 'all', rect: rect(0, 0, 200, 200), clearance: sx(5) }];
    const result = layoutGrid(equalItems(1, 50, 50), all, z, opts);
    if (result.ok) throw new Error('expected a failure');
    expect(result).toMatchObject({ reason: 'blocked', largestClear: { w: 0, h: 0 }, needed: { w: 50, h: 50 } });
  });
});

describe('layoutGrid: a well-shaped grid beats a tall column or a badly shaped block (L3)', () => {
  const gap = 2 * IN;
  /** The clear spaces of the 14' x 9' wall: the 33 3/4" between the door and the window is the one nearest the middle. */
  const between = rect(55.75 * IN, 5 * IN, 33.75 * IN, 88 * IN);

  it("six 8x10s on the 14' x 9' wall with a door and a window: 3 cols x 2 rows in clear space, not one column of six", () => {
    const fx = realisticQaSix;
    const opts = options(gap, { anchorY: sx(58 * IN) });
    const result = expectOk(layoutGrid(fx.items, fx.obstacles, fx.zone, opts), fx.items, fx.obstacles, fx.zone, opts);
    // No skipped cells, and on the centerline: only the middle of the wall is given up.
    expect(result.warnings).toEqual([]);
    const shape = shapeOf(result.placements);
    expect([
      [2, 3],
      [3, 2],
    ]).toContainEqual([shape.cols, shape.rows]);
    expect(shape).toEqual({ cols: 3, rows: 2 });
    // 28" x 22", centered in the space between the door and the window and on the 58" centerline.
    expect(xsOf(result.placements).map((x) => x / IN)).toEqual([58.625, 68.625, 78.625]);
    expect(ysOf(result.placements).map((y) => y / IN)).toEqual([59, 47]);
    for (const p of result.placements) expect(contains(between, rect(p.x, p.y, 8 * IN, 10 * IN))).toBe(true);
    // The block is 11 3/8" left of the wall's middle: slightly off-center, where the old column was dead on it.
    const mid = (Math.min(...result.placements.map((p) => p.x)) + Math.max(...result.placements.map((p) => p.x)) + 8 * IN) / 2;
    expect((fx.zone.x + fx.zone.w / 2 - mid) / IN).toBe(11.375);
  });

  it('twelve equal frames on a clear wall are still 3 rows x 4 cols, centered', () => {
    const items = equalItems(12, 8 * IN, 10 * IN);
    const zone = rect(3 * IN, 3 * IN, 138 * IN, 90 * IN);
    const opts = options(gap, { anchorY: sx(58 * IN) });
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(result.warnings).toEqual([]);
    expect(shapeOf(result.placements)).toEqual({ cols: 4, rows: 3 });
    const xs = xsOf(result.placements);
    expect(xs[0]).toBe(72 * IN - (38 * IN) / 2);
  });

  it('a narrow tall wall where only a column fits still gets the column', () => {
    const items = equalItems(4, 8 * IN, 10 * IN);
    // 12" wide: two columns need 18".
    const zone = rect(0, 0, 12 * IN, 90 * IN);
    const opts = options(gap);
    const result = expectOk(layoutGrid(items, [], zone, opts), items, [], zone, opts);
    expect(result.warnings).toEqual([]);
    expect(shapeOf(result.placements)).toEqual({ cols: 1, rows: 4 });
    expect(xsOf(result.placements)).toEqual([2 * IN]);
  });

  it('goes to another clear region, off the centerline, for a well-shaped block, and says how far', () => {
    const six = equalItems(6, 8 * IN, 10 * IN);
    const zone = rect(0, 0, 100 * IN, 100 * IN);
    // Two cupboards from 30" up leave a 12" strip between them at the centerline, and the full width below them.
    const cupboards: Obstacle[] = [
      { id: 'left', rect: rect(0, 30 * IN, 44 * IN, 70 * IN), clearance: sx(0) },
      { id: 'right', rect: rect(56 * IN, 30 * IN, 44 * IN, 70 * IN), clearance: sx(0) },
    ];
    const opts = options(gap, { anchorY: sx(60 * IN) });
    const result = expectOk(layoutGrid(six, cupboards, zone, opts), six, cupboards, zone, opts);
    // The strip holds one column of six on the centerline (the old answer). 3 x 2 only fits below the cupboards.
    expect(shapeOf(result.placements)).toEqual({ cols: 3, rows: 2 });
    expect(xsOf(result.placements).map((x) => x / IN)).toEqual([36, 46, 56]);
    expect(ysOf(result.placements).map((y) => y / IN)).toEqual([20, 8]);
    expect(result.warnings).toEqual([
      { code: 'off-centerline', detail: 'The grid is 41" below the centerline, in the nearest clear space that holds it.', distance: -41 * IN },
    ]);
  });

  it('keeps the column when no well-shaped block without skips fits anywhere: the old ranking stands', () => {
    const six = equalItems(6, 8 * IN, 10 * IN);
    const zone = rect(0, 0, 100 * IN, 100 * IN);
    // The same cupboards down to 20": below them 2 rows no longer fit, and 2 cols x 3 rows fits nowhere either.
    const cupboards: Obstacle[] = [
      { id: 'left', rect: rect(0, 20 * IN, 44 * IN, 80 * IN), clearance: sx(0) },
      { id: 'right', rect: rect(56 * IN, 20 * IN, 44 * IN, 80 * IN), clearance: sx(0) },
    ];
    const opts = options(gap, { anchorY: sx(60 * IN) });
    const result = expectOk(layoutGrid(six, cupboards, zone, opts), six, cupboards, zone, opts);
    expect(shapeOf(result.placements)).toEqual({ cols: 1, rows: 6 });
    expect(xsOf(result.placements)).toEqual([46 * IN]);
    expect(result.warnings).toEqual([]);
  });

  it('a column of three loses to 2 x 2 even in a tall zone where the column has the better aspect', () => {
    const three = equalItems(3, 8 * IN, 10 * IN);
    // 36" x 80": the column (8" x 34") and the 2 x 2 block (18" x 22") are both within a factor of 2 of its shape.
    const zone = rect(0, 0, 36 * IN, 80 * IN);
    const opts = options(gap);
    const result = expectOk(layoutGrid(three, [], zone, opts), three, [], zone, opts);
    expect(shapeOf(result.placements)).toEqual({ cols: 2, rows: 2 });
    expect(result.warnings).toEqual([]);
    // Two pieces are left alone: a column of two is not a tall single column.
    const two = equalItems(2, 8 * IN, 10 * IN);
    const narrow = rect(0, 0, 20 * IN, 80 * IN);
    expect(shapeOf(expectOk(layoutGrid(two, [], narrow, opts), two, [], narrow, opts).placements)).toEqual({ cols: 1, rows: 2 });
  });

  it('a deliberate row of three stays a row where a 2 x 2 also fits', () => {
    const three = equalItems(3, 11 * IN, 14 * IN);
    const zone = rect(3 * IN, 3 * IN, 138 * IN, 90 * IN);
    const opts = options(gap, { anchorY: sx(58 * IN) });
    const result = expectOk(layoutGrid(three, [], zone, opts), three, [], zone, opts);
    expect(shapeOf(result.placements)).toEqual({ cols: 3, rows: 1 });
    expect(result.warnings).toEqual([]);
  });

  it('a row of three tall, narrow pieces that is taller than it is wide is not such a row: it loses to 2 x 2', () => {
    // 4" x 30" pieces: the row is 16" x 30". Zone 30" x 100": row and 2 x 2 (10" x 62") are both within a factor of 2.
    const three = equalItems(3, 4 * IN, 30 * IN);
    const zone = rect(0, 0, 30 * IN, 100 * IN);
    const opts = options(gap);
    const result = expectOk(layoutGrid(three, [], zone, opts), three, [], zone, opts);
    expect(shapeOf(result.placements)).toEqual({ cols: 2, rows: 2 });
  });

  it('is deterministic on these walls', () => {
    const fx = realisticQaSix;
    const opts = options(gap, { anchorY: sx(58 * IN) });
    expect(layoutGrid(fx.items, fx.obstacles, fx.zone, opts)).toEqual(layoutGrid(fx.items, fx.obstacles, fx.zone, opts));
  });
});
