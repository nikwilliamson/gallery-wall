import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { salonDoorMid, salonNarrow, salonTv } from '../src';
import { inside } from '../src/salon/box';
import type { Fixture } from '../src/salon/plan';
import { centerTargets, haloArea, regionTarget } from '../src/salon/targets';
import { envOf, GAP, IN, item, obstacle, planOf, SQUARE } from './salon.helpers';

describe('haloArea', () => {
  it('adds half a gap around every frame', () => {
    expect(haloArea([item('a', 100, 200), item('b', 50, 50)], 20)).toBe(120 * 220 + 70 * 70);
    expect(haloArea([], 20)).toBe(0);
  });
});

describe('regionTarget', () => {
  const env = envOf([], SQUARE, { anchorY: 60 * IN });
  const plan = { mode: 'region' as const, region: SQUARE, axisX: 50 * IN, anchorY: 60 * IN, center: null };

  it('has the asked area and proportions, on the grid, centered on the anchor', () => {
    const need = (40 * IN + GAP) * (20 * IN + GAP);
    const t = regionTarget(env, plan, need, (40 * IN + GAP) / (20 * IN + GAP));
    expect(t).toEqual({ x: 30 * IN, y: 50 * IN, w: 40 * IN, h: 20 * IN });
  });

  it('is clipped to the region and keeps its area by growing the other way', () => {
    const { env: narrowEnv, plan: narrowPlan } = planOf(salonNarrow);
    const need = haloArea(salonNarrow.items, GAP);
    const t = regionTarget(narrowEnv, narrowPlan, need, 1.8);
    expect(t.w).toBe(narrowPlan.region.w);
    expect(t.h).toBeGreaterThan(t.w);
    expect(inside(t, narrowPlan.region)).toBe(true);
    // Clipped the other way: a low, wide region.
    const low = { ...plan, region: rect(0, 0, 100 * IN, 10 * IN), anchorY: 5 * IN };
    const u = regionTarget(env, low, need, 0.5);
    expect(u.h).toBe(10 * IN);
    expect(u.w).toBeGreaterThan(u.h);
    expect(inside(u, low.region)).toBe(true);
  });

  it('never exceeds a region that is too small on both axes', () => {
    const tiny = { ...plan, region: rect(0, 0, 10 * IN, 10 * IN), axisX: 5 * IN, anchorY: 5 * IN };
    expect(regionTarget(env, tiny, 1e9, 1)).toEqual({ x: 0, y: 0, w: 10 * IN, h: 10 * IN });
  });

  it('is pushed back inside when the anchor is near the region edge', () => {
    const off = { ...plan, axisX: 2 * IN, anchorY: 99 * IN };
    const t = regionTarget(env, off, 400 * IN * IN, 1);
    expect(t.x).toBe(0);
    expect(t.y + t.h).toBe(100 * IN);
  });

  it('stays on an odd quantum grid and has a size of at least one quantum', () => {
    const odd = envOf([], rect(3, 5, 1000, 1000), { quantum: 4 });
    const p = { ...plan, region: odd.zone, axisX: 503, anchorY: 505 };
    const t = regionTarget(odd, p, 0, 1);
    expect([t.w, t.h]).toEqual([4, 4]);
    expect([t.x % 4, t.y % 4]).toEqual([0, 0]);
  });
});

