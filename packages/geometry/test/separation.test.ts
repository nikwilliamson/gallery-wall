import { describe, expect, it } from 'vitest';
import { inches, overlaps, rect, separation, sx } from '../src';

describe('sx', () => {
  it('rejects fractional sixteenths', () => {
    expect(() => sx(1.5)).toThrow(RangeError);
    expect(inches(57)).toBe(912);
  });
});

describe('separation', () => {
  const a = rect(0, 0, 160, 160);

  it('is zero for touching rects, which do not overlap', () => {
    const b = rect(160, 0, 160, 160);
    expect(separation(a, b)).toBe(0);
    expect(overlaps(a, b)).toBe(false);
  });

  it('is negative for overlapping rects', () => {
    expect(separation(a, rect(100, 100, 160, 160))).toBe(-60);
    expect(overlaps(a, rect(100, 100, 160, 160))).toBe(true);
  });

  it('uses the larger axis gap for diagonal neighbors', () => {
    // 1" right and 1" up: closer than a 2" gap.
    expect(separation(a, rect(176, 176, 160, 160))).toBe(16);
    // 1" right but 3" up: far enough for a 2" gap.
    expect(separation(a, rect(176, 208, 160, 160))).toBe(48);
  });
});
