/**
 * Salon's contract as a property (S1b acceptance test 1): for any frames, obstacles, zone, gap,
 * quantum and seed the result is a layout that passes `validatePlacements` or a failure, never
 * an invalid layout; the same input gives the same output; and a suggested gap really fits.
 *
 * "The suggested gap plus one quantum does not fit" is deliberately not asserted. The bisection
 * in fit.ts finds a gap that fits, not the largest one: packing is a heuristic and is not
 * monotonic in the gap, so a larger gap may fit that the bisection stepped over.
 */
import { rect, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type Obstacle } from '../src';
import { choosePlan, makeEnv } from '../src/salon/plan';

declare const console: { log(...args: unknown[]): void };

const sizeArb = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 16, max: 480 }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 15 }) }, // slivers and zero sizes
);
const itemArb: fc.Arbitrary<Omit<LayoutItem, 'id'>> = fc.record({ w: sizeArb.map(sx), h: sizeArb.map(sx) });

const scenarioArb = fc.record({
  zone: fc
    .record({
      x: fc.integer({ min: -200, max: 800 }),
      y: fc.integer({ min: -200, max: 800 }),
      w: fc.integer({ min: 0, max: 3200 }),
      h: fc.integer({ min: 0, max: 1600 }),
    })
    .map((z) => rect(z.x, z.y, z.w, z.h)),
  items: fc.array(itemArb, { maxLength: 14 }).map((list) => list.map((it, i) => ({ id: `i${i}`, ...it }))),
  obstacles: fc.array(
    fc.record({
      x: fc.integer({ min: -400, max: 4000 }),
      y: fc.integer({ min: -400, max: 2400 }),
      // Up to door and sofa size, so both plans (region and centerpiece) come up.
      w: fc.integer({ min: 1, max: 1200 }),
      h: fc.integer({ min: 1, max: 1400 }),
      clearance: fc.integer({ min: 0, max: 96 }),
    }),
    { maxLength: 5 },
  ),
  gap: fc.integer({ min: -8, max: 96 }).map(sx),
  quantum: fc.constantFrom(0, 1, 2, 4).map(sx),
  seed: fc.integer({ min: -5, max: 1000 }),
  anchorY: fc.option(fc.integer({ min: -200, max: 2400 }).map(sx), { nil: undefined }),
});

describe('salon: valid layout or a failure, never an invalid layout', () => {
  it('holds for random walls', { timeout: 120_000 }, () => {
    const seen = check(scenarioArb, 320);
    console.log(`salon property, random walls: ${seen.layouts} layouts, ${seen.failures} failures, ${seen.suggestions} gap suggestions`);
    // The generator must exercise both outcomes, or the property proves little.
    expect(seen.layouts).toBeGreaterThan(60);
    expect(seen.failures).toBeGreaterThan(60);
  });

  it('holds for walls only just too small, where a smaller gap is the fix', { timeout: 120_000 }, () => {
    const seen = check(tightArb, 200);
    console.log(`salon property, tight walls: ${seen.layouts} layouts, ${seen.failures} failures, ${seen.suggestions} gap suggestions`);
    expect(seen.layouts).toBeGreaterThan(10);
    expect(seen.suggestions).toBeGreaterThan(20);
  });
});

describe('salon with a staying piece (docs/spikes/salon-locked.md)', () => {
  // A wall with one large piece somewhere at eye level, often at an end or on the center line, and sometimes a switch.
  const pieceArb = fc
    .record({
      items: fc.array(itemArb, { minLength: 1, maxLength: 12 }).map((list) => list.map((it, i) => ({ id: `i${i}`, ...it }))),
      w: fc.integer({ min: 1600, max: 3200 }),
      h: fc.integer({ min: 900, max: 1600 }),
      at: fc.oneof(fc.constant(0), fc.constant(50), fc.constant(100), fc.integer({ min: 0, max: 100 })),
      pw: fc.integer({ min: 200, max: 900 }),
      ph: fc.integer({ min: 200, max: 700 }),
      lift: fc.integer({ min: -200, max: 200 }),
      clearance: fc.constantFrom(0, 32, 96),
      sw: fc.option(fc.record({ x: fc.integer({ min: 0, max: 100 }), y: fc.integer({ min: 0, max: 100 }) }), { nil: undefined }),
      gap: fc.integer({ min: 0, max: 64 }).map(sx),
      seed: fc.integer({ min: 0, max: 20 }),
    })
    .map((t) => {
      const anchorY = sx(Math.round(t.h / 2));
      const x = Math.round(((t.w - t.pw) * t.at) / 100);
      const pieceRect = rect(x, Math.max(0, anchorY - Math.round(t.ph / 2) + t.lift), t.pw, t.ph);
      const obstacles: Obstacle[] = [{ id: 'piece', rect: pieceRect, clearance: sx(t.clearance), role: 'piece' }];
      if (t.sw !== undefined) obstacles.push({ id: 'switch', rect: rect(Math.round((t.sw.x * t.w) / 100), Math.round((t.sw.y * t.h) / 100), 44, 72), clearance: sx(32) });
      return { zone: rect(0, 0, t.w, t.h), items: t.items, obstacles, opts: { mode: 'salon', gap: t.gap, seed: t.seed, anchorY } as LayoutOptions };
    });

  it('valid, deterministic, and never a failure where the same wall without the role had a layout', { timeout: 120_000 }, () => {
    const modes = new Map<string, number>();
    let layouts = 0;
    fc.assert(
      fc.property(pieceArb, (s) => {
        const plan = choosePlan(makeEnv(s.obstacles, s.zone, s.opts), s.items);
        modes.set(plan.mode, (modes.get(plan.mode) ?? 0) + 1);
        const result = distribute(s.items, s.obstacles, s.zone, s.opts);
        if (result.ok) {
          layouts++;
          expect(validatePlacements(s.items, result.placements, s.obstacles, s.zone, sx(Math.max(0, s.opts.gap)))).toEqual([]);
        } else {
          const plain = s.obstacles.map((o) => ({ id: o.id, rect: o.rect, clearance: o.clearance }));
          expect(distribute(s.items, plain, s.zone, s.opts).ok).toBe(false);
        }
        expect(distribute(s.items, s.obstacles, s.zone, s.opts)).toEqual(result);
      }),
      { numRuns: 160, seed: 20261202 },
    );
    console.log(`salon property, staying piece: ${layouts} layouts, plans ${JSON.stringify(Object.fromEntries(modes))}`);
    // All three plans come up, or the property proves little.
    expect(modes.get('beside') ?? 0).toBeGreaterThan(20);
    expect(modes.get('centerpiece') ?? 0).toBeGreaterThan(10);
    expect(modes.get('region') ?? 0).toBeGreaterThan(5);
    expect(layouts).toBeGreaterThan(100);
  });
});

