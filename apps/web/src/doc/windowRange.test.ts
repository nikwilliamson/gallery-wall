import { describe, expect, it } from 'vitest';
import { CHIP_ROW_PX, chipGrid, SWATCH_ROW_PX, TEXT_LINE_PX, TILE_CHROME_PX, tileHeight, tileOffsets, tileText, windowRange } from './windowRange';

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

  it('measures from where the list starts in the scroller', () => {
    // The list starts 250px down: scrolled 150px, a 200px view shows only its first 100px.
    expect(windowRange(off, 150, 200, 0, 250)).toEqual({ start: 0, end: 1 });
    expect(windowRange(off, 400, 200, 0, 250)).toEqual({ start: 1, end: 4 });
    // Not yet scrolled to the list at all.
    expect(windowRange(off, 0, 200, 0, 250)).toEqual({ start: 0, end: 0 });
    expect(windowRange(off, 0, 200, 100, 250)).toEqual({ start: 0, end: 1 });
    // The same band as a list at the top, moved by its offset.
    expect(windowRange(off, 150 + 250, 200, 100, 250)).toEqual(windowRange(off, 150, 200, 100));
  });
});

describe('chipGrid', () => {
  it('fills rows in order', () => {
    expect(chipGrid([1, 1, 1, 1, 1], 3)).toEqual({
      cells: [
        { row: 0, col: 0, span: 1 },
        { row: 0, col: 1, span: 1 },
        { row: 0, col: 2, span: 1 },
        { row: 1, col: 0, span: 1 },
        { row: 1, col: 1, span: 1 },
      ],
      rows: 2,
    });
  });

  it('a wide chip that does not fit on the row starts the next, and nothing goes back into the gap', () => {
    const { cells, rows } = chipGrid([1, 1, 2, 1], 3);
    expect(cells.map((c) => [c.row, c.col])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 2],
    ]);
    expect(rows).toBe(2);
  });

  it('keeps spans within the grid', () => {
    expect(chipGrid([5, 0], 2).cells).toEqual([
      { row: 0, col: 0, span: 2 },
      { row: 1, col: 0, span: 1 },
    ]);
    expect(chipGrid([1, 1], 0).rows).toBe(2);
    expect(chipGrid([], 3)).toEqual({ cells: [], rows: 0 });
  });
});

describe('tileText', () => {
  it('puts the price beside a name that fits with it on one line', () => {
    expect(tileText({ name: 100, meta: 150, price: 60 }, 200, 8)).toEqual({ nameLines: 1, metaLines: 1, priceBesideName: true, lines: 2 });
  });

  it('gives the price a line of its own rather than let it make the name wrap', () => {
    expect(tileText({ name: 180, meta: 150, price: 60 }, 200, 8)).toEqual({ nameLines: 1, metaLines: 1, priceBesideName: false, lines: 3 });
    expect(tileText({ name: 300, meta: 150, price: 60 }, 200, 8)).toEqual({ nameLines: 2, metaLines: 1, priceBesideName: false, lines: 4 });
  });

  it('lets a long retailer and finish take a second line', () => {
    expect(tileText({ name: 100, meta: 230, price: 60 }, 200, 8)).toMatchObject({ metaLines: 2, lines: 3 });
  });
});

describe('tileHeight', () => {
  it('is the chrome, the lines of text and the rows of chips', () => {
    expect(tileHeight(2, 1)).toBe(TILE_CHROME_PX + 2 * TEXT_LINE_PX + CHIP_ROW_PX);
    expect(tileHeight(2, 1)).toBe(79);
    expect(tileHeight(4, 3)).toBe(19 + 64 + 84);
  });

  it('the brief’s five sizes four to a row, in today’s terms: two chip rows under a name and a retailer line', () => {
    // Was productTileHeight(5, 4) === 128 (72 + 2 × 28) before tiles measured their text.
    const { rows } = chipGrid([1, 1, 1, 1, 1], 4);
    expect(rows).toBe(2);
    expect(tileHeight(2, rows)).toBe(107);
    expect(tileHeight(3, rows)).toBe(123);
    expect(tileHeight(4, rows)).toBe(139);
  });

  it('a tile offering several finishes adds a row of swatches, or two when they wrap', () => {
    expect(SWATCH_ROW_PX).toBe(28);
    expect(tileHeight(2, 2, 0)).toBe(107);
    expect(tileHeight(2, 2, 1)).toBe(135);
    // The ten finishes of West Elm's oversized frame, nine to a row at 256px: two rows.
    expect(Math.ceil(10 / Math.floor((256 + 4) / 28))).toBe(2);
    expect(tileHeight(2, 3, 2)).toBe(19 + 32 + 56 + 84);
  });
});
