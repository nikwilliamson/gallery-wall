/**
 * Clear-region search: hand-computed walls, then the defining property by brute force.
 * A rectangle is a legal place for a piece exactly when it lies inside some clear region.
 */
import { contains, rect, separation, sx, type Rect } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clearRegions, inchesText, largestClear } from '../src/regions';
import type { Obstacle } from '../src/types';

const obstacle = (id: string, x: number, y: number, w: number, h: number, clearance = 0): Obstacle => ({
  id,
  rect: rect(x, y, w, h),
  clearance: sx(clearance),
});

const legal = (r: Rect, zone: Rect, obstacles: readonly Obstacle[]): boolean =>
  contains(zone, r) && obstacles.every((o) => separation(r, o.rect) >= o.clearance);

describe('clearRegions: hand-computed', () => {
  const zone = rect(0, 0, 100, 100);

  it('is the zone itself when nothing is in it', () => {
    expect(clearRegions(zone, [])).toEqual([zone]);
    // An obstacle whose keep-out only touches the zone's edge takes nothing away.
    expect(clearRegions(zone, [obstacle('out', 110, 0, 20, 100, 10)])).toEqual([zone]);
  });

  it('finds the four slabs around a post, largest first, then leftmost, lowest, widest', () => {
    expect(clearRegions(zone, [obstacle('post', 40, 40, 20, 20)])).toEqual([
      rect(0, 0, 100, 40), // below
      rect(0, 0, 40, 100), // left
      rect(0, 60, 100, 40), // above
      rect(60, 0, 40, 100), // right
    ]);
  });

  it('grows the obstacle by its clearance', () => {
    // A door at the left edge, 30 wide and 80 tall, kept 5 away: clear beside it and above it.
    expect(clearRegions(zone, [obstacle('door', 0, 0, 30, 80, 5)])).toEqual([
      rect(35, 0, 65, 100), // beside the door: 6500
      rect(0, 85, 100, 15), // above it: 1500
    ]);
  });

  it('splits around two obstacles and keeps only maximal rectangles', () => {
    // A door at the left (0..30 x 0..80) and a window at the right (60..100 x 40..70).
    const regions = clearRegions(zone, [obstacle('door', 0, 0, 30, 80), obstacle('window', 60, 40, 40, 30)]);
    expect(regions).toEqual([
      rect(30, 0, 30, 100), // between them, floor to ceiling: 3000
      rect(30, 0, 70, 40), // under the window: 2800
      rect(30, 70, 70, 30), // over the window, beside the door: 2100
      rect(0, 80, 100, 20), // over both: 2000
    ]);
    expect(largestClear(regions)).toEqual({ w: 30, h: 100 });
  });

  it('is empty when the keep-outs cover the zone', () => {
    const regions = clearRegions(zone, [obstacle('wall', 10, 10, 80, 80, 10)]);
    expect(regions).toEqual([]);
    expect(largestClear(regions)).toEqual({ w: 0, h: 0 });
  });

  it('treats a zero-size obstacle as a point a piece may touch but not cover', () => {
    const regions = clearRegions(zone, [obstacle('nail', 50, 50, 0, 0)]);
    expect(regions).toEqual([rect(0, 0, 100, 50), rect(0, 0, 50, 100), rect(0, 50, 100, 50), rect(50, 0, 50, 100)]);
  });

  it('does not depend on the order of the obstacles', () => {
    const a = obstacle('a', 10, 20, 30, 15, 4);
    const b = obstacle('b', 55, 5, 12, 70, 2);
    const c = obstacle('c', 30, 60, 50, 10, 0);
    expect(clearRegions(zone, [c, a, b])).toEqual(clearRegions(zone, [a, b, c]));
  });
});

describe('clearRegions: by brute force on small walls', () => {
  const wallArb = fc.record({
    zone: fc.record({
      x: fc.integer({ min: -3, max: 3 }),
      y: fc.integer({ min: -3, max: 3 }),
      w: fc.integer({ min: 1, max: 12 }),
      h: fc.integer({ min: 1, max: 10 }),
    }),
    obstacles: fc.array(
      fc.record({
        x: fc.integer({ min: -4, max: 14 }),
        y: fc.integer({ min: -4, max: 12 }),
        w: fc.integer({ min: 0, max: 6 }),
        h: fc.integer({ min: 0, max: 6 }),
        clearance: fc.integer({ min: 0, max: 2 }),
      }),
      { maxLength: 4 },
    ),
  });

  it('a rectangle with some area is legal exactly when a region contains it; regions are maximal, distinct and ordered', () => {
    fc.assert(
      fc.property(wallArb, (wall) => {
        const zone = rect(wall.zone.x, wall.zone.y, wall.zone.w, wall.zone.h);
        const obstacles = wall.obstacles.map((o, i) => obstacle(`o${i}`, o.x, o.y, o.w, o.h, o.clearance));
        const regions = clearRegions(zone, obstacles);

        let largest = 0;
        for (let x = zone.x; x <= zone.x + zone.w; x++) {
          for (let y = zone.y; y <= zone.y + zone.h; y++) {
            for (let w = 1; x + w <= zone.x + zone.w; w++) {
              for (let h = 1; y + h <= zone.y + zone.h; h++) {
                const r = rect(x, y, w, h);
                const ok = legal(r, zone, obstacles);
                expect(regions.some((region) => contains(region, r))).toBe(ok);
                if (ok) largest = Math.max(largest, w * h);
              }
            }
          }
        }

        for (const [i, r] of regions.entries()) {
          expect(r.w).toBeGreaterThan(0);
          expect(r.h).toBeGreaterThan(0);
          expect(legal(r, zone, obstacles)).toBe(true);
          // Maximal: one more unit on any side is outside the zone or too close to an obstacle.
          expect(legal(rect(r.x - 1, r.y, r.w + 1, r.h), zone, obstacles)).toBe(false);
          expect(legal(rect(r.x, r.y - 1, r.w, r.h + 1), zone, obstacles)).toBe(false);
          expect(legal(rect(r.x, r.y, r.w + 1, r.h), zone, obstacles)).toBe(false);
          expect(legal(rect(r.x, r.y, r.w, r.h + 1), zone, obstacles)).toBe(false);
          for (const other of regions.slice(i + 1)) {
            expect(other).not.toEqual(r);
            expect(other.w * other.h).toBeLessThanOrEqual(r.w * r.h);
          }
        }
        const first = largestClear(regions);
        expect(first.w * first.h).toBe(largest);
        expect(clearRegions(zone, obstacles)).toEqual(regions);
      }),
      { numRuns: 300, seed: 20261202 },
    );
  });
});

describe('inchesText', () => {
  it('writes sixteenths as inches with the fraction reduced', () => {
    expect(inchesText(0)).toBe('0"');
    expect(inchesText(128)).toBe('8"');
    expect(inchesText(536)).toBe('33 1/2"');
    expect(inchesText(2)).toBe('1/8"');
    expect(inchesText(447)).toBe('27 15/16"');
    expect(inchesText(-124)).toBe('7 3/4"');
  });
});
