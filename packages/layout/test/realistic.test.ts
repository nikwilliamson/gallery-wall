/**
 * Row and Grid on realistic walls (docs/spikes/row-grid-fallback.md): the zone is the whole usable
 * wall and the doors, windows, switches, vents and locked pieces are obstacles inside it. Each case
 * runs the real entry point at the default 58" centerline and a 2" gap, checks the result with the
 * independent validator, and names the clear space the pieces ended up in.
 */
import { contains, rect, sx, type Rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  distribute,
  realisticOwnerRoom,
  realisticQaMixed,
  realisticQaSix,
  realisticTv,
  realisticWalls,
  salonThirty,
  validatePlacements,
  type LayoutFailure,
  type LayoutFixture,
  type LayoutItem,
  type LayoutMode,
  type LayoutSuccess,
  type Obstacle,
} from '../src';
import { clearRegions } from '../src/regions';

declare const performance: { now(): number };
declare const console: { log(...args: unknown[]): void };

const IN = 16;
const GAP = sx(2 * IN);
const ANCHOR = sx(58 * IN);
const inches = (x: number, y: number, w: number, h: number): Rect => rect(x * IN, y * IN, w * IN, h * IN);

/** seed picks from the pool (seed 0 is today's layout for Grid and Row). */
const run = (fx: LayoutFixture, mode: LayoutMode, seed = 1) =>
  distribute(fx.items, fx.obstacles, fx.zone, { mode, gap: GAP, anchorY: ANCHOR, seed });

function success(fx: LayoutFixture, mode: LayoutMode, seed = 1): LayoutSuccess {
  const result = run(fx, mode, seed);
  if (!result.ok) throw new Error(`expected a layout, got ${JSON.stringify(result)}`);
  expect(validatePlacements(fx.items, result.placements, fx.obstacles, fx.zone, GAP)).toEqual([]);
  expect(result.placements.map((p) => p.id)).toEqual(fx.items.map((i) => i.id));
  for (const p of result.placements) expect([p.x % 2, p.y % 2]).toEqual([0, 0]);
  expect(run(fx, mode, seed)).toEqual(result);
  return result;
}

function failure(fx: LayoutFixture, mode: LayoutMode): LayoutFailure {
  const result = run(fx, mode);
  if (result.ok) throw new Error('expected a fit failure');
  expect(result).not.toHaveProperty('placements');
  return result;
}

/** The clear regions of the wall that hold every placed piece. */
function regionsUsed(fx: LayoutFixture, result: LayoutSuccess): Rect[] {
  const size = new Map(fx.items.map((i) => [i.id, i]));
  const placed = result.placements.map((p) => rect(p.x, p.y, size.get(p.id)?.w ?? 0, size.get(p.id)?.h ?? 0));
  return clearRegions(fx.zone, fx.obstacles).filter((region) => placed.every((r) => contains(region, r)));
}

const ys = (result: LayoutSuccess): number[] => [...new Set(result.placements.map((p) => p.y / IN))];
const xs = (result: LayoutSuccess): number[] => result.placements.map((p) => p.x / IN);

