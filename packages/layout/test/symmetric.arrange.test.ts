import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { LayoutItem } from '../src';
import type { Box } from '../src/salon/box';
import type { Env, Fixture } from '../src/salon/plan';
import { arrange, type Frame } from '../src/symmetric/arrange';
import type { AxisCandidate } from '../src/symmetric/axis';
import { fillColumns } from '../src/symmetric/columns';
import { centerColumn, pairUp } from '../src/symmetric/pairing';
import { scoreArrangement } from '../src/symmetric/score';
import { SCORE_WEIGHTS } from '../src/symmetric/tuning';
import { envOf, IN, item, obstacle } from './salon.helpers';

const GAP = 2 * IN;
const ZONE = rect(0, 0, 144 * IN, 96 * IN);
const A2 = 2 * 72 * IN;
const clear = (region: Box = ZONE, a2 = A2): AxisCandidate => ({ a2, region, center: null });
const at = (frames: readonly Frame[] | null): Record<string, [number, number]> =>
  Object.fromEntries((frames ?? []).map((f) => [f.item.id, [f.x / IN, f.y / IN]]));

/** An anchor and pairs, sizes in inches; returns what `arrange` takes, with the side columns filled to `target` inches. */
function pieces(singles: ReadonlyArray<readonly [number, number]>, pairs: ReadonlyArray<readonly [number, number]>, target: number, gap = GAP) {
  const items: LayoutItem[] = [
    ...singles.map(([w, h], i) => item(`s${i + 1}`, w * IN, h * IN)),
    ...pairs.flatMap(([w, h], i) => [item(`l${i + 1}`, w * IN, h * IN), item(`r${i + 1}`, w * IN, h * IN)]),
  ];
  const pairing = pairUp(items);
  return { center: centerColumn(pairing.singles), columns: fillColumns(pairing.pairs, target * IN, gap) };
}

describe('arrange without a centerpiece', () => {
  const env = envOf([], ZONE, { anchorY: 57 * IN });

  it('centers the anchor on the axis and the anchor height, with columns outward at the gap and mirrored', () => {
    const { center, columns } = pieces([[24, 36]], [[16, 20], [11, 14], [8, 10]], 36);
    expect(at(arrange(env, clear(), center, columns))).toEqual({
      s1: [60, 39],
      // First column: 2" from the anchor's edge at 84", the 16x20 on top and the 11x14 centered under it.
      r1: [86, 55],
      r2: [88.5, 39],
      l1: [42, 55],
      l2: [44.5, 39],
      // Second column: 2" past the 16" column, centered on 57".
      r3: [104, 52],
      l3: [32, 52],
    });
  });

  it('with no singles puts the innermost columns half a gap either side of the axis', () => {
    const { center, columns } = pieces([], [[16, 20], [8, 10]], 20);
    expect(at(arrange(env, clear(), center, columns))).toEqual({ r1: [73, 47], l1: [55, 47], r2: [91, 52], l2: [45, 52] });
  });

  it('stacks two or three singles on the axis at the gap, and starts the columns past the widest', () => {
    const { center, columns } = pieces([[16, 20], [12, 12], [10, 8]], [[8, 10]], 44);
    // 12 + 2 + 20 + 2 + 8 = 44", centered on 57": 35" to 79", the largest in the middle.
    expect(at(arrange(env, clear(), center, columns))).toEqual({
      s3: [67, 35],
      s1: [64, 45],
      s2: [66, 67],
      r1: [82, 52],
      l1: [54, 52],
    });
  });

  it('slides up or down to sit inside the candidate’s clear rectangle', () => {
    const { center, columns } = pieces([[24, 36]], [[16, 20]], 36);
    // A rectangle from 50" up: the 36" anchor cannot be centered on 57" in it, so everything rides up 11".
    const frames = arrange(env, clear(rect(0, 50 * IN, 144 * IN, 46 * IN)), center, columns);
    expect(at(frames)).toMatchObject({ s1: [60, 50], r1: [86, 58], l1: [42, 58] });
  });

  it('uses the whole zone when it is taller than the rectangle, and gives up when taller than the zone', () => {
    const { center, columns } = pieces([[24, 36]], [], 36);
    expect(at(arrange(env, clear(rect(0, 50 * IN, 144 * IN, 20 * IN)), center, columns))).toEqual({ s1: [60, 39] });
    const low = envOf([], rect(0, 0, 144 * IN, 30 * IN), { anchorY: 15 * IN });
    expect(arrange(low, clear(low.zone), center, columns)).toBeNull();
  });

  it('keeps a column inside the zone when the anchor height is near its edge', () => {
    const high = envOf([], ZONE, { anchorY: 90 * IN });
    const { center, columns } = pieces([[24, 36]], [[16, 20]], 36);
    // Everything is centered as near to 90" as the 36" anchor allows: 78".
    expect(at(arrange(high, clear(), center, columns))).toEqual({ s1: [60, 60], r1: [86, 68], l1: [42, 68] });
  });

  it('rounds off-grid positions outward and upward, never under the gap', () => {
    // A 2 1/16" gap on the 1/8" grid: 84" + 2 1/16" rounds up to 86 1/8"; the stack gap rounds up too.
    const odd = envOf([], ZONE, { anchorY: 57 * IN, gap: 33 });
    const { center, columns } = pieces([[24, 36]], [[16, 10], [16, 10]], 36, 33);
    const frames = arrange(odd, clear(), center, columns)!;
    const r = frames.filter((f) => f.item.id.startsWith('r'));
    expect(r.map((f) => f.x)).toEqual([86 * IN + 2, 86 * IN + 2]);
    expect(Math.abs(r[0]!.y - r[1]!.y) - 10 * IN).toBe(34);
    for (const f of frames) expect([f.x % 2, f.y % 2]).toEqual([0, 0]);
  });
});

