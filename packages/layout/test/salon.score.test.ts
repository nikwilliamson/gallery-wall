import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { Box } from '../src/salon/box';
import { choosePlan, type Plan } from '../src/salon/plan';
import { SCORE_TERMS, scoreLayout } from '../src/salon/score';
import { HEIGHT_REACH, SCORE_WEIGHTS, STRAGGLER_SIDES } from '../src/salon/tuning';
import { envOf, IN, item, obstacle, SQUARE, voidArea } from './salon.helpers';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const env = envOf([], SQUARE, { anchorY: 800 });
const plan: Plan = { mode: 'region', region: SQUARE, axisX: 800, anchorY: 800, center: null };

/** A 2 x 2 grid of equal frames, the gap apart, centered on the anchor. */
const grid = [box(584, 584, 200, 200), box(816, 584, 200, 200), box(584, 816, 200, 200), box(816, 816, 200, 200)];

describe('scoreLayout', () => {
  it('has a weight for every term', () => {
    expect(SCORE_TERMS).toHaveLength(16);
    for (const term of SCORE_TERMS) expect(SCORE_WEIGHTS[term]).toBeGreaterThan(0);
  });

  it('gives fewer than two frames a perfect score', () => {
    expect(scoreLayout([], env, plan).total).toBe(1);
    const one = scoreLayout([box(0, 0, 10, 10)], env, plan);
    expect(one.total).toBe(1);
    for (const term of SCORE_TERMS) expect(one[term]).toBe(1);
  });

  it('scores a tight, centered grid of equal frames at the top of most terms', () => {
    const s = scoreLayout(grid, env, plan);
    expect(s).toMatchObject({ attached: 1, straggler: 1, height: 1, center: 1, aspect: 1, balance: 1, alignment: 1, gaps: 1 });
    // Every side of the outline is frame edge except the gap in its middle.
    expect(s.edge).toBeCloseTo(400 / 432, 10);
    // Fill counts half a gap around each frame, so a gapped grid is exactly full.
    expect(s.fill).toBe(1);
    // No frame is "the largest in the middle": each is half the cluster's half-size off-center.
    expect(s.anchor).toBeCloseTo(1 - 116 / 216, 10);
    expect(s.total).toBeGreaterThan(0.94);
    expect(s.total).toBeLessThan(1);
  });

  it('marks down a frame that hangs off the cluster', () => {
    const base = scoreLayout(grid, env, plan);
    const dangling = scoreLayout([...grid, box(1048, 1048, 100, 100)], env, plan);
    expect(dangling.straggler).toBe(0);
    expect(dangling.fill).toBeLessThan(base.fill);
    expect(dangling.edge).toBeLessThan(base.edge);
    expect(dangling.total).toBeLessThan(base.total - 0.1);
    // Half a side covered: short of the STRAGGLER_SIDES it takes to be held.
    const half = scoreLayout([...grid, box(1048, 916, 100, 200)], env, plan);
    expect(half.straggler).toBeCloseTo(0.5 / STRAGGLER_SIDES, 10);
  });

  it('marks down wide gaps and misaligned edges', () => {
    const loose = scoreLayout([grid[0]!, box(826, 590, 200, 200), grid[2]!, grid[3]!], env, plan);
    expect(loose.gaps).toBeLessThan(1);
    expect(loose.alignment).toBeLessThan(1);
    expect(loose.attached).toBeLessThan(1);
    // A neighbour more than three gaps away is not counted as a neighbour at all.
    const apart = scoreLayout([box(0, 0, 100, 100), box(300, 0, 100, 100)], env, plan);
    expect(apart.gaps).toBe(1);
    expect(apart.straggler).toBe(0);
  });

  it('marks down a cluster off the anchor height or off the axis', () => {
    const shift = (dx: number, dy: number): Box[] => grid.map((b) => box(b.x + dx, b.y + dy, b.w, b.h));
    expect(scoreLayout(shift(0, 200), env, plan).height).toBeCloseTo(1 - 200 / (1600 * HEIGHT_REACH), 10);
    expect(scoreLayout(shift(0, -400), env, plan).height).toBe(0);
    expect(scoreLayout(shift(200, 0), env, plan).center).toBeCloseTo(0.5, 10);
    expect(scoreLayout(shift(200, 0), env, plan).balance).toBe(0);
    expect(scoreLayout(shift(200, 0), env, plan).height).toBe(1);
  });

  it('wants the largest frame in the middle', () => {
    const centered = [box(700, 700, 200, 200), box(568, 700, 100, 200), box(932, 700, 100, 200)];
    const aside = [box(568, 700, 200, 200), box(800, 700, 100, 200), box(932, 700, 100, 200)];
    expect(scoreLayout(centered, env, plan).anchor).toBe(1);
    expect(scoreLayout(aside, env, plan).anchor).toBeLessThan(0.6);
  });

  it('marks down a very wide or very tall cluster unless the region forces it', () => {
    const row = Array.from({ length: 6 }, (_, i) => box(100 + i * 132, 750, 100, 100));
    expect(scoreLayout(row, env, plan).aspect).toBeLessThan(0.1);
    const column = Array.from({ length: 6 }, (_, i) => box(750, 100 + i * 132, 100, 100));
    expect(scoreLayout(column, env, plan).aspect).toBeLessThan(0.1);
    // The same row in a region it nearly fills: nothing else was possible.
    const tight = { ...plan, region: rect(100, 745, 800, 110), axisX: 500 };
    expect(scoreLayout(row, env, tight).aspect).toBe(1);
    const tall = { ...plan, region: rect(745, 100, 110, 800) };
    expect(scoreLayout(column, env, tall).aspect).toBe(1);
    // A row in a region with room for a second row was a choice, and so was a column beside free wall.
    expect(scoreLayout(row, env, { ...plan, region: rect(100, 700, 800, 400), axisX: 500 }).aspect).toBeLessThan(0.1);
    expect(scoreLayout(column, env, { ...plan, region: rect(700, 100, 400, 800) }).aspect).toBeLessThan(0.1);
  });

  it('does not count a wrapped keep-out as a hole, or its side of the outline as ragged', () => {
    // A U around a switch: without the obstacle the middle is empty.
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    const open = scoreLayout(u, env, plan);
    const sw = envOf([obstacle('switch', rect(780, 780, 104, 104), 48)], SQUARE, { anchorY: 800 });
    const wrapped = scoreLayout(u, sw, plan);
    expect(wrapped.fill).toBeGreaterThan(open.fill);
    expect(wrapped.edge).toBeGreaterThan(open.edge);
    // An obstacle outside the cluster changes nothing.
    const far = envOf([obstacle('vent', rect(0, 0, 50, 50), 10)], SQUARE, { anchorY: 800 });
    expect(scoreLayout(u, far, plan)).toEqual(open);
  });

  it('does not raise fill or edge for a void inside the cluster, as it does for an obstacle', () => {
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    const hole = rect(780, 780, 104, 104);
    const open = scoreLayout(u, env, plan);
    const asVoid = scoreLayout(u, envOf([voidArea('keep', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    const asObstacle = scoreLayout(u, envOf([obstacle('switch', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    expect(asObstacle.fill).toBeGreaterThan(open.fill);
    expect(asVoid.fill).toBe(open.fill);
    expect(asVoid.edge).toBe(open.edge);
    expect(asVoid).toEqual(open);
  });

  it('does not lower clear for a void inside the cluster: it is a hole the user asked for, not a switch in the way', () => {
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    const hole = rect(780, 780, 104, 104);
    const asObstacle = scoreLayout(u, envOf([obstacle('switch', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    const asVoid = scoreLayout(u, envOf([voidArea('keep', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    expect(asObstacle.clear).toBeLessThan(1);
    expect(asVoid.clear).toBe(1);
    // Nor does it cover the rim for outline, as a keep-out the cluster wraps does.
    expect(asVoid.outline).toBe(scoreLayout(u, env, plan).outline);
  });

  it('counts an obstacle on each side of the outline', () => {
    const pair = [box(600, 600, 100, 100), box(900, 900, 100, 100)];
    const bare = scoreLayout(pair, env, plan).edge;
    for (const r of [rect(580, 700, 60, 200), rect(960, 700, 60, 200), rect(700, 580, 200, 60), rect(700, 960, 200, 60)]) {
      const withObstacle = envOf([obstacle('o', r, 0)], SQUARE, { anchorY: 800 });
      expect(scoreLayout(pair, withObstacle, plan).edge).toBeGreaterThan(bare);
    }
  });

  it('around a centerpiece: the obstacle holds frames and the largest frame need not be central', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const tvPlan = choosePlan(tvEnv, [item('a', 160, 320)]);
    const flank = [box(640 - 32 - 160, 640, 160, 320), box(960 + 32, 640, 160, 320)];
    const s = scoreLayout(flank, tvEnv, tvPlan);
    expect(s).toMatchObject({ anchor: 1, aspect: 1, straggler: 1, center: 1, balance: 1, edge: 1, mirror: 1, structure: 1 });
    // Frames that do not face each other at all still count as attached, through the TV.
    expect(s.attached).toBe(0.5);
    // Lopsided: the cluster's box is not centered on the TV.
    const lop = scoreLayout([flank[0]!, box(960 + 32, 640, 300, 320)], tvEnv, tvPlan);
    expect(lop.center).toBeLessThan(1);
    expect(lop.mirror).toBeLessThan(1);
    // Columns either side and a row above are three clusters, each judged on its own.
    const above = scoreLayout([...flank, box(700, 992, 100, 100), box(832, 992, 100, 100)], tvEnv, tvPlan);
    expect(above.structure).toBe(1);
  });

  it('marks down a small obstacle inside the cluster, by the share of its keep-out that is', () => {
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    expect(scoreLayout(u, env, plan).clear).toBe(1);
    const inside = envOf([obstacle('switch', rect(780, 780, 104, 104), 20)], SQUARE, { anchorY: 800 });
    expect(scoreLayout(u, inside, plan).clear).toBe(0);
    const half = envOf([obstacle('switch', rect(800, 912, 64, 40), 0)], SQUARE, { anchorY: 800 });
    expect(scoreLayout(u, half, plan).clear).toBeCloseTo(0.5, 10);
  });

  it('scores rows and columns that line up above a pinwheel', () => {
    const s = scoreLayout(grid, env, plan);
    expect(s).toMatchObject({ tidy: 1, structure: 1, outline: 1, mirror: 1, clear: 1 });
    // Four frames chasing each other round a hole: no straight cut separates them.
    const pinwheel = [box(600, 600, 232, 100), box(864, 600, 100, 232), box(732, 864, 232, 100), box(600, 732, 100, 232)];
    const p = scoreLayout(pinwheel, env, plan);
    expect(p.structure).toBe(0);
    expect(p.total).toBeLessThan(s.total);
  });

  it('never returns NaN, even for frames of no size', () => {
    for (const frames of [[box(5, 5, 0, 0), box(5, 5, 0, 0)], [box(0, 0, 0, 100), box(0, 132, 0, 100)], [box(0, 0, 100, 0), box(132, 0, 100, 0)]]) {
      const zero = envOf([], rect(0, 0, 0, 0), { gap: 0 });
      const s = scoreLayout(frames, zero, { ...plan, region: zero.zone });
      for (const term of SCORE_TERMS) expect(Number.isNaN(s[term])).toBe(false);
      expect(Number.isNaN(s.total)).toBe(false);
    }
  });
});