describe("Realistic: 14' x 9' wall with a door, a window, two switches and a vent", () => {
  // The clear spaces a person would name on this wall.
  const underWindow = inches(48, 5, 117, 24.5);
  const betweenDoorAndWindow = inches(55.75, 5, 33.75, 88);

  it('has the 117" run under the window among its clear regions', () => {
    const regions = clearRegions(realisticQaSix.zone, realisticQaSix.obstacles);
    expect(regions).toContainEqual(underWindow);
    expect(regions[0]).toEqual(betweenDoorAndWindow);
  });

  it('Row, six 8x10s: the centerline is blocked, so the row goes under the window, unbroken', () => {
    const result = success(realisticQaSix, 'row');
    expect(regionsUsed(realisticQaSix, result)).toContainEqual(underWindow);
    // 58" of row centered in the 117" run, its top 3" under the window casing's clearance.
    expect(xs(result)).toEqual([77.5, 87.5, 97.5, 107.5, 117.5, 127.5]);
    expect(ys(result)).toEqual([19.5]);
    expect(result.warnings).toEqual([
      { code: 'off-centerline', detail: expect.stringContaining('33 1/2" below') as string, distance: -33.5 * IN },
    ]);
  });

  it('Grid, six 8x10s: 3 cols x 2 rows between the door and the window, not the one column of six that also fits there', () => {
    const result = success(realisticQaSix, 'grid');
    expect(regionsUsed(realisticQaSix, result)).toContainEqual(betweenDoorAndWindow);
    // On the centerline, nothing skipped: the block is centered in the clear space, 11 3/8" left of the wall's middle.
    expect(result.warnings).toEqual([]);
    expect([...new Set(xs(result))]).toEqual([58.625, 68.625, 78.625]);
    expect(ys(result)).toEqual([59, 47]);
  });

  it('Row, twelve mixed frames: no clear space holds a 137" row, and the failure says so', () => {
    const result = failure(realisticQaMixed, 'row');
    expect(result.reason).toBe('blocked');
    // The row: 115" of frames and eleven 2" gaps, as tall as the 16x20.
    expect(result.needed).toEqual({ w: 137 * IN, h: 20 * IN });
    expect(result.largestClear).toEqual({ w: betweenDoorAndWindow.w, h: betweenDoorAndWindow.h });
    // With 1/8" gaps the row is 116 3/8" and fits the 117" run under the window.
    expect(result.suggestion.gapThatFits).toBe(2);
    const tight = distribute(realisticQaMixed.items, realisticQaMixed.obstacles, realisticQaMixed.zone, {
      mode: 'row',
      gap: sx(2),
      anchorY: ANCHOR,
      seed: 1,
    });
    if (!tight.ok) throw new Error('expected the suggested gap to fit');
    expect(validatePlacements(realisticQaMixed.items, tight.placements, realisticQaMixed.obstacles, realisticQaMixed.zone, sx(2))).toEqual([]);
  });

  it('Grid, twelve mixed frames: no clear space holds twelve 16x20 cells, and the failure says so', () => {
    const result = failure(realisticQaMixed, 'grid');
    expect(result.reason).toBe('blocked');
    // Of the blocks of twelve 16x20 cells that fit the bare wall, 6 cols x 2 rows has the least area at a 2" gap.
    expect(result.needed).toEqual({ w: 106 * IN, h: 42 * IN });
    expect(result.largestClear).toEqual({ w: betweenDoorAndWindow.w, h: betweenDoorAndWindow.h });
    expect(result.suggestion.gapThatFits).toBeNull();
  });
});

describe("Realistic: 12' x 8' wall with a 65\" TV on the centerline", () => {
  const leftOfTv = inches(3, 5, 38.625, 88);
  const aboveTv = rect(3 * IN, 58 * IN + 255 + 32, 138 * IN, 93 * IN - (58 * IN + 255 + 32));

  it('Row, three 11x14s: unbroken on the centerline beside the TV, not two on one side and one on the other', () => {
    const result = success(realisticTv, 'row');
    expect(regionsUsed(realisticTv, result)).toContainEqual(leftOfTv);
    expect(xs(result)).toEqual([3.75, 16.75, 29.75]);
    expect(ys(result)).toEqual([51]);
    expect(result.warnings).toEqual([]);
  });

  it('Grid, three 11x14s: one row directly above the TV', () => {
    const result = success(realisticTv, 'grid');
    expect(regionsUsed(realisticTv, result)).toContainEqual(aboveTv);
    // Centered on the wall; the bottom edge is the first 1/8" line clear of the TV's 2" gap.
    expect(xs(result)).toEqual([53.5, 66.5, 79.5]);
    expect(ys(result)).toEqual([76]);
    expect(result.warnings).toEqual([
      { code: 'off-centerline', detail: expect.stringContaining('25" above') as string, distance: 25 * IN },
    ]);
  });
});

