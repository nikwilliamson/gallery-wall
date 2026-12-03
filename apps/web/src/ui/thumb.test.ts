import { describe, expect, it } from 'vitest';
import { LIBRARY_SCALE, ROW_THUMB_MIN_PX, ROW_THUMB_PX, rowThumbSize, thumbSize } from './thumb';

const IN = 16;

describe('thumbnail sizing', () => {
  it('keeps proportion', () => expect(thumbSize(16 * IN, 20 * IN, LIBRARY_SCALE)).toEqual({ w: 22, h: 28 }));
  it('survives a zero size', () => expect(thumbSize(0, 0, 1)).toEqual({ w: 3, h: 3 }));
});

describe('a Layers row thumbnail', () => {
  const largest = 36 * IN;

  it('fills the slot along the longer side of the largest piece on the wall', () => {
    expect(rowThumbSize(24 * IN, 36 * IN, largest)).toEqual({ w: 13, h: ROW_THUMB_PX });
    expect(rowThumbSize(36 * IN, 24 * IN, largest)).toEqual({ w: ROW_THUMB_PX, h: 13 });
  });

  it('draws a smaller piece smaller, keeping its shape', () => {
    expect(rowThumbSize(16 * IN, 20 * IN, largest)).toEqual({ w: 12, h: 15 });
    const sizes = [[5, 7], [8, 10], [11, 14], [16, 20]].map(([w, h]) => rowThumbSize(w! * IN, h! * IN, 50 * IN).h);
    // Beside a 50" TV, four frame sizes still come out as four sizes.
    expect(new Set(sizes).size).toBe(4);
  });

  it('brings a tiny piece up to the minimum, keeping its shape', () => {
    expect(rowThumbSize(IN, 2 * IN, largest)).toEqual({ w: 4, h: ROW_THUMB_MIN_PX });
    expect(rowThumbSize(IN, IN, largest)).toEqual({ w: ROW_THUMB_MIN_PX, h: ROW_THUMB_MIN_PX });
  });

  it('keeps a thin piece (a shelf) visible', () => {
    expect(rowThumbSize(36 * IN, 12, largest)).toEqual({ w: ROW_THUMB_PX, h: 3 });
  });

  it('draws a piece alone on the wall at the full slot', () => {
    expect(rowThumbSize(5 * IN, 7 * IN, 7 * IN)).toEqual({ w: 14, h: ROW_THUMB_PX });
  });

  it('survives a zero size', () => {
    expect(rowThumbSize(0, 0, largest)).toEqual({ w: ROW_THUMB_MIN_PX, h: ROW_THUMB_MIN_PX });
    expect(rowThumbSize(IN, IN, 0)).toEqual({ w: ROW_THUMB_MIN_PX, h: ROW_THUMB_MIN_PX });
  });
});
