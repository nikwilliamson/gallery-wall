/**
 * Soundness of a Row or Grid failure, by brute force on small walls.
 *
 * If Row or Grid says the pieces do not fit, then there is no place on the wall where the smallest
 * unbroken arrangement at the requested gap would be legal: every position on the quantum grid is
 * tried, with the validator's own `separation` rule and no use of the clear-region search. And the
 * other way round for what a success promises: it passes the validator, in input order.
 */
import { contains, rect, separation, sx, type Rect } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { layoutGrid } from '../src/grid';
import { layoutRow } from '../src/row';
import type { LayoutItem, LayoutOptions, Obstacle } from '../src/types';
import { validatePlacements } from '../src/validate';

const ceilTo = (v: number, q: number): number => Math.ceil(v / q) * q;

/** True when a `w` x `h` rectangle has a legal position with its corner on the quantum grid. */
function fitsSomewhere(w: number, h: number, zone: Rect, obstacles: readonly Obstacle[], q: number): boolean {
  for (let x = ceilTo(zone.x, q); x + w <= zone.x + zone.w; x += q) {
    for (let y = ceilTo(zone.y, q); y + h <= zone.y + zone.h; y += q) {
      const r = rect(x, y, w, h);
      if (contains(zone, r) && obstacles.every((o) => separation(r, o.rect) >= o.clearance)) return true;
    }
  }
  return false;
}

const wallArb = fc.record({
  zone: fc.record({
    x: fc.integer({ min: -6, max: 6 }),
    y: fc.integer({ min: -6, max: 6 }),
    w: fc.integer({ min: 8, max: 64 }),
    h: fc.integer({ min: 8, max: 44 }),
  }),
  items: fc.array(fc.record({ w: fc.integer({ min: 1, max: 14 }), h: fc.integer({ min: 1, max: 14 }) }), {
    minLength: 1,
    maxLength: 6,
  }),
  obstacles: fc.array(
    fc.record({
      x: fc.integer({ min: -10, max: 70 }),
      y: fc.integer({ min: -10, max: 50 }),
      w: fc.integer({ min: 0, max: 24 }),
      h: fc.integer({ min: 0, max: 24 }),
      clearance: fc.integer({ min: 0, max: 4 }),
    }),
    { maxLength: 4 },
  ),
  gap: fc.integer({ min: 0, max: 6 }),
  quantum: fc.constantFrom(1, 2),
  rowAlign: fc.constantFrom('center' as const, 'top' as const, 'bottom' as const),
  anchorY: fc.option(fc.integer({ min: -10, max: 50 }), { nil: undefined }),
});

type Wall = typeof wallArb extends fc.Arbitrary<infer T> ? T : never;

function build(wall: Wall, mode: 'row' | 'grid') {
  const q = wall.quantum;
  const zone = rect(wall.zone.x, wall.zone.y, wall.zone.w, wall.zone.h);
  const items: LayoutItem[] = wall.items.map((it, i) => ({ id: `i${i}`, w: sx(it.w), h: sx(it.h) }));
  const obstacles: Obstacle[] = wall.obstacles.map((o, i) => ({
    id: `o${i}`,
    rect: rect(o.x, o.y, o.w, o.h),
    clearance: sx(o.clearance),
  }));
  const opts: LayoutOptions = {
    mode,
    gap: sx(wall.gap),
    seed: 1,
    quantum: sx(q),
    rowAlign: wall.rowAlign,
    ...(wall.anchorY === undefined ? {} : { anchorY: sx(wall.anchorY) }),
  };
  return { q, zone, items, obstacles, opts };
}