describe('arrange around a centerpiece', () => {
  // A 56" x 32" TV centered on (72", 57") with a 2" clearance.
  const tv: Fixture = { id: 'tv', box: rect(44 * IN, 41 * IN, 56 * IN, 32 * IN), clearance: 2 * IN, large: true, void: false };
  const around = (center: Fixture, a2 = A2): AxisCandidate => ({ a2, region: ZONE, center });
  const env = envOf([obstacle('tv', rect(44 * IN, 41 * IN, 56 * IN, 32 * IN), 2 * IN)], ZONE, { anchorY: 57 * IN });

  it('puts the columns its clearance from its sides, centered on its middle, and the single above it', () => {
    const { center, columns } = pieces([[24, 12]], [[16, 20], [8, 10]], 32);
    expect(at(arrange(env, around(tv), center, columns))).toEqual({
      s1: [60, 75],
      r1: [102, 53],
      r2: [106, 41],
      l1: [26, 53],
      l2: [30, 41],
    });
  });

  it('centers the columns on the centerpiece, not the anchor height, when the two are close', () => {
    const raised: Fixture = { ...tv, box: rect(44 * IN, 47 * IN, 56 * IN, 32 * IN) }; // middle at 63"
    const { center, columns } = pieces([], [[16, 20]], 32);
    expect(at(arrange(env, around(raised), center, columns))).toEqual({ r1: [102, 53], l1: [26, 53] });
  });

  it('centers the columns on the anchor height beside a door, whose middle is far below it', () => {
    const door: Fixture = { id: 'door', box: rect(50 * IN, 0, 44 * IN, 84 * IN), clearance: 3 * IN, large: true, void: false };
    const { center, columns } = pieces([], [[16, 20]], 84);
    expect(at(arrange(env, around(door), center, columns))).toEqual({ r1: [97, 47], l1: [31, 47] });
  });

  it('puts the singles below it when there is no room above, and gives up when there is none below either', () => {
    const high: Fixture = { ...tv, box: rect(44 * IN, 56 * IN, 56 * IN, 32 * IN) }; // top at 88": 8" to the zone's top
    const { center, columns } = pieces([[24, 12]], [], 32);
    expect(at(arrange(env, around(high), center, columns))).toEqual({ s1: [60, 42] });
    const full: Fixture = { ...tv, box: rect(44 * IN, 4 * IN, 56 * IN, 84 * IN) };
    expect(arrange(env, around(full), center, columns)).toBeNull();
    // With no singles there is nothing to put above or below, so that is no obstacle.
    expect(arrange(env, around(full), [], pieces([], [[16, 20]], 20).columns)).not.toBeNull();
  });

  it('clears both sides of a centerpiece that is a hair off the axis', () => {
    // The TV's center is 1/16" right of the axis: the columns start past its far side.
    const off: Fixture = { ...tv, box: rect(44 * IN + 1, 41 * IN, 56 * IN, 32 * IN) };
    const frames = arrange(env, around(off), [], pieces([], [[16, 20]], 32).columns)!;
    const [right, left] = [frames.find((f) => f.item.id === 'r1')!, frames.find((f) => f.item.id === 'l1')!];
    expect(right.x).toBe(102 * IN + 2);
    expect(right.x - (off.box.x + off.box.w)).toBeGreaterThanOrEqual(2 * IN);
    expect(off.box.x - (left.x + left.w)).toBeGreaterThanOrEqual(2 * IN);
  });
});

