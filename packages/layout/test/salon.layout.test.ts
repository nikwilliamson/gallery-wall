/** The Salon entry point: the engine contract on ordinary and on awkward inputs. */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  clearSalonPoolCache,
  distribute,
  distributeAreas,
  salonClear,
  salonDoorLeft,
  salonDoorMid,
  salonTv,
  salonWindow,
  validatePlacements,
  type LayoutItem,
  type LayoutResult,
} from '../src';
import { canonicalOrder, layoutSalon, variantIndex } from '../src/salon/layout';
import { EXAMPLE_MIXES, EXAMPLE_OBSTACLES, EXAMPLE_OPTS, EXAMPLE_SPECS, exampleItems } from './exampleRoom';
import { GAP, IN, item, obstacle, salonOpts, voidArea } from './salon.helpers';

const run = (seed: number): LayoutResult =>
  distribute(salonDoorLeft.items, salonDoorLeft.obstacles, salonDoorLeft.zone, salonOpts(seed));

describe('variantIndex', () => {
  it('counts whole seeds up through the pool and wraps', () => {
    expect([0, 1, 15, 16, 17, 35].map((s) => variantIndex(s, 16))).toEqual([0, 1, 15, 0, 1, 3]);
    expect(variantIndex(0xffffffff, 16)).toBe(15);
    expect(variantIndex(5, 1)).toBe(0);
  });

  it('maps negative and fractional seeds into range, and nonsense to the best layout', () => {
    expect(variantIndex(-1, 16)).toBe(15);
    expect(variantIndex(-16, 16)).toBe(0);
    expect(variantIndex(2.9, 16)).toBe(2);
    expect(variantIndex(-0.5, 16)).toBe(15);
    expect(variantIndex(NaN, 16)).toBe(0);
    expect(variantIndex(Infinity, 16)).toBe(0);
  });
});

