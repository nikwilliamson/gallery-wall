import { describe, expect, it } from 'vitest';
import { CHIP_ROW_PX, productTileHeight, TILE_BASE_PX, tileOffsets, windowRange } from './windowRange';

describe('tileOffsets', () => {
  it('is the running total of the heights, from 0, one longer than the list', () => {
    expect(tileOffsets([100, 100, 100, 100, 100])).toEqual([0, 100, 200, 300, 400, 500]);
    expect(tileOffsets([72, 128, 100])).toEqual([0, 72, 200, 300]);
    expect(tileOffsets([])).toEqual([0]);
  });
});

describe('windowRange', () => {
  const off = tileOffsets([100, 100, 100, 100, 100]);

  it('takes every row that meets the viewport, widened by the overscan on both sides', () => {
    expect(windowRange(off, 150, 200, 0)).toEqual({ start: 1, end: 4 });
    expect(windowRange(off, 150, 200, 100)).toEqual({ start: 0, end: 5 });
    expect(windowRange(off, 480, 200, 0)).toEqual({ start: 4, end: 5 });
  });

  it('a row that only touches an edge is not taken', () => {
    expect(windowRange(off, 100, 200, 0)).toEqual({ start: 1, end: 3 });
    expect(windowRange(off, 0, 100, 0)).toEqual({ start: 0, end: 1 });
  });

  it('stays inside the list: scrolled past either end, or with nothing in it', () => {
    expect(windowRange(off, -300, 200, 0)).toEqual({ start: 0, end: 0 });
    expect(windowRange(off, 900, 200, 0)).toEqual({ start: 5, end: 5 });
    expect(windowRange(off, 0, 10_000, 400)).toEqual({ start: 0, end: 5 });
    expect(windowRange([0], 0, 300, 400)).toEqual({ start: 0, end: 0 });
  });

  it('works with rows of different heights, as product tiles are', () => {
    const mixed = tileOffsets([72, 128, 100, 156, 72]);
    // [0, 72, 200, 300, 456, 528]
    expect(windowRange(mixed, 210, 100, 0)).toEqual({ start: 2, end: 4 });
    expect(windowRange(mixed, 210, 100, 20)).toEqual({ start: 1, end: 4 });
  });
});

describe('productTileHeight', () => {
  it('is the tile without chips and one chip row per row of sizes', () => {
    expect(productTileHeight(5, 4)).toBe(128);
    expect(productTileHeight(1, 3)).toBe(TILE_BASE_PX + CHIP_ROW_PX);
    expect(productTileHeight(3, 3)).toBe(TILE_BASE_PX + CHIP_ROW_PX);
    expect(productTileHeight(8, 3)).toBe(TILE_BASE_PX + 3 * CHIP_ROW_PX);
  });

  it('never puts fewer than one chip on a row', () => {
    expect(productTileHeight(2, 0)).toBe(TILE_BASE_PX + 2 * CHIP_ROW_PX);
  });
});
