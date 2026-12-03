import { inches } from '@salon/geometry';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  catalogFrameItem,
  finishColor,
  groupCatalog,
  parseCsv,
  parseFrameCatalog,
  parseInches,
  parsePrice,
  parseSizePair,
  type CatalogFrame,
} from './frameCatalog';
import { openingFor, UNKNOWN_COLOR_HEX } from './framing';

const HEADER =
  'Retailer,Product,Finish,Size (in),Art W (no mat),Art H (no mat),Art size with included mat(s),Mat opening,Frame W,Frame H,Frame D,Price,Reg. price,URL,Notes';

function one(line: string): CatalogFrame {
  const [row] = parseFrameCatalog(`${HEADER}\r\n${line}\r\n`);
  if (row === undefined) throw new Error('no row parsed');
  return row;
}

function drawn(line: string) {
  const result = catalogFrameItem(one(line));
  if (!result.ok) throw new Error(`not drawn: ${result.reason}`);
  return result;
}

describe('parseCsv', () => {
  it('splits rows and fields, dropping the BOM and a trailing newline', () => {
    expect(parseCsv('﻿a,b\r\nc,d\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseCsv('a,,c\n')).toEqual([['a', '', 'c']]);
  });

  it('reads quoted fields with commas, quotes and newlines', () => {
    expect(parseCsv('"brass, black","20"" round","two\nlines"\n')).toEqual([['brass, black', '20" round', 'two\nlines']]);
  });
});

describe('parseInches', () => {
  it('reads whole numbers, decimals and fraction characters', () => {
    expect(parseInches('5')).toBe(5);
    expect(parseInches('10.375')).toBe(10.375);
    expect(parseInches('12½')).toBe(12.5);
    expect(parseInches('19¾')).toBe(19.75);
    expect(parseInches('8¼')).toBe(8.25);
    expect(parseInches(' 7 ')).toBe(7);
  });

  it('rejects anything else', () => {
    expect(parseInches('')).toBeNull();
    expect(parseInches('3 round')).toBeNull();
    expect(parseInches('0')).toBeNull();
    expect(parseInches('-4')).toBeNull();
  });
});

describe('parseSizePair', () => {
  it('reads width x height as written', () => {
    expect(parseSizePair('8x10')).toEqual({ w: 8, h: 10 });
    expect(parseSizePair('20x16')).toEqual({ w: 20, h: 16 });
    expect(parseSizePair('19¾x27½')).toEqual({ w: 19.75, h: 27.5 });
    expect(parseSizePair('10.375 x 12.375')).toEqual({ w: 10.375, h: 12.375 });
  });

  it('finds the first size inside mat text', () => {
    expect(parseSizePair('White mat (floats 5x7 art)')).toEqual({ w: 5, h: 7 });
    expect(parseSizePair('8x10 or 5x7')).toEqual({ w: 8, h: 10 });
  });

  it('is null without a size', () => {
    expect(parseSizePair('3 round')).toBeNull();
    expect(parseSizePair('')).toBeNull();
  });
});

describe('parsePrice', () => {
  it('reads dollars', () => {
    expect(parsePrice('$55.00')).toBe(55);
    expect(parsePrice('$1,299.50')).toBe(1299.5);
    expect(parsePrice('$29')).toBe(29);
  });

  it('is null for blanks and ranges', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('$135–$329')).toBeNull();
  });
});

describe('finishColor', () => {
  it('maps finish names to a colour', () => {
    expect(finishColor('Black')).toEqual({ hex: '#1f1f1f', known: true });
    expect(finishColor('Soft Black').hex).toBe('#1f1f1f');
    expect(finishColor('walnut effect').hex).toBe('#5c3d2a');
    expect(finishColor('Polished Brass').known).toBe(true);
  });

  it('uses the first finish of a list and ignores a /Mat suffix', () => {
    expect(finishColor('brass, black, silver')).toEqual(finishColor('Brass'));
    expect(finishColor('Black/Brass')).toEqual(finishColor('Black'));
    expect(finishColor('White/Mat')).toEqual(finishColor('White'));
  });

  it('draws an unknown or blank finish in the unknown grey', () => {
    expect(finishColor('')).toEqual({ hex: UNKNOWN_COLOR_HEX, known: false });
    expect(finishColor('Multicolored')).toEqual({ hex: UNKNOWN_COLOR_HEX, known: false });
  });
});

