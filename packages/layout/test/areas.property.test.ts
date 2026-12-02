/**
 * distributeAreas' contract as a property: for any pieces, obstacles, areas (side by side, some
 * touching, each with or without its own mode, gap and seed) and run options, the result is a
 * layout in which every area's pieces pass `validatePlacements` in that area and pieces of
 * different areas keep the smaller of their gaps; or a failure that names an area (or none) and
 * carries no placements. Never a partial layout. The same input gives the same output.
 */
import { rect, separation, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { distributeAreas, validatePlacements, type LayoutAreaSpec, type LayoutItem, type LayoutOptions, type Obstacle } from '../src';

declare const console: { log(...args: unknown[]): void };

const modeArb = fc.constantFrom('salon' as const, 'grid' as const, 'row' as const, 'symmetric' as const);

const sizeArb = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 32, max: 400 }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 31 }) },
);

const scenarioArb = fc.record({
  areas: fc.array(
    fc.record({
      /** Space before this area: 0 makes it touch the one before. */
      before: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 400 })),
      y: fc.integer({ min: 0, max: 200 }),
      w: fc.integer({ min: 0, max: 1600 }),
      h: fc.integer({ min: 0, max: 1200 }),
      mode: fc.option(modeArb, { nil: undefined }),
      gap: fc.option(fc.integer({ min: 0, max: 64 }).map(sx), { nil: undefined }),
      seed: fc.option(fc.integer({ min: 0, max: 50 }), { nil: undefined }),
    }),
    { minLength: 1, maxLength: 3 },
  ),
  items: fc.array(
    fc.record({ w: sizeArb.map(sx), h: sizeArb.map(sx), pair: fc.option(fc.constantFrom('a', 'b'), { nil: undefined }) }),
    { maxLength: 14 },
  ),
  obstacles: fc.array(
    fc.record({
      x: fc.integer({ min: 0, max: 4000 }),
      y: fc.integer({ min: 0, max: 1400 }),
      w: fc.integer({ min: 1, max: 900 }),
      h: fc.integer({ min: 1, max: 900 }),
      clearance: fc.integer({ min: 0, max: 64 }),
      void: fc.boolean(),
    }),
    { maxLength: 3 },
  ),
  mode: modeArb,
  gap: fc.integer({ min: 0, max: 64 }).map(sx),
  seed: fc.integer({ min: 0, max: 100 }),
  anchorY: fc.option(fc.integer({ min: -200, max: 1600 }).map(sx), { nil: undefined }),
});

describe('distributeAreas: valid layout or a failure, never a partial or invalid layout', () => {
  it('holds for random areas', { timeout: 120_000 }, () => {
    const seen = { layouts: 0, shared: 0, areaFailures: 0, noAreaFailures: 0 };
    fc.assert(
      fc.property(scenarioArb, (s) => {
        let x = 0;
        const areas: LayoutAreaSpec[] = s.areas.map((a, i) => {
          x += a.before;
          const spec: LayoutAreaSpec = {
            id: `area${i}`,
            rect: rect(x, a.y, a.w, a.h),
            ...(a.mode === undefined ? {} : { mode: a.mode }),
            ...(a.gap === undefined ? {} : { gap: a.gap }),
            ...(a.seed === undefined ? {} : { seed: a.seed }),
          };
          x += a.w;
          return spec;
        });
        const items: LayoutItem[] = s.items.map((it, i) => ({
          id: `i${i}`,
          w: it.w,
          h: it.h,
          ...(it.pair === undefined ? {} : { pairKey: it.pair }),
        }));
        const obstacles: Obstacle[] = s.obstacles.map((o, i) => ({
          id: `o${i}`,
          rect: rect(o.x, o.y, o.w, o.h),
          clearance: sx(o.clearance),
          ...(o.void ? { role: 'void' as const } : {}),
        }));
        const opts: LayoutOptions = {
          mode: s.mode,
          gap: s.gap,
          seed: s.seed,
          ...(s.anchorY === undefined ? {} : { anchorY: s.anchorY }),
        };

        const r = distributeAreas(items, obstacles, areas, opts);
        expect(distributeAreas(items, obstacles, areas, opts)).toEqual(r);
        if (!r.ok) {
          expect(r).not.toHaveProperty('placements');
          if (r.areaId === null) {
            seen.noAreaFailures++;
            expect(r.unplaced.length).toBeGreaterThan(0);
          } else {
            seen.areaFailures++;
            expect(areas.map((a) => a.id)).toContain(r.areaId);
          }
          return;
        }
        seen.layouts++;
        if (r.areas.filter((a) => a.itemIds.length > 0).length > 1) seen.shared++;
        expect(r.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
        const gapOf = new Map(areas.map((a) => [a.id, a.gap ?? opts.gap]));
        for (const area of areas) {
          const mine = items.filter((it) => r.assignment[it.id] === area.id);
          const at = r.placements.filter((p) => r.assignment[p.id] === area.id);
          expect(validatePlacements(mine, at, obstacles, area.rect, gapOf.get(area.id)!)).toEqual([]);
        }
        const size = new Map(items.map((it) => [it.id, it]));
        const boxes = r.placements.map((p) => ({ area: r.assignment[p.id]!, r: rect(p.x, p.y, size.get(p.id)!.w, size.get(p.id)!.h) }));
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i]!;
            const b = boxes[j]!;
            if (a.area === b.area) continue;
            expect(separation(a.r, b.r)).toBeGreaterThanOrEqual(Math.min(gapOf.get(a.area)!, gapOf.get(b.area)!));
          }
        }
      }),
      { numRuns: 300, seed: 20261201 },
    );
    console.log(
      `areas property: ${seen.layouts} layouts (${seen.shared} over several areas), ${seen.areaFailures} area failures, ${seen.noAreaFailures} pieces fitting no area`,
    );
    // The generator must exercise every outcome, or the property proves little.
    expect(seen.layouts).toBeGreaterThan(40);
    expect(seen.shared).toBeGreaterThan(20);
    expect(seen.areaFailures).toBeGreaterThan(10);
    expect(seen.noAreaFailures).toBeGreaterThan(10);
  });
});
