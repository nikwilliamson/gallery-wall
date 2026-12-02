import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { salonWalls, salonWindow, salonSofa } from '../src';
import { choosePlan, makeEnv } from '../src/salon/plan';
import { LARGE_OBSTACLE_AREA } from '../src/salon/tuning';
import { envOf, IN, item, obstacle, planOf, SQUARE, voidArea } from './salon.helpers';

describe('makeEnv', () => {
  it('normalizes the options once', () => {
    const env = makeEnv([], SQUARE, { gap: sx(-8), quantum: sx(0) });
    expect(env.gap).toBe(0);
    expect(env.q).toBe(1);
    expect(env.anchorY).toBe(50 * IN); // default: the zone's vertical center
    expect(makeEnv([], SQUARE, { gap: sx(32) }).q).toBe(2);
    expect(makeEnv([], SQUARE, { gap: sx(32), quantum: sx(4) }).q).toBe(4);
  });

  it('clamps the anchor height into the zone', () => {
    expect(makeEnv([], SQUARE, { gap: sx(0), anchorY: sx(-50) }).anchorY).toBe(0);
    expect(makeEnv([], SQUARE, { gap: sx(0), anchorY: sx(5000) }).anchorY).toBe(100 * IN);
    expect(makeEnv([], SQUARE, { gap: sx(0), anchorY: sx(300) }).anchorY).toBe(300);
  });

  it('carries the void role onto the fixture', () => {
    const env = envOf([obstacle('door', rect(0, 0, 192, 192)), voidArea('keep', rect(0, 0, 192, 192))]);
    expect(env.fixtures.map((f) => f.void)).toEqual([false, true]);
  });

  it('marks obstacles of a square foot or more as large', () => {
    const env = envOf([
      obstacle('switch', rect(0, 0, 44, 72), 48),
      obstacle('foot', rect(0, 0, 192, 192), 48),
      obstacle('almost', rect(0, 0, 192, 191), 48),
    ]);
    expect(LARGE_OBSTACLE_AREA).toBe(192 * 192);
    expect(env.fixtures.map((f) => f.large)).toEqual([false, true, false]);
    expect(env.fixtures[0]).toMatchObject({ id: 'switch', clearance: 48 });
  });
});

describe('choosePlan on the eight walls', () => {
  it('builds around the TV and the mid-wall door, and picks a region elsewhere', () => {
    expect(salonWalls.map((f) => planOf(f).plan.mode)).toEqual([
      'region',
      'centerpiece',
      'region',
      'region',
      'region',
      'region',
      'centerpiece',
      'region',
    ]);
  });

  it('uses the whole zone when nothing large is in it, centered at the anchor height', () => {
    const { env, plan } = planOf(salonWalls[0]!);
    expect(plan.region).toEqual(env.zone);
    expect(plan.axisX).toBe(72 * IN);
    expect(plan.anchorY).toBe(57 * IN);
    expect(plan.center).toBeNull();
  });

  it('centers a centerpiece plan on the obstacle', () => {
    const { env, plan } = planOf(salonWalls[1]!);
    expect(plan.center?.id).toBe('tv');
    expect(plan.axisX).toBe(72 * IN);
    expect(plan.region).toEqual(env.zone);
  });

  it('window wall: the region is the clear rectangle right of the window', () => {
    const { env, plan } = planOf(salonWindow);
    const window = salonWindow.obstacles[0]!;
    const keepOutRight = window.rect.x + window.rect.w + window.clearance;
    expect(plan.region).toEqual({ x: keepOutRight, y: env.zone.y, w: env.zone.x + env.zone.w - keepOutRight, h: env.zone.h });
    expect(plan.axisX).toBe(plan.region.x + plan.region.w / 2);
  });

  it('sofa wall: the region is the rectangle above the sofa and the axis is the sofa', () => {
    const { env, plan } = planOf(salonSofa);
    const sofa = salonSofa.obstacles[0]!;
    const keepOutTop = sofa.rect.y + sofa.rect.h + sofa.clearance;
    expect(plan.region).toEqual({ x: env.zone.x, y: keepOutTop, w: env.zone.w, h: env.zone.y + env.zone.h - keepOutTop });
    expect(plan.axisX).toBe(sofa.rect.x + sofa.rect.w / 2);
    expect(plan.anchorY).toBe(57 * IN);
  });
});