describe('scoreArrangement', () => {
  const env: Env = envOf([], ZONE, { anchorY: 57 * IN });
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * IN, y: y * IN, w: w * IN, h: h * IN });

  it('is the fill of the bounding box for a 1.6-to-1 arrangement on the anchor height', () => {
    // Two 16" x 20" frames fill a 32" x 20" box; two 8" x 20" frames at its ends fill half of it.
    const frames = [box(56, 47, 16, 20), box(72, 47, 16, 20)];
    expect(scoreArrangement(frames, env, clear(), 0, 0, 20 * IN)).toBeCloseTo(1, 10);
    expect(scoreArrangement([box(56, 47, 8, 20), box(80, 47, 8, 20)], env, clear(), 0, 0, 20 * IN)).toBeCloseTo(0.5, 10);
  });

  it('takes off for a long thin shape, for sitting off the anchor height and for a later axis', () => {
    const square = [box(62, 47, 20, 20)];
    const base = scoreArrangement(square, env, clear(), 0, 0, 0);
    expect(base).toBeCloseTo(1 - SCORE_WEIGHTS.aspect * Math.log(1.6), 10);
    const lifted = scoreArrangement([box(62, 71, 20, 20)], env, clear(), 0, 0, 0);
    expect(base - lifted).toBeCloseTo((SCORE_WEIGHTS.height * 24) / 96, 10);
    expect(base - scoreArrangement(square, env, clear(), 2, 0, 0)).toBeCloseTo(2 * SCORE_WEIGHTS.axis, 10);
  });

  it('takes off for side columns taller than the center column, not for shorter ones', () => {
    const frames = [box(62, 47, 20, 20)];
    const level = scoreArrangement(frames, env, clear(), 0, 36 * IN, 36 * IN);
    expect(scoreArrangement(frames, env, clear(), 0, 36 * IN, 20 * IN)).toBe(level);
    expect(level - scoreArrangement(frames, env, clear(), 0, 36 * IN, 45 * IN)).toBeCloseTo(SCORE_WEIGHTS.overhang * 0.25, 10);
  });

  it('counts the centerpiece as part of the arrangement', () => {
    const tv: Fixture = { id: 'tv', box: box(52, 47, 20, 20), clearance: 0, large: true, void: false };
    // A frame either side of the TV, touching: the box is full only if the TV counts.
    const frames = [box(42, 47, 10, 20), box(72, 47, 10, 20)];
    const withTv = scoreArrangement(frames, env, { a2: A2, region: ZONE, center: tv }, 0, 20 * IN, 20 * IN);
    expect(withTv).toBeCloseTo(1 - SCORE_WEIGHTS.aspect * Math.abs(Math.log(2 / 1.6)) - (SCORE_WEIGHTS.height * 0) / 96, 10);
  });

  it('gives pieces of no size a number, not NaN', () => {
    expect(Number.isFinite(scoreArrangement([box(72, 57, 0, 0)], env, clear(), 0, 0, 0))).toBe(true);
  });
});