/** A few frames, a wide gap and a zone from 1.3 to 3.6 times the frames' own area. */
const tightArb = fc
  .record({
    items: fc.array(itemArb, { minLength: 2, maxLength: 7 }).map((list) => list.map((it, i) => ({ id: `i${i}`, ...it }))),
    slack: fc.integer({ min: 130, max: 360 }),
    aspect: fc.integer({ min: 50, max: 200 }),
    obstacle: fc.option(fc.record({ x: fc.integer({ min: 0, max: 100 }), y: fc.integer({ min: 0, max: 100 }) }), { nil: undefined }),
    gap: fc.integer({ min: 24, max: 160 }).map(sx),
    quantum: fc.constantFrom(1, 2, 4).map(sx),
    seed: fc.integer({ min: 0, max: 40 }),
  })
  .map((t) => {
    const area = t.items.reduce((sum, it) => sum + it.w * it.h, 0);
    const w = Math.max(1, Math.round(Math.sqrt(((area * t.slack) / 100) * (t.aspect / 100))));
    const h = Math.max(1, Math.round(((area * t.slack) / 100) / w));
    const zone = rect(0, 0, w, h);
    // Sometimes a switch-sized fixture somewhere in the zone.
    const obstacles =
      t.obstacle === undefined
        ? []
        : [{ x: Math.round((t.obstacle.x * w) / 100), y: Math.round((t.obstacle.y * h) / 100), w: 44, h: 72, clearance: 16 }];
    return { zone, items: t.items, obstacles, gap: t.gap, quantum: t.quantum, seed: t.seed, anchorY: undefined };
  });

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never;

/** Runs the contract over `runs` scenarios and reports what came up. */
function check(arb: fc.Arbitrary<Scenario>, runs: number): { layouts: number; failures: number; suggestions: number } {
    let layouts = 0;
    let failures = 0;
    let suggestions = 0;
    fc.assert(
      fc.property(arb, (s) => {
        const obstacles: Obstacle[] = s.obstacles.map((o, i) => ({
          id: `o${i}`,
          rect: rect(o.x, o.y, o.w, o.h),
          clearance: sx(o.clearance),
        }));
        const opts: LayoutOptions = {
          mode: 'salon',
          gap: s.gap,
          seed: s.seed,
          quantum: s.quantum,
          ...(s.anchorY === undefined ? {} : { anchorY: s.anchorY }),
        };
        // What the engine documents: a negative gap is zero and a quantum below one is one.
        const gap = sx(Math.max(0, s.gap));
        const quantum = Math.max(1, s.quantum);

        const result = distribute(s.items, obstacles, s.zone, opts);
        if (result.ok) {
          layouts++;
          expect(validatePlacements(s.items, result.placements, obstacles, s.zone, gap)).toEqual([]);
          for (const p of result.placements) {
            expect(Math.abs(p.x % quantum)).toBe(0);
            expect(Math.abs(p.y % quantum)).toBe(0);
          }
          const { index, count } = result.variants!;
          expect(count).toBeGreaterThanOrEqual(1);
          expect(count).toBeLessThanOrEqual(16);
          expect(index).toBeGreaterThanOrEqual(0);
          expect(index).toBeLessThan(count);
        } else {
          failures++;
          expect(result.unplaced.length).toBeGreaterThan(0);
          expect(result.overflowW).toBeGreaterThanOrEqual(0);
          expect(result.overflowH).toBeGreaterThanOrEqual(0);
          const fit = result.suggestion.gapThatFits;
          if (fit !== null) {
            suggestions++;
            expect(fit).toBeLessThan(gap);
            expect(fit % quantum).toBe(0);
            const again = distribute(s.items, obstacles, s.zone, { ...opts, gap: fit });
            expect(again.ok).toBe(true);
            if (again.ok) expect(validatePlacements(s.items, again.placements, obstacles, s.zone, fit)).toEqual([]);
          }
        }
        expect(distribute(s.items, obstacles, s.zone, opts)).toEqual(result);
      }),
      { numRuns: runs, seed: 20261201 },
    );
    return { layouts, failures, suggestions };
}