describe('layoutSalon', () => {
  it('is what distribute runs for mode salon', () => {
    const { items, obstacles, zone } = salonClear;
    expect(distribute(items, obstacles, zone, salonOpts(2))).toEqual(layoutSalon(items, obstacles, zone, salonOpts(2)));
  });

  it('is what Symmetric falls back to when the pieces do not pair up, with a warning added', () => {
    const { items, obstacles, zone } = salonClear;
    const symmetric = distribute(items, obstacles, zone, { ...salonOpts(2), mode: 'symmetric' });
    expect(symmetric).toEqual({
      ...layoutSalon(items, obstacles, zone, salonOpts(2)),
      warnings: [{ code: 'symmetric-fallback', detail: '6 pieces have no matching partner.' }],
    });
  });

  it('returns an empty success for no items', () => {
    expect(distribute([], salonDoorLeft.obstacles, salonDoorLeft.zone, salonOpts(3))).toEqual({
      ok: true,
      placements: [],
      warnings: [],
      variants: { index: 0, count: 1 },
    });
  });

  it('places every item once, in input order, with no warnings', () => {
    const result = run(0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.placements.map((p) => p.id)).toEqual(salonDoorLeft.items.map((it) => it.id));
    expect(result.warnings).toEqual([]);
    expect(validatePlacements(salonDoorLeft.items, result.placements, salonDoorLeft.obstacles, salonDoorLeft.zone, GAP)).toEqual([]);
  });

  it('keeps out of a keep-clear void in mid-wall and still gives a valid layout', () => {
    const { items, zone } = salonClear;
    const keep = voidArea('keep', rect(zone.x + zone.w / 2 - 20 * IN, zone.y + zone.h / 2 - 20 * IN, 40 * IN, 40 * IN), 0);
    const result = distribute(items, [keep], zone, salonOpts(0));
    if (!result.ok) throw new Error('expected a Salon success');
    expect(result.placements).toHaveLength(items.length);
    expect(validatePlacements(items, result.placements, [keep], zone, GAP)).toEqual([]);
  });

  it('a large keep-clear void on the natural anchor: seeds 0-4 are valid, complete and keep out of it', () => {
    // The TV wall's TV, as a keep-clear area: nothing is built round it, and nothing goes in it.
    const tv = salonTv.obstacles[0]!;
    const keep = voidArea('keep', tv.rect, tv.clearance);
    for (let seed = 0; seed < 5; seed++) {
      const result = distribute(salonTv.items, [keep], salonTv.zone, salonOpts(seed));
      if (!result.ok) throw new Error(`expected a Salon success for seed ${seed}`);
      expect(result.placements).toHaveLength(salonTv.items.length);
      expect(validatePlacements(salonTv.items, result.placements, [keep], salonTv.zone, GAP)).toEqual([]);
    }
  });

  it('door mid-wall: no frame above the door in seeds 0-4 (a door is not a short centerpiece)', () => {
    const door = salonDoorMid.obstacles[0]!.rect;
    const sizes = new Map(salonDoorMid.items.map((it) => [it.id, it]));
    for (let seed = 0; seed < 5; seed++) {
      const result = distribute(salonDoorMid.items, salonDoorMid.obstacles, salonDoorMid.zone, salonOpts(seed));
      if (!result.ok) throw new Error(`expected a Salon success for seed ${seed}`);
      for (const p of result.placements) {
        const w = sizes.get(p.id)!.w;
        // Every frame is wholly left or wholly right of the door: none is over it.
        expect(p.x + w <= door.x || p.x >= door.x + door.w, `seed ${seed}, ${p.id}`).toBe(true);
      }
    }
  });

  it('seed picks from the ranked pool and wraps at its size', () => {
    const first = run(0);
    if (!first.ok || first.variants === undefined) throw new Error('expected a Salon success');
    const { count } = first.variants;
    expect(first.variants.index).toBe(0);
    expect(count).toBeGreaterThan(1);
    expect(count).toBeLessThanOrEqual(16);
    const second = run(1);
    expect(second).not.toEqual(first);
    expect(second).toMatchObject({ ok: true, variants: { index: 1, count } });
    expect(run(count)).toEqual(first);
    expect(run(count + 1)).toEqual(second);
    expect(run(-count)).toEqual(first);
  });

  it('gives the same layout, piece for piece, whatever order the pieces come in', { timeout: 120_000 }, () => {
    const betweenDoors = EXAMPLE_SPECS.find((a) => a.id === 'between-doors')!;
    const cases = [
      { items: salonWindow.items, obstacles: salonWindow.obstacles, zone: salonWindow.zone, opts: salonOpts },
      {
        items: exampleItems(EXAMPLE_MIXES[12][0]!),
        obstacles: EXAMPLE_OBSTACLES,
        zone: betweenDoors.rect,
        opts: (seed: number) => ({ ...EXAMPLE_OPTS, seed }),
      },
    ];
    const byId = (r: LayoutResult) => (r.ok ? [...r.placements].sort((a, b) => (a.id < b.id ? -1 : 1)) : r);
    for (const { items, obstacles, zone, opts } of cases) {
      const reversed = [...items].reverse();
      const rotated5 = [...items.slice(5), ...items.slice(0, 5)];
      for (const seed of [0, 1, 2, 3]) {
        const a = distribute(items, obstacles, zone, opts(seed));
        for (const perm of [reversed, rotated5]) {
          clearSalonPoolCache(); // so the pool is built from this order, not remembered from the last call
          const b = distribute(perm, obstacles, zone, opts(seed));
          expect(byId(b)).toEqual(byId(a));
          expect(b.ok && a.ok ? b.variants : null).toEqual(a.ok ? a.variants : null);
        }
      }
    }
  });

  it('canonicalOrder: area descending, then width, then height, then id', () => {
    const its = [item('d', 100, 100), item('c', 200, 50), item('b', 50, 200), item('a', 100, 100), item('e', 400, 400)];
    expect(canonicalOrder(its).map((i) => i.id)).toEqual(['e', 'c', 'a', 'd', 'b']); // c, a, d, b all have the same area: wider first, then id
    expect(its.map((i) => i.id)).toEqual(['d', 'c', 'b', 'a', 'e']);
  });

  it('gives the same result for the same input', () => {
    expect(run(5)).toEqual(run(5));
  });

  it('remembers pools: seeds 0-7 give the same layouts warm as cold, and a changed size misses', { timeout: 120_000 }, () => {
    // Fresh item objects every call, as the app's worker hands them over: a remembered pool is matched by content.
    const call = (items: readonly LayoutItem[], seed: number) =>
      distributeAreas(items.map((it) => ({ ...it })), EXAMPLE_OBSTACLES, EXAMPLE_SPECS.map((s) => ({ ...s, seed })), { ...EXAMPLE_OPTS, seed });
    const seeds = [0, 1, 2, 3, 4, 5, 6, 7];
    for (const n of [12, 18] as const) {
      const items = exampleItems(EXAMPLE_MIXES[n][0]!);
      const cold = seeds.map((seed) => {
        clearSalonPoolCache();
        return call(items, seed);
      });
      clearSalonPoolCache();
      expect(seeds.map((seed) => call(items, seed))).toEqual(cold);
      // The largest frame a size smaller: a different request, so its layouts are its own (as cold), not the pool above's.
      const last = items[items.length - 1]!;
      const changed = [...items.slice(0, -1), { ...last, h: sx(last.h - 4 * IN) }];
      const warm = call(changed, 0);
      clearSalonPoolCache();
      expect(warm).toEqual(call(changed, 0));
      expect(warm).not.toEqual(cold[0]);
    }
  });

  it('warns off-centerline when the frames cannot be centred', () => {
    // Four 30" frames under a 68" ceiling: centred at 58" they would reach 89", so the group tops out at the ceiling.
    const zone = rect(0, 0, 100 * IN, 68 * IN);
    const items = ['a', 'b', 'c', 'd'].map((id) => item(id, 30 * IN, 30 * IN));
    const r = distribute(items, [], zone, salonOpts(0, { anchorY: sx(58 * IN) }));
    if (!r.ok) throw new Error('expected a success');
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: 'off-centerline' }));
    expect(r.warnings[0]!.distance!).toBeLessThanOrEqual(-336);
    expect(validatePlacements(items, r.placements, [], zone, GAP)).toEqual([]);
  });

  it('places a single item on the anchor', () => {
    const one = [item('only', 16 * IN, 20 * IN)];
    const result = distribute(one, [], salonClear.zone, salonOpts(9));
    expect(result).toEqual({
      ok: true,
      placements: [{ id: 'only', x: 64 * IN, y: 47 * IN }],
      warnings: [],
      variants: { index: 0, count: 1 },
    });
  });

  it('does not depend on Grid or Row options', () => {
    const { items, obstacles, zone } = salonClear;
    const plain = distribute(items, obstacles, zone, salonOpts(1));
    expect(distribute(items, obstacles, zone, salonOpts(1, { gapX: sx(99), gapY: sx(7), rowAlign: 'top' }))).toEqual(plain);
  });

  it('lineWeight: left out is 1; at 0 lined-up rows count for nothing and other layouts lead', { timeout: 120_000 }, () => {
    const items = exampleItems(EXAMPLE_MIXES[12][0]!);
    const call = (seed: number, lineWeight?: number) =>
      distributeAreas(items, EXAMPLE_OBSTACLES, EXAMPLE_SPECS.map((s) => ({ ...s, seed })), {
        ...EXAMPLE_OPTS,
        seed,
        ...(lineWeight === undefined ? {} : { lineWeight }),
      });
    const seeds = [0, 1, 2];
    const plain = seeds.map((seed) => call(seed));
    expect(seeds.map((seed) => call(seed, 1))).toEqual(plain);
    // Out of range is clamped: 2 at most, 0 at least.
    expect(call(0, -3)).toEqual(call(0, 0));
    expect(seeds.map((seed) => call(seed, 0))).not.toEqual(plain);
  });
});

