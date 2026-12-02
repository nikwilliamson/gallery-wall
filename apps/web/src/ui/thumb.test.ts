import { describe, expect, it } from 'vitest';
import { fitScale, LIBRARY_SCALE, thumbSize } from './thumb';

describe('thumbnail sizing', () => {
  it('keeps proportion', () => expect(thumbSize(16 * 16, 20 * 16, LIBRARY_SCALE)).toEqual({ w: 22, h: 28 }));
  it('never drops under the minimum', () => expect(thumbSize(72 * 16, 1 * 16, fitScale(72 * 16, 16, 18))).toEqual({ w: 18, h: 3 }));
  it('fits the longer side to the box', () => expect(fitScale(10 * 16, 8 * 16, 18) * 10 * 16).toBeCloseTo(18));
  it('survives a zero size', () => expect(thumbSize(0, 0, 1)).toEqual({ w: 3, h: 3 }));
});
