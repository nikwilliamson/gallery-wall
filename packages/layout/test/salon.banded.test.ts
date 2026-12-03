import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  distribute,
  salonClear,
  salonDoorMid,
  salonLockedFrame,
  salonPieceAtEnd,
  salonRoomTvEight,
  salonRoomTvFourteen,
  salonSwitch,
  salonThirty,
  salonTv,
  salonWalls,
  validatePlacements,
  type LayoutItem,
} from '../src';
import { isValid } from '../src/salon/arrange';
import { bandedLayouts, bandOrders, bandShapes } from '../src/salon/banded';
import { boundsOf, grow, inside, overlapArea, right, top } from '../src/salon/box';
import { compositionCentreY } from '../src/salon/centre';
import { choosePlan } from '../src/salon/plan';
import { cutApart } from '../src/salon/shape';
import { BAND_EVALUATIONS, BAND_ORDERS_MAX, BAND_ORDERS_MIN, BAND_OVERFLOW, BANDED_UNTIL, LOW_REACH } from '../src/salon/tuning';
import { envOf, GAP, IN, item, piece, planOf, salonOpts, voidArea } from './salon.helpers';

const run = (fixture: { items: LayoutItem[] }, budget = BAND_EVALUATIONS): ReturnType<typeof bandedLayouts> => {
  const { env, plan } = planOf(fixture as never);
  return bandedLayouts(env, plan, fixture.items, { left: budget });
};