describe('awkward inputs never throw and never break the contract', () => {
  const frames: LayoutItem[] = [item('a', 320, 320), item('b', 160, 200), item('c', 200, 160), item('d', 100, 100)];
  const zone = rect(0, 0, 100 * IN, 80 * IN);

  function check(result: LayoutResult, items: readonly LayoutItem[], obstacles = [] as Parameters<typeof distribute>[1], z = zone, gap = 0, q = 2): void {
    if (!result.ok) {
      expect(result.unplaced.length).toBeGreaterThan(0);
      return;
    }
    expect(validatePlacements(items, result.placements, obstacles, z, sx(gap))).toEqual([]);
    for (const p of result.placements) expect([Math.abs(p.x % q), Math.abs(p.y % q)]).toEqual([0, 0]);
  }

  it('treats a negative gap as zero', () => {
    const negative = distribute(frames, [], zone, salonOpts(0, { gap: sx(-40) }));
    expect(negative).toEqual(distribute(frames, [], zone, salonOpts(0, { gap: sx(0) })));
    check(negative, frames);
  });

  it('treats a quantum below one as one', () => {
    const zero = distribute(frames, [], zone, salonOpts(0, { quantum: sx(0) }));
    expect(zero).toEqual(distribute(frames, [], zone, salonOpts(0, { quantum: sx(1) })));
    expect(distribute(frames, [], zone, salonOpts(0, { quantum: sx(-3) }))).toEqual(zero);
    check(zero, frames, [], zone, GAP, 1);
  });

  it('keeps to an odd quantum from an odd zone origin', () => {
    const odd = rect(7, 13, 1501, 1203);
    for (const q of [1, 3, 4, 8]) {
      const result = distribute(frames, [], odd, salonOpts(0, { quantum: sx(q), gap: sx(33) }));
      expect(result.ok).toBe(true);
      check(result, frames, [], odd, 33, q);
    }
  });

  it('handles items of no width, no height or no size', () => {
    const odd = [...frames, item('line', 0, 200), item('dash', 200, 0), item('dot', 0, 0)];
    for (const seed of [0, 1, 2]) check(distribute(odd, [], zone, salonOpts(seed)), odd, [], zone, GAP);
    const dots = [item('p', 0, 0), item('q', 0, 0), item('r', 0, 0)];
    check(distribute(dots, [], zone, salonOpts(0, { gap: sx(0) })), dots);
    check(distribute(dots, [], zone, salonOpts(0)), dots, [], zone, GAP);
  });

  it('ignores obstacles outside the zone and respects ones that straddle its edge', () => {
    const outside = [obstacle('far', rect(5000, 5000, 400, 400), 48), obstacle('left', rect(-900, 0, 300, 300), 48)];
    expect(distribute(frames, outside, zone, salonOpts(0))).toEqual(distribute(frames, [], zone, salonOpts(0)));
    const straddle = [obstacle('edge', rect(-100, 500, 400, 400), 48), obstacle('corner', rect(1500, 1200, 400, 400), 0)];
    check(distribute(frames, straddle, zone, salonOpts(0)), frames, straddle, zone, GAP);
  });

  it('handles a zone of no size, and a zone smaller than every item', () => {
    for (const z of [rect(50, 50, 0, 0), rect(0, 0, 0, 500), rect(0, 0, 500, 0), rect(0, 0, 90, 90)]) {
      const result = distribute(frames, [], z, salonOpts(0));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.unplaced).toEqual(['a', 'b', 'c', 'd']);
    }
  });

  it('handles an obstacle that covers the whole zone', () => {
    const wall = [obstacle('all', rect(-100, -100, 5000, 5000), 48)];
    const result = distribute(frames, wall, zone, salonOpts(0));
    expect(result).toMatchObject({ ok: false, reason: 'blocked', unplaced: ['a', 'b', 'c', 'd'] });
  });

  it('handles a gap far larger than the zone', () => {
    const result = distribute(frames, [], zone, salonOpts(0, { gap: sx(100_000) }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const fit = result.suggestion.gapThatFits;
      expect(fit).not.toBeNull();
      expect(distribute(frames, [], zone, salonOpts(0, { gap: fit! })).ok).toBe(true);
    }
  });

  it('handles negative clearances, obstacles of no size and many identical items', () => {
    const odd = [obstacle('neg', rect(600, 600, 300, 300), -20), obstacle('point', rect(900, 300, 0, 0), 30)];
    check(distribute(frames, odd, zone, salonOpts(0)), frames, odd, zone, GAP);
    const same = Array.from({ length: 9 }, (_, i) => item(`s${i}`, 160, 160));
    const result = distribute(same, [], zone, salonOpts(0));
    expect(result.ok).toBe(true);
    check(result, same, [], zone, GAP);
  });
});
