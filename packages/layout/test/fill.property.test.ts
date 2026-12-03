import { rect, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fill, validateFill, type FillRequest, type Obstacle } from '../src';
import { at, frame, m, req, space } from './fill.helpers';

const sizeArb = fc
  .record({ w: fc.integer({ min: 96, max: 400 }), extra: fc.integer({ min: 0, max: 200 }), turnable: fc.boolean(), price: fc.integer({ min: 500, max: 9000 }) })
  .map(({ w, extra, turnable, price }) => m(w, w + extra, price, { turnable }));

const scenarioArb = fc
  .record({
    x: fc.integer({ min: 0, max: 400 }),
    y: fc.integer({ min: 0, max: 400 }),
    w: fc.integer({ min: 200, max: 2400 }),
    h: fc.integer({ min: 200, max: 1200 }),
    obstacles: fc.array(
      fc.record({ fx: fc.double({ min: 0, max: 1, noNaN: true }), fy: fc.double({ min: 0, max: 1, noNaN: true }), w: fc.integer({ min: 16, max: 600 }), h: fc.integer({ min: 16, max: 600 }), clearance: fc.integer({ min: 0, max: 64 }), piece: fc.boolean() }),
      { maxLength: 2 },
    ),
    menu: fc.uniqueArray(sizeArb, { minLength: 1, maxLength: 5, selector: (s) => s.id }),
    owned: fc.option(fc.record({ w: fc.integer({ min: 96, max: 400 }), h: fc.integer({ min: 96, max: 400 }) }), { nil: undefined }),
    budget: fc.option(fc.integer({ min: 2000, max: 40000 }), { nil: null }),
    maxAdditions: fc.integer({ min: 1, max: 40 }),
    preference: fc.constantFrom('smaller' as const, 'medium' as const, 'larger' as const),
    seed: fc.integer({ min: 0, max: 20 }),
  })
  .map((s): FillRequest => {
    const obstacles: Obstacle[] = s.obstacles.map((o, i) => ({
      id: `o${i}`,
      rect: rect(Math.round(s.x + o.fx * s.w), Math.round(s.y + o.fy * s.h), o.w, o.h),
      clearance: sx(o.clearance),
      ...(o.piece ? { role: 'piece' as const } : {}),
    }));
    return req({
      spaces: [space('A', rect(s.x, s.y, s.w, s.h))],
      obstacles,
      menu: s.menu,
      mustUse: s.owned === undefined ? [] : [frame('f1', s.owned.w, s.owned.h, at(s.x, s.y))],
      budgetCents: s.budget,
      maxAdditions: s.maxAdditions,
      sizePreference: s.preference,
      seed: s.seed,
    });
  });

describe('fill: properties', () => {
  it('every mosaic fill of a random space, obstacles and menu validates, and at least half of them succeed', () => {
    let runs = 0;
    let succeeded = 0;
    fc.assert(
      fc.property(scenarioArb, (q) => {
        const r = fill(q);
        runs++;
        if (r.ok) {
          succeeded++;
          expect(validateFill(q, r)).toEqual([]);
        } else expect(['nothing-fits', 'no-room-for-frame', 'over-budget']).toContain(r.reason);
      }),
      { numRuns: 50, seed: 9 },
    );
    // A generator that always failed must not pass.
    expect(succeeded * 2).toBeGreaterThanOrEqual(runs);
  }, 60000);
});