describe('centerTargets', () => {
  it('TV: a side box as tall as the TV plus a band above it as wide as the TV', () => {
    const { env, plan } = planOf(salonTv);
    const tv = plan.center!;
    const bySize = [...salonTv.items].sort((a, b) => b.w * b.h - a.w * a.h);
    const [side, band, ...more] = centerTargets(env, tv, plan.anchorY, haloArea(salonTv.items, GAP), 16 * IN, bySize);
    expect(more).toEqual([]);
    // One 16" column on each side of the TV's keep-out; as tall as the TV, on the 1/8" grid.
    expect(side!.x).toBe(tv.box.x - tv.clearance - 16 * IN);
    expect(side!.w).toBe(tv.box.w + 2 * tv.clearance + 2 * 16 * IN);
    expect(side!.y).toBe(tv.box.y + 1); // 657 rounded up to the grid
    expect(side!.y + side!.h).toBe(tv.box.y + tv.box.h - 1);
    // The band starts at the top of the keep-out (1199, rounded up to the grid) and is as tall as
    // the tallest frame the columns leave over: the 12" x 12".
    expect(band).toEqual({ x: tv.box.x, y: tv.box.y + tv.box.h + tv.clearance + 1, w: tv.box.w, h: 12 * IN });
  });

  it('door: with more room beside it than the frames need, a shorter box about the anchor and no band', () => {
    const { env, plan } = planOf(salonDoorMid);
    const door = plan.center!;
    const need = haloArea(salonDoorMid.items, GAP);
    const column = 34 * IN; // two frames wide
    const targets = centerTargets(env, door, plan.anchorY, need, column, salonDoorMid.items);
    expect(targets).toHaveLength(1);
    const side = targets[0]!;
    expect(side.h).toBeLessThan(door.box.h);
    expect(Math.abs(side.y + side.h / 2 - plan.anchorY)).toBeLessThanOrEqual(2);
    // The two columns together hold what the frames need, to within the grid rounding.
    expect(Math.abs(2 * column * side.h - need)).toBeLessThanOrEqual(2 * column * 4);
    expect(side.w).toBe(door.box.w + 2 * door.clearance + 2 * column);

    // One 16" column per side is not enough, but a door is door-height: no band above it, side columns only.
    const single = centerTargets(env, door, plan.anchorY, need, 16 * IN, salonDoorMid.items);
    expect(single).toHaveLength(1);
    expect(single[0]!.w).toBe(door.box.w + 2 * door.clearance + 2 * 16 * IN);
  });

  it('a short obstacle gets a band above it when the columns cannot hold every frame; a tall one does not', () => {
    const frames = [item('a', 20 * IN, 20 * IN), item('b', 20 * IN, 20 * IN), item('c', 20 * IN, 20 * IN), item('d', 8 * IN, 8 * IN)];
    const bySize = [...frames].sort((a, b) => b.w * b.h - a.w * a.h);
    const targetsFor = (h: number): number => {
      const box = rect(40 * IN, 10 * IN, 20 * IN, h * IN);
      const center: Fixture = { id: 'c', box, clearance: 0, large: true, void: false };
      return centerTargets(envOf([obstacle('c', box)]), center, 50 * IN, 1e9, 20 * IN, bySize).length;
    };
    // A huge `need` takes the "columns cannot hold every frame" branch: two 22" frames fit a column, the third is left over.
    expect(targetsFor(30)).toBe(2);
    expect(targetsFor(60)).toBe(1);
  });

  it('clamps the column width to the room beside the obstacle', () => {
    const box = rect(40 * IN, 40 * IN, 50 * IN, 20 * IN);
    const center: Fixture = { id: 'c', box, clearance: 0, large: true, void: false };
    const env = envOf([obstacle('c', box)]);
    const [side] = centerTargets(env, center, 50 * IN, 1e9, 30 * IN, [item('a', 5 * IN, 5 * IN)]);
    // Only 10" on the right, so 10" columns on both sides.
    expect(side).toMatchObject({ x: 30 * IN, w: 70 * IN });
  });

  it('adds no band when nothing fits above', () => {
    const box = rect(40 * IN, 40 * IN, 20 * IN, 58 * IN);
    const center: Fixture = { id: 'c', box, clearance: 0, large: true, void: false };
    const env = envOf([obstacle('c', box)]);
    const frames = [item('a', 30 * IN, 30 * IN), item('b', 30 * IN, 30 * IN), item('c', 30 * IN, 30 * IN)];
    // 10" columns hold none of the 30" frames, and only 2" is free above the obstacle.
    expect(centerTargets(env, center, 50 * IN, 1e9, 10 * IN, frames)).toHaveLength(1);
  });
});

describe('centerTargets beside a piece', () => {
  // A 30" x 20" piece near the left of the zone, its middle under the anchor height, 2" clearance.
  const box = rect(10 * IN, 40 * IN, 30 * IN, 20 * IN);
  const center: Fixture = { id: 'p', box, clearance: 32, large: true, void: false, piece: true };
  const env = envOf([obstacle('p', box, 32)]);
  const frames = [item('a', 20 * IN, 20 * IN), item('b', 20 * IN, 20 * IN), item('c', 20 * IN, 20 * IN), item('d', 8 * IN, 8 * IN)];

  it('has one column, on the open side only, and the band over the piece when it hangs low', () => {
    const [side, band] = centerTargets(env, center, 57 * IN, 1e9, 20 * IN, frames, 1);
    // From the keep-out's left edge to one 20" column past its right edge.
    expect(side).toMatchObject({ x: 10 * IN - 32, w: 30 * IN + 64 + 20 * IN });
    expect(band).toMatchObject({ x: 10 * IN, w: 30 * IN });
    const [left] = centerTargets(env, center, 57 * IN, 1e9, 20 * IN, frames, -1);
    // On the left there are only 8" between the zone's edge and the keep-out.
    expect(left).toMatchObject({ x: 0, w: 10 * IN - 32 + 30 * IN + 64 });
  });

  it('no band over a piece at eye level, and a box about the anchor when the column holds everything', () => {
    expect(centerTargets(env, center, 45 * IN, 1e9, 20 * IN, frames, 1)).toHaveLength(1);
    const [side] = centerTargets(env, center, 50 * IN, 10 * IN * 22 * IN, 22 * IN, frames, 1);
    expect(side!.h).toBe(10 * IN);
  });
});

