import { describe, expect, it } from 'vitest';
import {
  bottom,
  centerX2,
  centerY2,
  contains,
  inflate,
  inflateSides,
  left,
  rect,
  right,
  top,
  translate,
  union,
} from '../src/rect';

describe('rect', () => {
  it('builds a rect and exposes its edges', () => {
    const r = rect(10, 20, 30, 40);
    expect(r).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect([left(r), bottom(r), right(r), top(r)]).toEqual([10, 20, 40, 60]);
  });

  it('rejects negative sizes and fractional values', () => {
    expect(() => rect(0, 0, -1, 5)).toThrow(RangeError);
    expect(() => rect(0, 0, 5, -1)).toThrow(RangeError);
    expect(() => rect(0.5, 0, 5, 5)).toThrow(RangeError);
  });

  it('allows a zero-size rect', () => {
    expect(rect(3, 4, 0, 0)).toEqual({ x: 3, y: 4, w: 0, h: 0 });
  });
});

describe('centerX2 / centerY2', () => {
  it('returns twice the center so odd sizes stay whole', () => {
    expect(centerX2(rect(10, 0, 5, 7))).toBe(25);
    expect(centerY2(rect(10, 3, 5, 7))).toBe(13);
    expect(centerX2(rect(-10, 0, 4, 4))).toBe(-16);
  });
});

describe('translate', () => {
  it('moves the corner and keeps the size', () => {
    expect(translate(rect(10, 20, 30, 40), -15, 5)).toEqual({ x: -5, y: 25, w: 30, h: 40 });
  });

  it('rejects a fractional move', () => {
    expect(() => translate(rect(0, 0, 1, 1), 0.5, 0)).toThrow(RangeError);
  });
});

describe('inflate', () => {
  const r = rect(10, 20, 30, 40);

  it('grows on every side', () => {
    expect(inflate(r, 5)).toEqual({ x: 5, y: 15, w: 40, h: 50 });
  });

  it('is the identity for zero', () => {
    expect(inflate(r, 0)).toEqual(r);
  });

  it('shrinks for a negative amount', () => {
    expect(inflate(r, -5)).toEqual({ x: 15, y: 25, w: 20, h: 30 });
  });

  it('clamps one axis at zero size about its center', () => {
    // Width 30 collapses at -15 and beyond; height 40 survives at -16.
    expect(inflate(r, -16)).toEqual({ x: 25, y: 36, w: 0, h: 8 });
  });

  it('clamps both axes at zero size about the center', () => {
    expect(inflate(r, -100)).toEqual({ x: 25, y: 40, w: 0, h: 0 });
  });

  it('floors the collapsed center of an odd-sized rect', () => {
    expect(inflate(rect(0, 0, 5, 7), -10)).toEqual({ x: 2, y: 3, w: 0, h: 0 });
  });
});

describe('inflateSides', () => {
  it('grows each side independently', () => {
    expect(inflateSides(rect(10, 20, 30, 40), 1, 2, 3, 4)).toEqual({ x: 9, y: 18, w: 34, h: 46 });
  });

  it('mixes growing and shrinking', () => {
    expect(inflateSides(rect(10, 20, 30, 40), -5, 0, 5, -10)).toEqual({ x: 15, y: 20, w: 30, h: 30 });
  });
});

describe('contains', () => {
  const outer = rect(0, 0, 100, 100);

  it('is true for a rect strictly inside', () => {
    expect(contains(outer, rect(10, 10, 20, 20))).toBe(true);
  });

  it('counts shared edges as inside', () => {
    expect(contains(outer, outer)).toBe(true);
    expect(contains(outer, rect(0, 0, 100, 10))).toBe(true);
    expect(contains(outer, rect(90, 90, 10, 10))).toBe(true);
  });

  it('is false when any side pokes out', () => {
    expect(contains(outer, rect(-1, 10, 20, 20))).toBe(false);
    expect(contains(outer, rect(10, -1, 20, 20))).toBe(false);
    expect(contains(outer, rect(90, 10, 11, 20))).toBe(false);
    expect(contains(outer, rect(10, 90, 20, 11))).toBe(false);
  });
});

describe('union', () => {
  it('is null for an empty list', () => {
    expect(union([])).toBeNull();
  });

  it('is the rect itself for one input', () => {
    expect(union([rect(1, 2, 3, 4)])).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });

  it('covers every input', () => {
    expect(union([rect(10, 10, 10, 10), rect(-5, 15, 10, 30), rect(30, 0, 5, 5)])).toEqual({
      x: -5,
      y: 0,
      w: 40,
      h: 45,
    });
  });
});