describe('a Row failure is sound', () => {
  it('no legal place for the packed row exists when Row fails', () => {
    let failures = 0;
    let moved = 0;
    fc.assert(
      fc.property(wallArb, (wall) => {
        const { q, zone, items, obstacles, opts } = build(wall, 'row');
        const result = layoutRow(items, obstacles, zone, opts);

        // The packed row, computed here independently: each piece starts on the grid, `gap` after the last.
        let cursor = 0;
        let end = 0;
        for (const it of items) {
          const x = ceilTo(cursor, q);
          end = x + it.w;
          cursor = end + wall.gap;
        }
        const tallest = Math.max(...items.map((it) => it.h));

        if (result.ok) {
          expect(validatePlacements(items, result.placements, obstacles, zone, opts.gap)).toEqual([]);
          expect(result.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
          for (const p of result.placements) expect([Math.abs(p.x % q), Math.abs(p.y % q)]).toEqual([0, 0]);
          if (result.warnings.some((w) => w.distance !== undefined)) moved++;
          return;
        }
        failures++;
        expect(result.needed).toEqual({ w: end, h: tallest });
        expect(fitsSomewhere(end, tallest, zone, obstacles, q)).toBe(false);
        // The suggested gap really fits, and it is never worse than packing the row into some legal place.
        const g = result.suggestion.gapThatFits;
        if (g !== null) {
          const retry = layoutRow(items, obstacles, zone, { ...opts, gap: g });
          if (!retry.ok) throw new Error('the suggested gap does not fit');
          expect(validatePlacements(items, retry.placements, obstacles, zone, g)).toEqual([]);
        }
        for (let smaller = ceilTo(wall.gap, q) - q; smaller > (g ?? -1); smaller -= q) {
          let c = 0;
          let e = 0;
          for (const it of items) {
            const x = ceilTo(c, q);
            e = x + it.w;
            c = e + smaller;
          }
          expect(fitsSomewhere(e, tallest, zone, obstacles, q)).toBe(false);
        }
      }),
      { numRuns: 1500, seed: 20261202 },
    );
    // The walls must exercise both outcomes.
    expect(failures).toBeGreaterThan(100);
    expect(moved).toBeGreaterThan(50);
  });
});

describe('a Grid failure is sound', () => {
  it('no legal place for any rows x cols block exists when Grid fails', () => {
    let failures = 0;
    let moved = 0;
    fc.assert(
      fc.property(wallArb, (wall) => {
        const { q, zone, items, obstacles, opts } = build(wall, 'grid');
        const result = layoutGrid(items, obstacles, zone, opts);
        const n = items.length;
        const cellW = Math.max(...items.map((it) => it.w));
        const cellH = Math.max(...items.map((it) => it.h));
        const blocks = (gap: number): { w: number; h: number }[] => {
          const pitchX = ceilTo(cellW + gap, q);
          const pitchY = ceilTo(cellH + gap, q);
          return Array.from({ length: n }, (_, i) => {
            const cols = i + 1;
            return { w: (cols - 1) * pitchX + cellW, h: (Math.ceil(n / cols) - 1) * pitchY + cellH };
          });
        };

        if (result.ok) {
          expect(validatePlacements(items, result.placements, obstacles, zone, opts.gap)).toEqual([]);
          expect(result.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
          for (const p of result.placements) expect([Math.abs(p.x % q), Math.abs(p.y % q)]).toEqual([0, 0]);
          if (result.warnings.some((w) => w.code === 'off-centerline') && obstacles.length > 0) moved++;
          return;
        }
        failures++;
        for (const b of blocks(wall.gap)) expect(fitsSomewhere(b.w, b.h, zone, obstacles, q)).toBe(false);
        // `needed` is one of those blocks.
        expect(blocks(wall.gap)).toContainEqual(result.needed);
        const g = result.suggestion.gapThatFits;
        if (g !== null) {
          const retry = layoutGrid(items, obstacles, zone, { ...opts, gap: g });
          if (!retry.ok) throw new Error('the suggested gap does not fit');
          expect(validatePlacements(items, retry.placements, obstacles, zone, g)).toEqual([]);
        }
        for (let smaller = ceilTo(wall.gap, q) - q; smaller > (g ?? -1); smaller -= q) {
          for (const b of blocks(smaller)) expect(fitsSomewhere(b.w, b.h, zone, obstacles, q)).toBe(false);
        }
      }),
      { numRuns: 1500, seed: 20261202 },
    );
    expect(failures).toBeGreaterThan(100);
    expect(moved).toBeGreaterThan(20);
  });
});