describe('choosePlan rules', () => {
  const frames = [item('a', 16 * IN, 20 * IN), item('b', 8 * IN, 10 * IN)];
  const zone = rect(0, 0, 144 * IN, 96 * IN);
  const plan = (...obs: Parameters<typeof obstacle>[]) =>
    choosePlan(makeEnv(obs.map((o) => obstacle(...o)), zone, { gap: sx(32), anchorY: sx(57 * IN) }), frames);

  it('an off-center sofa pulls the axis to itself', () => {
    const p = plan(['sofa', rect(10 * IN, 0, 80 * IN, 30 * IN), 48]);
    expect(p.mode).toBe('region');
    expect(p.region.y).toBe(30 * IN + 48);
    expect(p.axisX).toBe(50 * IN);
  });

  it('a narrow piece of furniture under the region does not', () => {
    const p = plan(['table', rect(10 * IN, 0, 40 * IN, 30 * IN), 48]);
    expect(p.region.y).toBe(30 * IN + 48);
    expect(p.axisX).toBe(72 * IN);
  });

  it('of two pieces of furniture under the region, the wider sets the axis', () => {
    const p = plan(['a', rect(0, 0, 60 * IN, 30 * IN), 48], ['b', rect(64 * IN, 0, 80 * IN, 30 * IN), 48]);
    expect(p.axisX).toBe(104 * IN);
  });

  it('an obstacle on the anchor with no room on one side is not a centerpiece', () => {
    // Covers the natural anchor (72", 57") but leaves only 4" at its left.
    const p = plan(['wide', rect(4 * IN, 40 * IN, 80 * IN, 30 * IN), 0]);
    expect(p.mode).toBe('region');
  });

  it('of two obstacles on the anchor, the larger is the centerpiece', () => {
    const p = plan(['small', rect(66 * IN, 51 * IN, 12 * IN, 12 * IN), 0], ['big', rect(60 * IN, 45 * IN, 24 * IN, 24 * IN), 0]);
    expect(p.center?.id).toBe('big');
    const q = plan(['big', rect(60 * IN, 45 * IN, 24 * IN, 24 * IN), 0], ['small', rect(66 * IN, 51 * IN, 12 * IN, 12 * IN), 0]);
    expect(q.center?.id).toBe('big');
  });

  it('a large void on the anchor is not a centerpiece, but the same rectangle as an obstacle is', () => {
    const tv = rect(56 * IN, 40 * IN, 32 * IN, 30 * IN);
    expect(plan(['tv', tv, 48]).mode).toBe('centerpiece');
    const keepClear = choosePlan(makeEnv([voidArea('keep', tv, 48)], zone, { gap: sx(32), anchorY: sx(57 * IN) }), frames);
    expect(keepClear.mode).toBe('region');
    expect(keepClear.center).toBeNull();
    // It still cuts the region: the cluster lives to one side of it.
    expect(keepClear.region.x === 88 * IN + 48 || keepClear.region.x + keepClear.region.w === 56 * IN - 48).toBe(true);
  });

  it('a wide void under the region does not set the axis the way furniture does', () => {
    const rectUnder = rect(10 * IN, 0, 80 * IN, 30 * IN);
    expect(plan(['sofa', rectUnder, 48]).axisX).toBe(50 * IN);
    const p = choosePlan(makeEnv([voidArea('keep', rectUnder, 48)], zone, { gap: sx(32), anchorY: sx(57 * IN) }), frames);
    expect(p.region.y).toBe(30 * IN + 48);
    expect(p.axisX).toBe(72 * IN);
  });

  it('a small obstacle on the anchor never steers the plan', () => {
    const p = plan(['switch', rect(72 * IN - 22, 57 * IN - 36, 44, 72), 48]);
    expect(p.mode).toBe('region');
    expect(p.region).toEqual(zone);
  });

  it('prefers a region that spans the anchor height over a larger one that does not', () => {
    // A band across the wall from 20" to 50": below it 144 x 20, above it 144 x 46 spanning 57".
    const high = plan(['band', rect(-10, 20 * IN, 200 * IN, 30 * IN), 0]);
    expect(high.region).toEqual(rect(0, 50 * IN, 144 * IN, 46 * IN));
    // A band from 50" to 62" covers the anchor: neither rectangle spans it, so the larger (below) wins.
    const low = plan(['band', rect(-10, 50 * IN, 200 * IN, 12 * IN), 0]);
    expect(low.region).toEqual(rect(0, 0, 144 * IN, 50 * IN));
    expect(low.anchorY).toBe(50 * IN); // clamped into the region
  });

  it('marks down a region too small for the largest frame', () => {
    // Two frames 16" wide, so the 15" strip left of the block cannot hold them and there is no
    // room for a centerpiece. The strip is 15" x 96"; the pocket on the right is 30" x 20" at eye
    // level. The strip has more than twice the area but counts at a quarter of it.
    const wide = [item('a', 16 * IN, 20 * IN), item('b', 16 * IN, 10 * IN)];
    const obs = [
      obstacle('block', rect(15 * IN, -10, 99 * IN, 200 * IN)),
      obstacle('below', rect(114 * IN, -10, 40 * IN, 47 * IN + 10)),
      obstacle('above', rect(114 * IN, 67 * IN, 40 * IN, 100 * IN)),
    ];
    const p = choosePlan(makeEnv(obs, zone, { gap: sx(32), anchorY: sx(57 * IN) }), wide);
    expect(p.mode).toBe('region');
    expect(p.region).toEqual(rect(114 * IN, 47 * IN, 30 * IN, 20 * IN));
    // With frames that fit the strip, the strip's area wins.
    const narrow = [item('a', 12 * IN, 20 * IN), item('b', 15 * IN, 10 * IN)];
    const q = choosePlan(makeEnv(obs.slice(1), zone, { gap: sx(32), anchorY: sx(57 * IN) }), narrow);
    expect(q.region.w).toBeGreaterThan(30 * IN);
  });

  it('ignores a large obstacle that lies outside the zone', () => {
    const p = plan(['outside', rect(500 * IN, 0, 50 * IN, 50 * IN), 48]);
    expect(p.region).toEqual(zone);
  });

  it('falls back to the zone when large obstacles cover all of it', () => {
    const p = plan(['all', rect(-100, -100, 160 * IN, 120 * IN), 0]);
    expect(p.mode).toBe('region');
    expect(p.region).toEqual(zone);
    expect(p.axisX).toBe(72 * IN);
  });
});