describe('Realistic: the example room', () => {
  const aboveTv = inches(182.5, 58.75, 94.5, 37.25);
  const aboveVentAndSwitch = inches(73.75, 55.625, 58.375, 40.375);

  it('Row, eight mixed frames: one unbroken row above the TV instead of three runs along the centerline', () => {
    const result = success(realisticOwnerRoom, 'row', 0);
    expect(regionsUsed(realisticOwnerRoom, result)).toContainEqual(aboveTv);
    // 86" of row centered in the 94.5" above the TV; the 11x14s sit on the TV's 2" gap line.
    expect(xs(result)).toEqual([186.75, 199.75, 212.75, 222.75, 232.75, 246.75, 258.75, 265.75]);
    expect(Math.min(...ys(result))).toBe(58.75);
    expect(result.warnings).toEqual([
      { code: 'off-centerline', detail: expect.stringContaining('7 3/4" above') as string, distance: 7.75 * IN },
    ]);
  });

  it('Grid, eight mixed frames: 4 cols x 2 rows between the folding doors and the door, above the switch', () => {
    const result = success(realisticOwnerRoom, 'grid', 0);
    expect(regionsUsed(realisticOwnerRoom, result)).toContainEqual(aboveVentAndSwitch);
    // Two rows of four 12x14 cells (54" x 30"): 2 cols x 4 rows sits nearer the centerline but is a tall strip on a wide wall.
    const rowOf = (y: number): number => Math.floor((y - 55.625) / 16);
    expect(result.placements.map((p) => rowOf(p.y / IN))).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(Math.min(...xs(result))).toBe(76);
    expect(result.warnings).toEqual([
      // The block starts just above the switch's clearance.
      { code: 'off-centerline', detail: expect.stringContaining('12 5/8" above') as string, distance: 12.625 * IN },
    ]);
  });
});

describe('Realistic walls: timing', () => {
  const median = (ns: readonly number[]): number => [...ns].sort((a, b) => a - b)[Math.floor(ns.length / 2)] ?? 0;

  // The example room with three more fixtures: ten obstacles. Thirty mixed frames.
  const obstacles: Obstacle[] = [
    ...realisticOwnerRoom.obstacles,
    { id: 'outlet-1', rect: rect(80 * IN, 14 * IN, 44, 72), clearance: sx(3 * IN) },
    { id: 'outlet-2', rect: rect(250 * IN, 14 * IN, 44, 72), clearance: sx(3 * IN) },
    { id: 'sconce', rect: rect(240 * IN, 62 * IN, 5 * IN, 10 * IN), clearance: sx(3 * IN) },
  ];
  const thirty: LayoutItem[] = salonThirty.items;
  // Small enough that Row and Grid find a place for all thirty.
  const thirtySmall: LayoutItem[] = thirty.map((it) => ({ id: it.id, w: sx(4 * IN), h: sx(4 * IN) }));

  it.each([
    ['row', thirty, false],
    ['grid', thirty, false],
    ['row', thirtySmall, true],
    ['grid', thirtySmall, true],
  ] as const)('%s, 30 pieces around 10 obstacles: median under 50 ms', (mode, items, fits) => {
    expect(obstacles).toHaveLength(10);
    expect(items).toHaveLength(30);
    const go = () => distribute(items, obstacles, realisticOwnerRoom.zone, { mode, gap: GAP, anchorY: ANCHOR, seed: 1 });
    let result = go(); // warm-up, so the JIT is not what gets timed
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      result = go();
      times.push(performance.now() - t0);
    }
    console.log(`${mode}, 30 pieces, ${fits ? 'fits' : 'fails'}: median ${median(times).toFixed(2)} ms, max ${Math.max(...times).toFixed(2)} ms`);
    expect(result.ok).toBe(fits);
    if (result.ok) expect(validatePlacements(items, result.placements, obstacles, realisticOwnerRoom.zone, GAP)).toEqual([]);
    expect(median(times)).toBeLessThan(50);
  });
});

describe('Realistic walls: the fixture list', () => {
  it('names all four with the "Realistic:" prefix', () => {
    expect(realisticWalls).toHaveLength(4);
    for (const fx of realisticWalls) expect(fx.name.startsWith('Realistic:')).toBe(true);
  });
});
