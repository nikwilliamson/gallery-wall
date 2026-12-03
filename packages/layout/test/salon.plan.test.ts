import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { fixtures, salonLockedFrame, salonPieceAtEnd, salonPieceCentered, salonRoomTvEight, salonTv, salonWalls, salonWindow, salonSofa } from '../src';
import { basePlan, choosePlan, makeEnv, regionValue, rowAbove } from '../src/salon/plan';
import { LARGE_OBSTACLE_AREA, TARGET_FILLS } from '../src/salon/tuning';
import { envOf, IN, item, obstacle, piece, planOf, SQUARE, voidArea, withoutRoles } from './salon.helpers';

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

  it('carries the piece role onto the fixture', () => {
    const env = envOf([obstacle('door', rect(0, 0, 192, 192)), piece('tv', rect(0, 0, 192, 192)), voidArea('keep', rect(0, 0, 192, 192))]);
    expect(env.fixtures.map((f) => [f.piece, f.void])).toEqual([
      [false, false],
      [true, false],
      [false, true],
    ]);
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

describe('regionValue by fit', () => {
  const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

  it('with a need, counts a region\'s area only up to it, so two regions that both fit tie', () => {
    expect(regionValue(box(0, 0, 2000, 2000), 1000, 100, 100, 1e6)).toBe(1e6);
    expect(regionValue(box(0, 0, 1500, 1500), 750, 100, 100, 1e6)).toBe(1e6);
    expect(regionValue(box(0, 0, 1500, 1500), 750, 100, 100)).toBe(1500 * 1500); // without one, the whole area (Symmetric)
    // A strip too narrow for the cluster counts what a need-sized box clipped to it uses, not its height.
    expect(regionValue(box(0, 0, 20, 2000), 1000, 10, 10, 1e6)).toBe(20 * 1000);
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
    // A band from 50" to 62" covers the anchor: neither rectangle spans it, and the two frames fit either, so they tie on
    // fit and the one whose anchor is nearer 57" wins: above (62", 5" off), not the larger below (50", 7" off).
    const low = plan(['band', rect(-10, 50 * IN, 200 * IN, 12 * IN), 0]);
    expect(low.region).toEqual(rect(0, 62 * IN, 144 * IN, 34 * IN));
    expect(low.anchorY).toBe(62 * IN); // clamped into the region
    // Symmetric's basePlan, without a need, still takes the larger.
    const env = makeEnv([obstacle('band', rect(-10, 50 * IN, 200 * IN, 12 * IN), 0)], zone, { gap: sx(32), anchorY: sx(57 * IN) });
    expect(basePlan(env, frames).region).toEqual(rect(0, 0, 144 * IN, 50 * IN));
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

describe('choosePlan with a staying piece (docs/spikes/salon-locked.md)', () => {
  const frames = [item('a', 16 * IN, 20 * IN), item('b', 8 * IN, 10 * IN)];
  const zone = rect(0, 0, 144 * IN, 96 * IN);
  const planWith = (...obs: ReturnType<typeof obstacle>[]) => choosePlan(makeEnv(obs, zone, { gap: sx(32), anchorY: sx(57 * IN) }), frames);
  // A 24" x 24" piece on the wall's center line, hung high: centered on 74", its keep-out starts at 60" and misses the 57" anchor.
  const high = rect(60 * IN, 62 * IN, 24 * IN, 24 * IN);

  it('a wall with no piece is planned exactly as basePlan plans it, valuing regions by the frames\' need', () => {
    for (const f of fixtures.filter((x) => x.obstacles.every((o) => o.role !== 'piece'))) {
      const env = makeEnv(f.obstacles, f.zone, { gap: sx(32), anchorY: sx(57 * IN) });
      const need = f.items.reduce((s, it) => s + (it.w + 32) * (it.h + 32), 0) / TARGET_FILLS[1]!;
      expect(choosePlan(env, f.items)).toEqual(basePlan(env, f.items, need));
    }
  });

  it('a piece on the natural anchor is the centerpiece exactly as any large obstacle there is (the TV wall)', () => {
    const { plan } = planOf(salonTv);
    expect(salonTv.obstacles[0]!.role).toBe('piece');
    const plain = planOf({ ...salonTv, obstacles: withoutRoles(salonTv.obstacles) }).plan;
    expect({ ...plan, center: { ...plan.center, piece: false } }).toEqual(plain);
    expect(planOf(salonPieceCentered).plan).toMatchObject({ mode: 'centerpiece', axisX: 72 * IN, anchorY: 57 * IN });
  });

  it('a piece on the center line above the anchor, with room both sides, is the centerpiece, at its own mid-height', () => {
    const p = planWith(piece('mirror', high, 32));
    expect(p).toMatchObject({ mode: 'centerpiece', axisX: 72 * IN, anchorY: 74 * IN, region: zone });
    expect(p.center?.id).toBe('mirror');
    // The same rectangle as a plain obstacle or as a void is not: the cluster goes in the clear wall below it, as before.
    expect(planWith(obstacle('mirror', high, 32)).mode).toBe('region');
    expect(planWith(voidArea('mirror', high, 32)).mode).toBe('region');
  });

  it('of two pieces on the center line, the larger is the centerpiece, whichever comes first', () => {
    const low = piece('low', rect(62 * IN, 20 * IN, 20 * IN, 16 * IN), 32);
    const mirror = piece('mirror', high, 32);
    expect(planWith(low, mirror).center?.id).toBe('mirror');
    expect(planWith(mirror, low).center?.id).toBe('mirror');
  });

  it('not when another obstacle already holds the natural anchor, nor without room for a frame on both sides', () => {
    // A wide band across the anchor with no room beside it: rule one passes it over, and the piece above it may not take the anchor.
    const band = obstacle('band', rect(-10, 50 * IN, 200 * IN, 10 * IN), 0);
    expect(planWith(band, piece('mirror', high, 32)).mode).not.toBe('centerpiece');
    // A keep-clear void on the anchor holds it too.
    const hole = voidArea('hole', rect(64 * IN, 50 * IN, 16 * IN, 14 * IN));
    expect(planWith(hole, piece('mirror', high, 32)).mode).not.toBe('centerpiece');
    // A piece across nearly the whole wall leaves no room for the narrowest frame on one side.
    expect(planWith(piece('wide', rect(4 * IN, 62 * IN, 136 * IN, 20 * IN), 32)).mode).not.toBe('centerpiece');
  });

  it('beside: a piece at eye level whose keep-out bounds the region stands the cluster against it, on that side', () => {
    const left = planWith(piece('art', rect(10 * IN, 40 * IN, 30 * IN, 40 * IN), 32));
    expect(left).toMatchObject({ mode: 'beside', side: 1, axisX: 25 * IN });
    expect(left.region.x).toBe(40 * IN + 32);
    expect(left.center?.id).toBe('art');
    const rightSide = planWith(piece('art', rect(104 * IN, 40 * IN, 30 * IN, 40 * IN), 32));
    expect(rightSide).toMatchObject({ mode: 'beside', side: -1 });
    expect(rightSide.region.x + rightSide.region.w).toBe(104 * IN - 32);
    // The plain region plan is kept underneath: its region and anchor height.
    const env = makeEnv([piece('art', rect(10 * IN, 40 * IN, 30 * IN, 40 * IN), 32)], zone, { gap: sx(32), anchorY: sx(57 * IN) });
    const base = basePlan(env, frames);
    expect(left).toEqual({ ...base, mode: 'beside', axisX: 25 * IN, center: env.fixtures[0], side: 1 });
  });

  it('beside: not for a void, a plain obstacle, a piece off the anchor height, or one that does not bound the region', () => {
    const art = rect(10 * IN, 40 * IN, 30 * IN, 40 * IN);
    expect(planWith(obstacle('art', art, 32)).mode).toBe('region');
    expect(planWith(voidArea('art', art, 32)).mode).toBe('region');
    // Low on the wall, below the anchor height even with its clearance: furniture, not a partner.
    expect(planWith(piece('low', rect(10 * IN, 4 * IN, 30 * IN, 30 * IN), 32)).mode).toBe('region');
    // A small piece never steers the plan.
    expect(planWith(piece('small', rect(10 * IN, 50 * IN, 8 * IN, 10 * IN), 32)).mode).toBe('region');
    // A large piece away from the region: the region is bounded by the larger door keep-out.
    const door = obstacle('door', rect(100 * IN, 0, 40 * IN, 84 * IN), 48);
    const far = planWith(door, piece('art', rect(20 * IN, 72 * IN, 14 * IN, 14 * IN), 0));
    expect(far.mode).toBe('region');
  });

  it('the default room TV, hard against the left end of its area, is a piece the cluster stands beside', () => {
    const { plan } = planOf(salonRoomTvEight);
    expect(plan).toMatchObject({ mode: 'beside', side: 1 });
    expect(plan.center?.id).toBe('tv');
    // The stretch right of the TV's keep-out.
    expect(plan.region.x).toBe(2936 + 778 + 6 * IN);
    expect(planOf(salonLockedFrame).plan).toMatchObject({ mode: 'beside', side: 1 });
    expect(planOf(salonPieceAtEnd).plan).toMatchObject({ mode: 'beside', side: 1 });
  });

  it('basePlan, which Symmetric uses, never reads the piece role', () => {
    for (const f of [salonRoomTvEight, salonLockedFrame, salonPieceAtEnd]) {
      const env = makeEnv(f.obstacles, f.zone, { gap: sx(32), anchorY: sx(57 * IN) });
      const plain = makeEnv(withoutRoles(f.obstacles), f.zone, { gap: sx(32), anchorY: sx(57 * IN) });
      expect(basePlan(env, f.items)).toEqual({ ...basePlan(plain, f.items), center: null });
      expect(basePlan(env, f.items).mode).toBe('region');
    }
  });
});

describe('rowAbove', () => {
  const frames = [item('a', 8 * IN, 10 * IN)];
  const zone = rect(0, 0, 144 * IN, 96 * IN);
  const planWith = (...obs: ReturnType<typeof obstacle>[]) => {
    const env = makeEnv(obs, zone, { gap: sx(32), anchorY: sx(57 * IN) });
    return { env, plan: choosePlan(env, frames) };
  };

  it('a short centerpiece has a row above; a door does not; a region plan has no piece to go above', () => {
    const tv = planWith(obstacle('tv', rect(48 * IN, 44 * IN, 48 * IN, 28 * IN), 32));
    expect(rowAbove(tv.env, tv.plan, frames)).toBe(true);
    const door = planWith(obstacle('door', rect(54 * IN, 0, 36 * IN, 80 * IN), 32));
    expect(rowAbove(door.env, door.plan, frames)).toBe(false);
    const clear = planWith();
    expect(rowAbove(clear.env, clear.plan, frames)).toBe(false);
  });

  it('beside a piece, only when the piece hangs low: its middle under the anchor height', () => {
    const low = planWith(piece('tv', rect(4 * IN, 30 * IN, 48 * IN, 28 * IN), 96));
    expect(low.plan.mode).toBe('beside');
    expect(rowAbove(low.env, low.plan, frames)).toBe(true);
    const eye = planWith(piece('art', rect(4 * IN, 43 * IN, 48 * IN, 28 * IN), 32));
    expect(eye.plan.mode).toBe('beside');
    expect(rowAbove(eye.env, eye.plan, frames)).toBe(false);
  });
});
