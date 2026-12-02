/**
 * Engine contract as a property: for any items, obstacles and zone, `distribute`
 * returns either a layout that passes `validatePlacements` or a failure. It never
 * returns a layout that breaks a gap, a clearance or the zone, and never throws.
 */
import { rect, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type Obstacle } from '../src';
import { mirrorAxis2, placedFrames } from './symmetric.helpers';

const itemArb: fc.Arbitrary<Omit<LayoutItem, 'id'>> = fc.record({
  w: fc.integer({ min: 16, max: 480 }).map(sx),
  h: fc.integer({ min: 16, max: 480 }).map(sx),
});

const scenarioArb = fc.record({
  zone: fc
    .record({
      x: fc.integer({ min: -200, max: 800 }),
      y: fc.integer({ min: -200, max: 800 }),
      w: fc.integer({ min: 100, max: 3200 }),
      h: fc.integer({ min: 100, max: 1600 }),
    })
    .map((z) => rect(z.x, z.y, z.w, z.h)),
  items: fc.array(itemArb, { maxLength: 14 }).map((list) => list.map((it, i) => ({ id: `i${i}`, ...it }))),
  obstacles: fc.array(
    fc.record({
      x: fc.integer({ min: -400, max: 4000 }),
      y: fc.integer({ min: -400, max: 2400 }),
      w: fc.integer({ min: 1, max: 600 }),
      h: fc.integer({ min: 1, max: 600 }),
      clearance: fc.integer({ min: 0, max: 96 }),
    }),
    { maxLength: 5 },
  ),
  gap: fc.integer({ min: 0, max: 96 }).map(sx),
  quantum: fc.constantFrom(1, 2, 4).map(sx),
  rowAlign: fc.constantFrom('center' as const, 'top' as const, 'bottom' as const),
  anchorY: fc.option(fc.integer({ min: -200, max: 2400 }).map(sx), { nil: undefined }),
});

// Salon builds a pool of layouts per call and is some hundred times slower than Grid or Row, so it
// gets fewer runs here; salon.property.test.ts covers it in depth (seeds, zero sizes, suggestions).
// Symmetric is cheap when the pieces mirror, and is Salon when they do not; symmetric.property.test.ts
// covers it with walls built to mirror.
const RUNS = { grid: 500, row: 500, salon: 120, symmetric: 120 } as const;

describe.each(['grid', 'row', 'salon', 'symmetric'] as const)('%s: valid layout or a failure, never an invalid layout', (mode) => {
  it('holds for random walls', { timeout: 120_000 }, () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const obstacles: Obstacle[] = s.obstacles.map((o, i) => ({
          id: `o${i}`,
          rect: rect(o.x, o.y, o.w, o.h),
          clearance: sx(o.clearance),
        }));
        const opts: LayoutOptions = {
          mode,
          gap: s.gap,
          seed: 1,
          quantum: s.quantum,
          rowAlign: s.rowAlign,
          ...(s.anchorY === undefined ? {} : { anchorY: s.anchorY }),
        };
        const result = distribute(s.items, obstacles, s.zone, opts);
        if (result.ok) {
          expect(validatePlacements(s.items, result.placements, obstacles, s.zone, s.gap)).toEqual([]);
          // Symmetric: a success that is not a Salon fallback is exactly mirror-symmetric about a vertical axis.
          if (mode === 'symmetric' && result.warnings.length === 0 && s.items.length > 0) {
            expect(mirrorAxis2(placedFrames(s.items, result.placements))).not.toBeNull();
          }
          for (const p of result.placements) {
            expect(Math.abs(p.x % s.quantum)).toBe(0);
            expect(Math.abs(p.y % s.quantum)).toBe(0);
          }
        } else {
          expect(result.unplaced.length + result.overflowW + result.overflowH).toBeGreaterThan(0);
        }
        expect(distribute(s.items, obstacles, s.zone, opts)).toEqual(result);
      }),
      { numRuns: RUNS[mode], seed: 20261201 },
    );
  });
});