describe('parseFrameCatalog', () => {
  it('reads a row by header name', () => {
    const row = one('CB2,Abel Black Picture Frame,Black,5x7,5,7,,,6,8,0.66,$55.00,$70.00,https://example.com/a,A note');
    expect(row).toEqual({
      line: 2,
      retailer: 'CB2',
      product: 'Abel Black Picture Frame',
      finish: 'Black',
      sizeLabel: '5x7',
      sizeClass: null,
      art: { w: 5, h: 7 },
      matText: '',
      matOpening: null,
      frame: { w: 6, h: 8 },
      depth: 0.66,
      price: 55,
      regPrice: 70,
      url: 'https://example.com/a',
      notes: 'A note',
    });
  });

  it('reads the size class by its header wherever it stands, blank for an unknown value or with no such column', () => {
    const header = HEADER.replace('Size (in),', 'Size (in),Size class,');
    const rows = parseFrameCatalog(
      [header, 'X,A,Black,5x7,xs,5,7,,,6,8,,$1,,u,', 'X,B,Black,24x36, LG ,24,36,,,26,38,,$2,,u,', 'X,C,Black,8x10,medium,8,10,,,9,11,,$3,,u,', 'X,D,Black,8x10,,8,10,,,9,11,,$4,,u,'].join('\r\n'),
    );
    expect(rows.map((r) => r.sizeClass)).toEqual(['xs', 'lg', null, null]);
    expect(rows.map((r) => r.price)).toEqual([1, 2, 3, 4]);
    expect(one('CB2,Abel,Black,5x7,5,7,,,6,8,,,,u,').sizeClass).toBeNull();
  });

  it('throws when a column is missing', () => {
    expect(() => parseFrameCatalog('Retailer,Product\r\nCB2,Abel\r\n')).toThrow(/Finish/);
  });
});

describe('catalogFrameItem', () => {
  it('draws a plain frame with its moulding worked out from the art size', () => {
    const { item, flags } = drawn('CB2,Abel,Black,5x7,5,7,,,6,8,0.66,$55.00,,u,');
    expect(item.rect).toEqual({ x: 0, y: 0, w: inches(6), h: inches(8) });
    expect(item.frameWidth).toBe(inches(0.5));
    expect(item.mat).toBeNull();
    expect(item.frameColor).toBe('#1f1f1f');
    expect(item.label).toBe('');
    expect(flags).toEqual([]);
  });

  it('turns the art size to match a landscape frame', () => {
    const { item, flags } = drawn('X,Wide,Black,5x7,5,7,,,8,6,,,,u,');
    expect(item.frameWidth).toBe(inches(0.5));
    expect(flags).toEqual([]);
  });

  it('mats a frame to its mat opening, keeping the moulding from the unmatted art size', () => {
    const { item, flags } = drawn('X,Matted,White,11x14,11,14,8x10,7.5x9.5,12,15,,,,u,');
    expect(item.frameWidth).toBe(inches(0.5));
    expect(openingFor(item.rect, item.frameWidth, item.mat)).toEqual({ w: inches(7.5), h: inches(9.5) });
    expect(flags).toEqual([]);
  });

  it('uses the size in the mat text as the opening, and an assumed moulding when the art size says nothing more', () => {
    const { item, flags } = drawn('CB2,Gallery,Brass,5x7,5,7,White mat (floats 5x7 art),,12,14,1.25,$29.00,,u,');
    expect(item.frameWidth).toBe(inches(1));
    expect(item.mat?.color).toBe('bright-white');
    expect(openingFor(item.rect, item.frameWidth, item.mat)).toEqual({ w: inches(5), h: inches(7) });
    expect(flags).toEqual(['Moulding assumed']);
  });

  it('thins the assumed moulding on a small matted frame so the mat still shows', () => {
    const { item } = drawn('X,Small,Black,4x6,,,,4x6,6,8,,,,u,');
    expect(item.frameWidth).toBe(inches(0.5));
    expect(item.mat).not.toBeNull();
  });

  it('reads an off-white mat', () => {
    expect(drawn('X,Cream,Black,8x10,,,5x7 (off-white mat),,10,12,,,,u,').item.mat?.color).toBe('off-white');
  });

  it('flags a mat whose opening is larger than the frame', () => {
    const { item, flags } = drawn('X,Bad,Black,5x7,,,,8x10,6,8,,,,u,');
    expect(item.mat).toBeNull();
    expect(flags).toContain('Mat does not fit');
  });

  it('flags a mat with no opening size', () => {
    const { item, flags } = drawn('X,Vague,Black,5x7,,,White mat,,9,11,,,,u,');
    expect(item.mat).toBeNull();
    expect(flags).toEqual(['Mat opening unknown', 'Moulding assumed']);
  });

  it('flags art larger than the frame, uneven and wide mouldings, unknown finishes and round sizes', () => {
    expect(drawn('X,A,Black,8x10,8,10,,,7,9,,,,u,').flags).toEqual(['Art larger than frame', 'Moulding assumed']);
    expect(drawn('X,B,Black,5x7,5,7,,,6,10,,,,u,').flags).toEqual(['Uneven moulding']);
    expect(drawn('X,C,Black,5x7,5,7,,,13,15,,,,u,').flags).toEqual(['Wide moulding']);
    expect(drawn('X,D,,5x7,5,7,,,6,8,,,,u,').flags).toEqual(['Unknown finish']);
    expect(drawn('X,E,Black,3 round,,,,,4,4,,,,u,').flags).toEqual(['Moulding assumed', 'Not rectangular']);
  });

  it('does not draw a row without outer dimensions', () => {
    expect(catalogFrameItem(one('X,None,Black,8x10,8,10,,,,,,,,u,'))).toEqual({ ok: false, reason: 'No outer dimensions' });
    expect(catalogFrameItem(one('X,Half,Black,8x10,8,10,,,9,,,,,u,'))).toEqual({ ok: false, reason: 'No outer dimensions' });
  });
});

