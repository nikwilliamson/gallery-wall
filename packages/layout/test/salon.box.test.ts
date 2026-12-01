import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  ceilQ,
  clamp,
  clearRects,
  floorQ,
  grow,
  inside,
  overlapArea,
  right,
  roundQ,
  separation,
  top,
  truncQ,
  type Box,
} from '../src/salon/box';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

describe('rounding to the quantum grid', () => {
  it('rounds down, up, to nearest and toward zero', () => {
    expect([floorQ(7, 4), ceilQ(7, 4), roundQ(7, 4), truncQ(7, 4)]).toEqual([4, 8, 8, 4]);
    expect([floorQ(-7, 4), ceilQ(-7, 4), roundQ(-7, 4), truncQ(-7, 4)]).toEqual([-8, -4, -8, -4]);
    expect([floorQ(8, 4), ceilQ(8, 4), roundQ(8, 4), truncQ(8, 4)]).toEqual([8, 8, 8, 8]);
  });

  it('never returns negative zero', () => {
    for (const v of [ceilQ(-1, 4), roundQ(-1, 4), truncQ(-1, 4), floorQ(-0, 2)]) expect(Object.is(v, 0)).toBe(true);
  });

  it('clamps into a range', () => {
    expect([clamp(5, 0, 3), clamp(-1, 0, 3), clamp(2, 0, 3)]).toEqual([3, 0, 2]);
  });
});

describe('boxes', () => {
  const a = box(0, 0, 10, 20);

  it('has a right and a top edge', () => {
    expect([right(a), top(a)]).toEqual([10, 20]);
  });

  it('grows on every side', () => {
    expect(grow(a, 3)).toEqual(box(-3, -3, 16, 26));
    expect(grow(a, -2)).toEqual(box(2, 2, 6, 16));
  });

  it('knows when one box is inside another; shared edges count', () => {
    expect(inside(box(0, 0, 10, 20), a)).toBe(true);
    expect(inside(box(1, 1, 5, 5), a)).toBe(true);
    expect(inside(box(-1, 0, 5, 5), a)).toBe(false);
    expect(inside(box(0, -1, 5, 5), a)).toBe(false);
    expect(inside(box(6, 0, 5, 5), a)).toBe(false);
    expect(inside(box(0, 16, 5, 5), a)).toBe(false);
  });

  it('measures shared area, zero when apart or only touching', () => {
    expect(overlapArea(a, box(5, 10, 10, 20))).toBe(50);
    expect(overlapArea(a, box(10, 0, 5, 5))).toBe(0);
    expect(overlapArea(a, box(0, 30, 5, 5))).toBe(0);
  });

  it('measures separation as the larger axis gap, like the validator', () => {
    expect(separation(a, box(14, 0, 5, 5))).toBe(4);
    expect(separation(a, box(14, 27, 5, 5))).toBe(7); // diagonal: max(4, 7)
    expect(separation(a, box(10, 0, 5, 5))).toBe(0);
    expect(separation(a, box(5, 5, 5, 5))).toBeLessThan(0);
    expect(separation(box(14, 0, 5, 5), a)).toBe(4);
  });

  it('finds the bounding box, or null for nothing', () => {
    expect(boundsOf([])).toBeNull();
    expect(boundsOf([a, box(-5, 30, 5, 5)])).toEqual(box(-5, 0, 15, 35));
  });
});

describe('clearRects', () => {
  const zone = box(0, 0, 100, 60);
  const sorted = (rs: Box[]): Box[] => [...rs].sort((p, q) => p.x - q.x || p.y - q.y || p.w - q.w || p.h - q.h);

  it('returns the zone when nothing is in the way', () => {
    expect(clearRects(zone, [])).toEqual([zone]);
    expect(clearRects(zone, [box(200, 0, 10, 10), box(0, 60, 10, 10)])).toEqual([zone]);
  });

  it('finds the four maximal rectangles around a block in the middle', () => {
    expect(sorted(clearRects(zone, [box(40, 20, 20, 20)]))).toEqual(
      sorted([box(0, 0, 40, 60), box(60, 0, 40, 60), box(0, 0, 100, 20), box(0, 40, 100, 20)]),
    );
  });

  it('splits the zone in two beside a full-height block (a door)', () => {
    expect(sorted(clearRects(zone, [box(30, -5, 20, 100)]))).toEqual([box(0, 0, 30, 60), box(50, 0, 50, 60)]);
  });

  it('leaves the rectangle above a block that stands on the floor (a sofa)', () => {
    const found = sorted(clearRects(zone, [box(20, 0, 60, 25)]));
    expect(found).toEqual(sorted([box(0, 0, 20, 60), box(80, 0, 20, 60), box(0, 25, 100, 35)]));
  });

  it('handles overlapping blocks and reports each rectangle once', () => {
    const found = clearRects(zone, [box(40, 0, 20, 30), box(50, 20, 20, 40)]);
    expect(new Set(found.map((r) => JSON.stringify(r))).size).toBe(found.length);
    for (const r of found) {
      expect(inside(r, zone)).toBe(true);
      expect(overlapArea(r, box(40, 0, 20, 30)) + overlapArea(r, box(50, 20, 20, 40))).toBe(0);
    }
    // Nothing found is inside another.
    for (const p of found) for (const q of found) if (p !== q) expect(inside(p, q)).toBe(false);
  });

  it('returns nothing when the zone is fully covered', () => {
    expect(clearRects(zone, [box(-10, -10, 200, 200)])).toEqual([]);
  });
});
