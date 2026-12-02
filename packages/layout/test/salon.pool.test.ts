import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { salonClear, salonNarrow, salonTv } from '../src';
import { canonicalKey, similarity } from '../src/salon/canonical';
import { choosePlan } from '../src/salon/plan';
import { buildPool, distinct, firstFit, type Ranked } from '../src/salon/pool';
import { scoreLayout } from '../src/salon/score';
import { GREEDY_HANDICAP, POOL_SIZE, SAME_LOOK } from '../src/salon/tuning';
import { envOf, GAP, item, planOf } from './salon.helpers';

describe('buildPool', () => {
  it.each([salonClear, salonTv, salonNarrow])('$name: distinct layouts, best first', (fixture) => {
    const { env, plan } = planOf(fixture);
    const pool = buildPool(env, plan, fixture.items);
    expect(pool.unplaced).toEqual([]);
    expect(pool.layouts.length).toBeGreaterThanOrEqual(5);
    expect(pool.layouts.length).toBeLessThanOrEqual(POOL_SIZE);
    // Ranked by the score, a greedy layout's counting at GREEDY_HANDICAP (salon-r3: banded layouts rank first at equal scores).
    const ranks = pool.layouts.map((l) => l.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
    for (const l of pool.layouts) expect(l.rank).toBe(l.score.total * (l.banded ? 1 : GREEDY_HANDICAP));
    expect(pool.layouts[0]!.banded).toBe(true);
    expect(new Set(pool.layouts.map((l) => l.key)).size).toBe(pool.layouts.length);
    for (const l of pool.layouts) {
      expect(l.frames).toHaveLength(fixture.items.length);
      expect(l.key).toBe(canonicalKey(l.frames));
      expect(l.score).toEqual(scoreLayout(l.frames, env, plan));
    }
    // No two kept layouts look alike.
    const tolerance = 2 * GAP + 2;
    pool.layouts.forEach((a, i) => {
      for (const b of pool.layouts.slice(0, i)) expect(similarity(a.frames, b.frames, tolerance)).toBeLessThan(SAME_LOOK);
    });
  });

  it('falls back to bottom-left packing on a wall only that fits', () => {
    // Three 100 x 100 frames in a 364 x 100 strip: only a row from the left edge fits.
    const zone = rect(0, 0, 364, 100);
    const env = envOf([], zone);
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    const pool = buildPool(env, choosePlan(env, items), items);
    expect(pool.layouts).toHaveLength(1);
    expect(pool.layouts[0]!.frames.map((f) => f.x).sort((p, q) => p - q)).toEqual([0, 132, 264]);
  });

  it('reports the fewest frames any variant left out when nothing fits', () => {
    const zone = rect(0, 0, 300, 100);
    const env = envOf([], zone);
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    const pool = buildPool(env, choosePlan(env, items), items);
    expect(pool.layouts).toEqual([]);
    expect(pool.unplaced).toHaveLength(1);
    expect(pool.exhausted).toBe(false);
  });

  it('reports every frame when none can be placed', () => {
    const env = envOf([], rect(0, 0, 50, 50));
    const items = [item('a', 100, 100), item('b', 100, 100)];
    expect(buildPool(env, choosePlan(env, items), items).unplaced).toEqual(items);
  });
});

describe('distinct', () => {
  const frame = (x: number) => ({ item: item('a', 100, 100), x, y: 0, w: 100, h: 100 });
  const ranked = (xs: number[], total: number): Ranked => ({
    frames: xs.map(frame),
    score: { ...scoreLayout([], envOf(), choosePlan(envOf(), [item('a', 1, 1)])), total },
    key: xs.join(),
    banded: false,
    rank: total,
  });

  it('keeps the first of each look and stops at the pool size', () => {
    const a = ranked([0, 132, 264], 0.9);
    const twin = ranked([0, 132, 266], 0.8); // one frame nudged
    const other = ranked([0, 200, 500], 0.7);
    expect(distinct([a, twin, other], 10)).toEqual([a, other]);
    const many = Array.from({ length: 30 }, (_, i) => ranked([0, 150 + 40 * i, 3000 + 400 * i], 1 - i / 100));
    expect(distinct(many, 10)).toEqual(many.slice(0, POOL_SIZE));
  });
});

describe('firstFit', () => {
  const { env, plan } = planOf(salonClear);

  it('is true on a roomy wall and spends some of the budget', () => {
    const budget = { left: 100_000 };
    expect(firstFit(env, plan, salonClear.items, budget)).toBe(true);
    expect(budget.left).toBeLessThan(100_000);
    expect(budget.left).toBeGreaterThan(90_000); // the first variant fits
  });

  it('is false when nothing fits, after trying the fallbacks', () => {
    const tiny = envOf([], rect(0, 0, 600, 600));
    const budget = { left: 1_000_000 };
    expect(firstFit(tiny, choosePlan(tiny, salonClear.items), salonClear.items, budget)).toBe(false);
    expect(budget.left).toBeLessThan(1_000_000);
    expect(budget.left).toBeGreaterThan(0);
  });

  it('finds a fit that only a fallback finds', () => {
    const strip = envOf([], rect(0, 0, 364, 100));
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    expect(firstFit(strip, choosePlan(strip, items), items, { left: 100_000 })).toBe(true);
  });

  it('is false with no budget, or too little to finish a variant', () => {
    expect(firstFit(env, plan, salonClear.items, { left: 0 })).toBe(false);
    const budget = { left: 50 };
    expect(firstFit(env, plan, salonClear.items, budget)).toBe(false);
    expect(budget.left).toBeLessThanOrEqual(0);
  });
});