describe('groupCatalog', () => {
  it('groups by retailer, then by product and finish, in file order', () => {
    const rows = parseFrameCatalog(
      [
        HEADER,
        'CB2,Abel,Black,5x7,5,7,,,6,8,,,,u,',
        'CB2,Abel,Brass,5x7,5,7,,,6,8,,,,u,',
        'IKEA,Ribba,Black,5x7,5,7,,,6,8,,,,u,',
        'CB2,Abel,Black,8x10,8,10,,,9,11,,,,u,',
      ].join('\r\n'),
    );
    const groups = groupCatalog(rows);
    expect(groups.map((g) => [g.retailer, g.count])).toEqual([
      ['CB2', 3],
      ['IKEA', 1],
    ]);
    expect(groups[0]?.products.map((p) => [p.product, p.finish, p.frames.map((f) => f.sizeLabel)])).toEqual([
      ['Abel', 'Black', ['5x7', '8x10']],
      ['Abel', 'Brass', ['5x7']],
    ]);
  });
});

describe('the retailer list', () => {
  const csv = readFileSync(fileURLToPath(new URL('../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
  const rows = parseFrameCatalog(csv);

  it('parses every row', () => {
    expect(rows.length).toBe(684);
    for (const row of rows) {
      expect(row.retailer, `line ${row.line}`).not.toBe('');
      expect(row.product, `line ${row.line}`).not.toBe('');
      expect(row.url, `line ${row.line}`).toMatch(/^https:\/\//);
    }
  });

  it('draws every row with outer dimensions as a frame with a real opening', () => {
    let drawnCount = 0;
    for (const row of rows) {
      const result = catalogFrameItem(row);
      if (!result.ok) {
        expect(result.reason, `line ${row.line}`).not.toBe('');
        continue;
      }
      drawnCount++;
      const { item } = result;
      expect(item.rect.w, `line ${row.line}`).toBeGreaterThan(0);
      expect(item.rect.h, `line ${row.line}`).toBeGreaterThan(0);
      expect(openingFor(item.rect, item.frameWidth, item.mat), `line ${row.line}`).not.toBeNull();
    }
    expect(drawnCount).toBe(646);
  });
});