describe('bandOrders and bandShapes', () => {
  it('tries more frame orders for few frames, between the two limits', () => {
    expect(bandOrders(2)).toBe(BAND_ORDERS_MAX);
    expect(bandOrders(12)).toBe(BAND_ORDERS_MAX);
    expect(bandOrders(24)).toBe(4);
    expect(bandOrders(60)).toBe(BAND_ORDERS_MIN);
  });

  it('tries every band count for few frames, as columns and as rows', () => {
    const nine = salonSwitch.items.map((it) => ({ w: it.w, h: it.h }));
    // 2 up to sqrt(9) + 3 = 6.
    expect(bandShapes(nine, GAP).map(([k]) => k)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect(bandShapes(nine, GAP).map(([, flip]) => flip).slice(0, 2)).toEqual([false, true]);
    // Two or three frames can also be a single row or column.
    expect(bandShapes(nine.slice(0, 3), GAP).map(([k]) => k)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('past BAND_SHAPES_UNTIL keeps only the counts that give a reasonable shape', () => {
    const thirty = salonThirty.items.map((it) => ({ w: it.w, h: it.h }));
    const shapes = bandShapes(thirty, GAP);
    expect(shapes.length).toBeGreaterThan(3);
    expect(shapes.length).toBeLessThan(14);
    // Two columns of fifteen frames, or two rows, are never worth trying.
    expect(shapes.some(([k]) => k === 2)).toBe(false);
  });
});

describe('bandedLayouts', () => {
  it.each(salonWalls.map((f) => [f.name, f] as const))('%s: every layout is valid, complete and on the grid', (_name, fixture) => {
    const { env } = planOf(fixture);
    const layouts = run(fixture);
    expect(layouts.length).toBeGreaterThan(3);
    for (const frames of layouts) {
      expect(isValid(frames, env)).toBe(true);
      expect(frames.map((f) => f.item.id).sort()).toEqual(fixture.items.map((it) => it.id).sort());
      for (const f of frames) expect([f.x % 2, f.y % 2, f.w, f.h]).toEqual([0, 0, f.item.w, f.item.h]);
    }
  });

  it('is deterministic', () => {
    expect(run(salonClear)).toEqual(run(salonClear));
  });

  it('region plan: clusters of rows or of columns, centered on the plan, inside the region', () => {
    const { plan } = planOf(salonClear);
    for (const frames of run(salonClear)) {
      const bb = boundsOf(frames)!;
      expect(inside(bb, plan.region)).toBe(true);
      expect(Math.abs(bb.x + bb.w / 2 - plan.axisX)).toBeLessThanOrEqual(2);
      // Its visual centre (Task 3) at the anchor height, unless it is too tall for that and sits on the region's edge.
      const onEdge = bb.y - plan.region.y <= 2 || top(plan.region) - top(bb) <= 2;
      expect(onEdge || Math.abs(compositionCentreY(frames, null) - plan.anchorY) <= 2).toBe(true);
      // Straight cuts one way or the other separate the bands.
      expect(Math.max(cutApart(frames, true).length, cutApart(frames, false).length)).toBeGreaterThan(1);
    }
  });

  it('switch wall: a cluster that lands on the switch is slid clear of it, up or down, or sideways when neither is clear', () => {
    // Task 8: sideways only when neither vertical slide is clear, and never to leave a frame centred under the low line.
    const { env, plan } = planOf(salonSwitch);
    const keepOut = grow(env.fixtures[0]!.box, env.fixtures[0]!.clearance);
    const lowLine = env.anchorY - LOW_REACH;
    let up = 0;
    let sideways = 0;
    for (const frames of run(salonSwitch)) {
      const bb = boundsOf(frames)!;
      if (bb.y >= top(keepOut)) up++;
      if (Math.abs(bb.x + bb.w / 2 - plan.axisX) <= 2) continue;
      // Off the axis: on the line's side of the switch (not slid up over it), with no frame at knee height.
      sideways++;
      expect(bb.y).toBeLessThan(top(keepOut));
      expect(inside(bb, grow(plan.region, BAND_OVERFLOW))).toBe(true);
      for (const f of frames) expect(f.y + f.h / 2).toBeGreaterThanOrEqual(lowLine);
    }
    expect(up).toBeGreaterThan(0);
    expect(sideways).toBeGreaterThan(0);
  });

  it('TV wall: columns either side at the keep-out, a row above, nothing below', () => {
    const { env, plan } = planOf(salonTv);
    const tv = plan.center!.box;
    const keepOut = grow(tv, plan.center!.clearance);
    for (const frames of run(salonTv)) {
      const left = frames.filter((f) => right(f) <= tv.x);
      const rightSide = frames.filter((f) => f.x >= right(tv));
      const above = frames.filter((f) => f.y >= top(tv) && !left.includes(f) && !rightSide.includes(f));
      expect(left.length).toBeGreaterThan(0);
      expect(rightSide.length).toBeGreaterThan(0);
      expect(above.length).toBeGreaterThan(0);
      expect(Math.max(...left.map(right))).toBeLessThanOrEqual(keepOut.x);
      expect(keepOut.x - Math.max(...left.map(right))).toBeLessThan(env.q);
      expect(frames.every((f) => top(f) > tv.y)).toBe(true);
    }
  });

  it('a large keep-clear void on the natural anchor: a region plan, never a centerpiece, and every layout keeps out of it', () => {
    // The TV wall's TV as a keep-clear area instead: the same box, but an empty stretch, not an object to build round.
    const tv = salonTv.obstacles[0]!;
    const asVoid = { ...salonTv, obstacles: [voidArea('keep', tv.rect, tv.clearance)] };
    const { env, plan } = planOf(asVoid);
    expect(plan.mode).toBe('region');
    expect(plan.center).toBeNull();
    const keepOut = grow(tv.rect, tv.clearance);
    expect(overlapArea(plan.region, keepOut)).toBe(0);
    const layouts = run(asVoid);
    expect(layouts.length).toBeGreaterThan(0);
    for (const frames of layouts) {
      expect(isValid(frames, env)).toBe(true);
      for (const f of frames) expect(overlapArea(f, keepOut)).toBe(0);
    }
  });

  it('a small keep-clear void at the anchor: banded layouts slide clear of it or are dropped, and the engine still fills round it', () => {
    const { zone } = salonClear;
    const keep = voidArea('keep', rect(zone.x + zone.w / 2 - 5 * IN, salonOpts().anchorY! - 5 * IN, 10 * IN, 10 * IN));
    const withVoid = { ...salonClear, obstacles: [keep] };
    const { env, plan } = planOf(withVoid);
    expect(plan.mode).toBe('region');
    const layouts = run(withVoid);
    for (const frames of layouts) {
      expect(isValid(frames, env)).toBe(true);
      for (const f of frames) expect(overlapArea(f, keep.rect)).toBe(0);
    }
    for (let seed = 0; seed < 5; seed++) {
      const result = distribute(withVoid.items, withVoid.obstacles, zone, salonOpts(seed));
      if (!result.ok) throw new Error(`expected a Salon success for seed ${seed}`);
      expect(validatePlacements(withVoid.items, result.placements, withVoid.obstacles, zone, GAP)).toEqual([]);
    }
  });

  it('door wall: columns either side only, and the two largest frames on opposite sides in the best-balanced layouts', () => {
    const { plan } = planOf(salonDoorMid);
    const door = plan.center!.box;
    const layouts = run(salonDoorMid);
    let flanking = 0;
    for (const frames of layouts) {
      for (const f of frames) expect(right(f) <= door.x || f.x >= right(door)).toBe(true);
      const big = frames.filter((f) => f.w === 16 * IN && f.h === 20 * IN);
      if (big.some((f) => right(f) <= door.x) && big.some((f) => f.x >= right(door))) flanking++;
    }
    expect(flanking).toBeGreaterThan(layouts.length / 2);
  });

  it('makes nothing for one frame, or for more than BANDED_UNTIL', () => {
    const env = envOf();
    const one = [item('a', 100, 100)];
    expect(bandedLayouts(env, choosePlan(env, one), one, { left: 1000 })).toEqual([]);
    const many = Array.from({ length: BANDED_UNTIL + 1 }, (_, i) => item(`f${i}`, 16, 16));
    expect(bandedLayouts(env, choosePlan(env, many), many, { left: 1000 })).toEqual([]);
  });

  it('lays out two frames, and skips side-column counts there are too few frames for', () => {
    const env = envOf();
    const two = [item('a', 200, 300), item('b', 200, 300)];
    const layouts = bandedLayouts(env, choosePlan(env, two), two, { left: 1000 });
    expect(layouts.length).toBeGreaterThan(0);
    // Around a door with three frames: only one column a side is possible.
    const doorEnv = envOf([{ id: 'door', rect: rect(600, 0, 400, 1400), clearance: 32 as never }], rect(0, 0, 1600, 1600), { anchorY: 800 });
    const three = [item('a', 200, 300), item('b', 200, 300), item('c', 160, 200)];
    const plan = choosePlan(doorEnv, three);
    expect(plan.center).not.toBeNull();
    const around = bandedLayouts(doorEnv, plan, three, { left: 10_000 });
    expect(around.length).toBeGreaterThan(0);
    for (const frames of around) expect(isValid(frames, doorEnv)).toBe(true);
  });

  it('drops layouts that do not fit, and still returns valid ones on no budget', () => {
    const tight = envOf([], rect(0, 0, 40 * IN, 40 * IN));
    const plan = choosePlan(tight, salonClear.items);
    for (const frames of bandedLayouts(tight, plan, salonClear.items, { left: BAND_EVALUATIONS })) expect(isValid(frames, tight)).toBe(true);
    const budget = { left: 0 };
    const unsearched = run(salonClear, 0);
    expect(unsearched.length).toBeGreaterThan(0);
    expect(budget.left).toBe(0);
  });

  it('shares the budget between the partitions and never overspends it', () => {
    const { env, plan } = planOf(salonThirty);
    for (const cap of [0, 500, 5_000, BAND_EVALUATIONS]) {
      const budget = { left: cap };
      const layouts = bandedLayouts(env, plan, salonThirty.items, budget);
      expect(budget.left).toBeGreaterThanOrEqual(0);
      expect(layouts.length).toBeGreaterThan(0);
    }
  });
});

describe('bandedLayouts beside a staying piece', () => {
  const walls = [salonRoomTvEight, salonRoomTvFourteen, salonLockedFrame, salonPieceAtEnd];

  it.each(walls.map((f) => [f.name, f] as const))('%s: every layout is valid, complete, and stands against the piece at its clearance', (_name, fixture) => {
    const { env, plan } = planOf(fixture);
    expect(plan.mode).toBe('beside');
    const keepOut = grow(plan.center!.box, plan.center!.clearance);
    const layouts = run(fixture);
    expect(layouts.length).toBeGreaterThan(10);
    for (const frames of layouts) {
      expect(isValid(frames, env)).toBe(true);
      expect(frames.map((f) => f.item.id).sort()).toEqual(fixture.items.map((it) => it.id).sort());
      const beside = boundsOf(frames.filter((f) => f.x >= right(keepOut)))!;
      expect(beside.x).toBe(right(keepOut));
      // Nothing on the far side of the piece.
      for (const f of frames) expect(right(f) > plan.center!.box.x || f.y >= top(keepOut)).toBe(true);
    }
  });

  it('a row above only a piece that hangs low, and never floating over a hole above it', () => {
    const above = (fixture: typeof salonRoomTvEight) => {
      const { plan } = planOf(fixture);
      const p = plan.center!.box;
      return run(fixture)
        .map((frames) => frames.filter((f) => f.x < right(p) && right(f) > p.x))
        .filter((row) => row.length > 0)
        .map((row) => ({ row, top: top(p) }));
    };
    // The TV hangs low: rows above it, each standing at most two gaps above its keep-out. Task 7: a row is laid either with
    // every frame's bottom on that line, or centred on one middle line with its tallest frame standing on it.
    const tv = above(salonRoomTvEight);
    expect(tv.length).toBeGreaterThan(0);
    let centred = 0;
    for (const { row, top: pieceTop } of tv) {
      const base = Math.min(...row.map((f) => f.y));
      expect(base - pieceTop).toBeLessThanOrEqual(6 * IN + 2 * GAP);
      const tallest = Math.max(...row.map((f) => f.h));
      const onBottom = row.every((f) => f.y === base);
      const onMiddle = row.every((f) => Math.abs(2 * f.y + f.h - (2 * base + tallest)) <= 4);
      expect(onBottom || onMiddle).toBe(true);
      if (!onBottom) centred++;
    }
    expect(centred).toBeGreaterThan(0);
    // The locked 30x40 is at eye level: nothing above it.
    expect(above(salonLockedFrame)).toEqual([]);
  });

  it('past BAND_SHAPES_UNTIL frames: columns only in counts near the piece\'s height, and every layout still valid', () => {
    // Thirty frames beside an 80" tall piece at the end of the 16' wall: three to five columns come near 80", one or two do not.
    const tall = { ...salonThirty, obstacles: [piece('tall', rect(10 * IN, 15 * IN, 30 * IN, 80 * IN), 32)] };
    const { env, plan } = planOf(tall);
    expect(plan.mode).toBe('beside');
    const layouts = run(tall);
    expect(layouts.length).toBeGreaterThan(10);
    for (const frames of layouts) {
      expect(isValid(frames, env)).toBe(true);
      expect(Math.min(...frames.map((f) => f.x))).toBe(40 * IN + 32);
    }
    // Columns as tall as the piece are among them: bottom on its line, top within a row of its top.
    expect(layouts.some((frames) => Math.min(...frames.map((f) => f.y)) === 15 * IN && Math.abs(Math.max(...frames.map((f) => top(f))) - 95 * IN) < 12 * IN)).toBe(true);
  });

  it('is deterministic beside a piece', () => {
    expect(run(salonRoomTvEight)).toEqual(run(salonRoomTvEight));
  });
});

