import { describe, expect, it } from 'vitest';
import { salonClear, salonDoorMid, salonTv, salonWindow } from '../src';
import { createRng } from '../src/rng';
import { pieceOf } from '../src/salon/blocks';
import { extensionCount, fallbackVariants, jitteredOrder, makeVariants, variantCount } from '../src/salon/variants';
import { item, planOf } from './salon.helpers';

describe('variantCount', () => {
  it('depends only on the number of frames', () => {
    expect([1, 12, 13, 25, 30, 48, 60, 96, 97, 1000].map(variantCount)).toEqual([48, 48, 44, 23, 19, 12, 9, 6, 6, 6]);
  });

  it('a thin pool may run as many again up to EXTEND_UNTIL frames, none above', () => {
    // EXTEND_UNTIL is 18, not the plan's 24 (a 24-frame call is already over the 100 ms budget: see tuning.ts).
    expect([extensionCount(12), extensionCount(18), extensionCount(19), extensionCount(24)]).toEqual([48, 32, 0, 0]);
  });
});

describe('jitteredOrder', () => {
  const pieces = [item('s', 10, 10), item('l', 30, 30), item('m', 20, 20), item('m2', 20, 20)].map(pieceOf);
  const ids = (ps: typeof pieces): string[] => ps.map((p) => p.members[0]!.item.id);

  it('sorts largest first and keeps input order between equals when there is no jitter', () => {
    expect(ids(jitteredOrder(createRng(1), pieces, 0, false))).toEqual(['l', 'm', 'm2', 's']);
    expect(ids(jitteredOrder(createRng(1), pieces, 0, true))).toEqual(['l', 'm', 'm2', 's']);
  });

  it('always puts the largest first when asked, whatever the jitter', () => {
    const close = [item('a', 100, 100), item('b', 99, 100), item('c', 100, 101), item('d', 98, 98)].map(pieceOf);
    const firsts = new Set<string>();
    const free = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      firsts.add(ids(jitteredOrder(createRng(seed), close, 0.35, true))[0]!);
      free.add(ids(jitteredOrder(createRng(seed), close, 0.35, false))[0]!);
    }
    expect([...firsts]).toEqual(['c']);
    expect(free.size).toBeGreaterThan(1);
  });

  it('is a permutation', () => {
    expect(ids(jitteredOrder(createRng(9), pieces, 0.35, false)).sort()).toEqual(['l', 'm', 'm2', 's']);
  });
});

describe('makeVariants', () => {
  it('is the same every time, and a shorter run is a prefix of a longer one', () => {
    const { env, plan } = planOf(salonClear);
    const all = makeVariants(env, plan, salonClear.items, 12);
    expect(makeVariants(env, plan, salonClear.items, 12)).toEqual(all);
    expect(makeVariants(env, plan, salonClear.items, 5)).toEqual(all.slice(0, 5));
    expect(makeVariants(env, plan, salonClear.items, 0)).toEqual([]);
  });

  it('cycles the blocking of small frames: rows, columns, rows, none', () => {
    const { env, plan } = planOf(salonClear);
    const sizes = makeVariants(env, plan, salonClear.items, 8).map((v) => v.order.length);
    // 12 frames, three of them small: one pair and one single, or no pairs.
    expect(sizes).toEqual([11, 11, 11, 12, 11, 11, 11, 12]);
  });

  it('region plan: one target inside the region, the largest frame first, start flags by index', () => {
    const { env, plan } = planOf(salonWindow);
    const variants = makeVariants(env, plan, salonWindow.items, 10);
    for (const v of variants) {
      expect(v.targets).toHaveLength(1);
      const t = v.targets[0]!;
      expect(t.x).toBeGreaterThanOrEqual(plan.region.x);
      expect(t.x + t.w).toBeLessThanOrEqual(plan.region.x + plan.region.w);
      expect(v.order[0]!.members[0]!.item.id).toBe('g1'); // first of the three largest
      expect([2, 4, 8]).toContain(v.norm);
      expect(v.bottomLeft).toBe(false);
    }
    expect(variants.every((v) => v.lift === 0)).toBe(true);
    // One in FOCAL_SWING_EVERY (6) starts its focal frame off the axis, to its edge's side.
    expect(variants.map((v) => v.swing)).toEqual([0, 0, 0, 0, 0, -1, 0, 0, 0, 0]);
    expect(makeVariants(env, plan, salonWindow.items, 12)[11]!.swing).toBe(1);
    expect(variants.map((v) => v.edge)).toEqual([-1, -1, 1, 1, -1, -1, 1, 1, -1, -1]);
    // Different proportions in turn.
    expect(new Set(variants.slice(0, 5).map((v) => Math.round((10 * v.targets[0]!.w) / v.targets[0]!.h))).size).toBeGreaterThan(2);
  });

  it('TV: a side box and a band, with one or two-frame-wide columns in turn', () => {
    const { env, plan } = planOf(salonTv);
    const variants = makeVariants(env, plan, salonTv.items, 4);
    const tvKeepOut = 908 + 2 * 32;
    expect(variants.map((v) => v.targets.length)).toEqual([2, 2, 2, 2]);
    // Widest frame (16"), then widest + gap + narrowest (16 + 2 + 5).
    expect(variants.map((v) => (v.targets[0]!.w - tvKeepOut) / 2)).toEqual([256, 368, 256, 368]);
  });

  it('door: three column widths in turn, up to two of the widest frame', () => {
    const { env, plan } = planOf(salonDoorMid);
    const variants = makeVariants(env, plan, salonDoorMid.items, 3);
    const doorKeepOut = 43 * 16 + 2 * 48;
    // 16", 16 + 2 + 12 (the third-widest width), 16 + 2 + 16.
    expect(variants.map((v) => (v.targets[0]!.w - doorKeepOut) / 2)).toEqual([256, 480, 544]);
  });
});

describe('fallbackVariants', () => {
  it('targets the whole zone twice, then packs bottom-left in three orders', () => {
    const { env } = planOf(salonClear);
    const variants = fallbackVariants(env, salonClear.items);
    expect(variants.map((v) => v.bottomLeft)).toEqual([false, false, true, true, true]);
    for (const v of variants) {
      expect(v.targets).toEqual([env.zone]);
      expect(v.order).toHaveLength(12); // no blocks
    }
    const heights = variants[2]!.order.map((p) => p.h);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    const widths = variants[3]!.order.map((p) => p.w);
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
    expect(fallbackVariants(env, salonClear.items)).toEqual(variants);
  });
});
