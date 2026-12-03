import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCatalog, EMPTY_FILTER, type CatalogEntry } from './catalog';
import { parseFrameCatalog } from './frameCatalog';
import {
  activeFilterCount,
  chipLabel,
  chipMove,
  clearedFilters,
  countLine,
  distinctSizes,
  effectiveFilter,
  entryPrices,
  defaultFinish,
  finishLabel,
  finishName,
  searchNamesFinish,
  inchText,
  outsideText,
  priceLimitsCross,
  priceRange,
  productPrices,
  type ChipAt,
} from './productPicker';
import { chipGrid, tileHeight, tileOffsets } from './windowRange';

const csv = readFileSync(fileURLToPath(new URL('../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
const catalog = buildCatalog(parseFrameCatalog(csv));

describe('inchText', () => {
  it('writes whole inches with a fraction glyph, an odd sixteenth small, anything else as a decimal', () => {
    expect(inchText(8)).toBe('8');
    expect(inchText(8.25)).toBe('8¼');
    expect(inchText(17.375)).toBe('17⅜');
    expect(inchText(0.75)).toBe('¾');
    expect(inchText(9 + 3 / 16)).toBe('9³⁄₁₆');
    expect(inchText(9 + 15 / 16)).toBe('9¹⁵⁄₁₆');
    expect(inchText(16.4)).toBe('16.4');
    expect(inchText(19.49)).toBe('19.49');
  });

  it('writes an outside size in the same style, the unit once at the end', () => {
    expect(outsideText(276, 340)).toBe('Outside 17¼ × 21¼ in');
    expect(outsideText(144, 176)).toBe('Outside 9 × 11 in');
  });
});

describe('chipLabel', () => {
  it('reads a size the app’s way, short side first, and turns it for landscape', () => {
    expect(chipLabel('8x10', 'portrait')).toBe('8 × 10');
    expect(chipLabel('8x10', 'landscape')).toBe('10 × 8');
    expect(chipLabel('20x16', 'portrait')).toBe('16 × 20');
    expect(chipLabel('7x5', 'landscape')).toBe('7 × 5');
    expect(chipLabel('8¼x11¾', 'portrait')).toBe('8¼ × 11¾');
    expect(chipLabel('19¾x27½', 'landscape')).toBe('27½ × 19¾');
    expect(chipLabel('10.375x12.375', 'portrait')).toBe('10⅜ × 12⅜');
    expect(chipLabel('16.4x20.4', 'portrait')).toBe('16.4 × 20.4');
    expect(chipLabel('12x12', 'landscape')).toBe('12 × 12');
  });

  it('leaves a label that is not two sizes as written', () => {
    expect(chipLabel('3 round', 'landscape')).toBe('3 round');
  });
});

describe('distinctSizes', () => {
  it('makes one chip of a frame listed both ways up, and keeps different frames apart', () => {
    const turned = catalog.products.find((p) => p.entries.some((e) => e.row.sizeLabel === '16x20') && p.entries.some((e) => e.row.sizeLabel === '20x16'));
    if (turned === undefined) throw new Error('no product listed both ways up');
    const chips = distinctSizes(turned.entries);
    expect(chips.length).toBeLessThan(turned.entries.length);
    const both = chips.find((c) => c.entries.some((e) => e.row.sizeLabel === '20x16'));
    expect(both?.entries.map((e) => e.row.sizeLabel).sort()).toEqual(['16x20', '20x16']);
    expect(chips.reduce((n, c) => n + c.entries.length, 0)).toBe(turned.entries.length);
  });

  it('keeps every size of a product listed one way up', () => {
    for (const p of catalog.products) {
      const labels = new Set(p.entries.map((e) => chipLabel(e.row.sizeLabel, 'portrait')));
      if (labels.size === p.entries.length) expect(distinctSizes(p.entries).length).toBe(p.entries.length);
    }
  });
});

describe('prices', () => {
  const entry = (priceCents: number | null, regPriceCents: number | null): CatalogEntry => ({ priceCents, regPriceCents }) as CatalogEntry;

  it('a range has an en dash', () => {
    expect(priceRange(4000, 6300)).toBe('$40–$63');
    expect(priceRange(4000, 4000)).toBe('$40');
    expect(priceRange(null, null)).toBeNull();
  });

  it('a product at one price on sale shows what it was, to strike through', () => {
    expect(productPrices([entry(3999, 4999)])).toEqual({ now: '$39.99', was: '$49.99', sale: false });
    expect(productPrices([entry(3999, 4999), entry(3999, 4999)])).toEqual({ now: '$39.99', was: '$49.99', sale: false });
    expect(productPrices([entry(4000, null), entry(6300, null)])).toEqual({ now: '$40–$63', was: null, sale: false });
    expect(productPrices([entry(null, null)])).toEqual({ now: null, was: null, sale: false });
  });

  it('a range on sale shows the regular range only when both its ends differ, else a Sale tag', () => {
    expect(productPrices([entry(6800, 8500), entry(10000, 12500)])).toEqual({ now: '$68–$100', was: '$85–$125', sale: false });
    // The smallest size is not on sale: $4.99 at both ends' start would read as two ranges that overlap.
    expect(productPrices([entry(499, null), entry(3999, 4999)])).toEqual({ now: '$4.99–$39.99', was: null, sale: true });
    expect(productPrices([entry(5600, 7000), entry(9000, null)])).toEqual({ now: '$56–$90', was: null, sale: true });
    expect(entryPrices(entry(5600, 7000))).toEqual({ now: '$56', was: '$70' });
    expect(entryPrices(entry(5600, null))).toEqual({ now: '$56', was: null });
    expect(entryPrices(entry(null, null))).toEqual({ now: null, was: null });
  });
});

describe('finishes', () => {
  it('names a finish as it is read', () => {
    expect(finishName('dark-walnut')).toBe('dark walnut');
    expect(finishName(' Black/Brass ')).toBe('Black/Brass');
    expect(finishName('')).toBe('');
    expect(finishLabel('dark-walnut')).toBe('Dark walnut');
    expect(finishLabel('black')).toBe('Black');
    expect(finishLabel('Black/Brass')).toBe('Black/Brass');
    expect(finishLabel('')).toBe('');
  });

  it('a search names a finish by the start of one of its words, a single letter only as a whole word', () => {
    expect(searchNamesFinish('dark-walnut', 'walnut')).toBe(true);
    expect(searchNamesFinish('dark-walnut', 'wood gallery wal')).toBe(true);
    expect(searchNamesFinish('Polished Brass', 'brass frames')).toBe(true);
    expect(searchNamesFinish('black', 'a')).toBe(false);
    expect(searchNamesFinish('natural', 'a')).toBe(false);
    expect(searchNamesFinish('dark-walnut', 'alnut')).toBe(false);
    expect(searchNamesFinish('black', '')).toBe(false);
  });

  const wood = [
    { finish: 'natural', family: 'natural-wood' as const },
    { finish: 'black', family: 'black' as const },
    { finish: 'gray', family: 'other' as const },
    { finish: 'white', family: 'white' as const },
    { finish: 'dark-walnut', family: 'dark-wood' as const },
  ];
  const none = { search: '', families: [], wallFamilies: new Set<never>() };

  it('a tile first shows the finish the search names, else a ticked family, else one on the wall, else the first', () => {
    expect(defaultFinish(wood, none)).toBe(0);
    expect(defaultFinish(wood, { ...none, search: 'walnut' })).toBe(4);
    expect(defaultFinish(wood, { ...none, families: ['white'] })).toBe(3);
    expect(defaultFinish(wood, { ...none, wallFamilies: new Set(['black' as const]) })).toBe(1);
    // In that order: the search before a ticked family before the wall.
    expect(defaultFinish(wood, { search: 'gray', families: ['white'], wallFamilies: new Set(['black' as const]) })).toBe(2);
    expect(defaultFinish(wood, { search: '', families: ['white'], wallFamilies: new Set(['black' as const]) })).toBe(3);
  });

  it('the shopper\'s own choice wins, while that finish is offered', () => {
    expect(defaultFinish(wood, { search: 'walnut', families: ['white'], wallFamilies: new Set(['black' as const]), chosen: 'gray' })).toBe(2);
    expect(defaultFinish(wood, { ...none, chosen: 'Dark Walnut' })).toBe(4);
    expect(defaultFinish(wood.slice(0, 2), { ...none, search: 'black', chosen: 'gray' })).toBe(1);
  });
});

describe('filters and the count', () => {
  it('counts each ticked value, and a price limit once', () => {
    expect(activeFilterCount(EMPTY_FILTER)).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTER, families: ['black', 'white'], minPriceCents: 1, maxPriceCents: 2, text: 'abel' })).toBe(3);
  });

  it('a $0 minimum is no limit, and a minimum above the maximum applies neither', () => {
    expect(activeFilterCount({ ...EMPTY_FILTER, minPriceCents: 0 })).toBe(0);
    expect(effectiveFilter({ ...EMPTY_FILTER, minPriceCents: 0, maxPriceCents: 5000 })).toEqual({ ...EMPTY_FILTER, maxPriceCents: 5000 });
    const crossed = { ...EMPTY_FILTER, families: ['black' as const], minPriceCents: 9000, maxPriceCents: 2000 };
    expect(priceLimitsCross(crossed)).toBe(true);
    expect(effectiveFilter(crossed)).toEqual({ ...EMPTY_FILTER, families: ['black'] });
    expect(activeFilterCount(crossed)).toBe(1);
    expect(priceLimitsCross({ ...EMPTY_FILTER, minPriceCents: 2000, maxPriceCents: 2000 })).toBe(false);
    expect(effectiveFilter(EMPTY_FILTER)).toBe(EMPTY_FILTER);
    expect(clearedFilters({ ...EMPTY_FILTER, families: ['black'], text: 'abel' })).toEqual({ ...EMPTY_FILTER, text: 'abel' });
  });

  it('counts what is shown, and the filters it is under, without the search', () => {
    expect(countLine(EMPTY_FILTER, 235)).toBe('235 products');
    expect(countLine(EMPTY_FILTER, 1)).toBe('1 product');
    expect(countLine({ ...EMPTY_FILTER, families: ['black'], sizeBands: ['large'], text: 'walnut' }, 16)).toBe('16 products, 2 filters');
    expect(countLine({ ...EMPTY_FILTER, shape: 'square' }, 12)).toBe('12 products, 1 filter');
    expect(countLine({ ...EMPTY_FILTER, text: 'zzzz' }, 0)).toBe('No products match');
  });
});

describe('chipMove', () => {
  // Three tiles: 5 chips in 3 columns (2 rows), 1 chip, 4 chips with the third spanning two columns.
  const tiles = [chipGrid([1, 1, 1, 1, 1], 3), chipGrid([1], 3), chipGrid([1, 1, 2, 1], 3)];
  const offsets = tileOffsets(tiles.map((t) => tileHeight(2, t.rows)));
  const move = (at: ChipAt, key: Parameters<typeof chipMove>[3], page = 100): ChipAt => chipMove(tiles, offsets, at, key, page);

  it('Left and Right walk a tile’s chips and stop at its ends', () => {
    expect(move({ tile: 0, chip: 0 }, 'ArrowRight')).toEqual({ tile: 0, chip: 1 });
    expect(move({ tile: 0, chip: 2 }, 'ArrowRight')).toEqual({ tile: 0, chip: 3 });
    expect(move({ tile: 0, chip: 4 }, 'ArrowRight')).toEqual({ tile: 0, chip: 4 });
    expect(move({ tile: 0, chip: 0 }, 'ArrowLeft')).toEqual({ tile: 0, chip: 0 });
    expect(move({ tile: 1, chip: 0 }, 'ArrowLeft')).toEqual({ tile: 1, chip: 0 });
  });

  it('Up and Down go to the nearest chip in the next row, across tiles', () => {
    expect(move({ tile: 0, chip: 1 }, 'ArrowDown')).toEqual({ tile: 0, chip: 4 });
    expect(move({ tile: 0, chip: 2 }, 'ArrowDown')).toEqual({ tile: 0, chip: 4 });
    expect(move({ tile: 0, chip: 4 }, 'ArrowDown')).toEqual({ tile: 1, chip: 0 });
    expect(move({ tile: 1, chip: 0 }, 'ArrowDown')).toEqual({ tile: 2, chip: 0 });
    // From the second column: the wide chip (columns 0-1) is nearer than the one in column 2.
    expect(move({ tile: 2, chip: 1 }, 'ArrowDown')).toEqual({ tile: 2, chip: 2 });
    expect(move({ tile: 2, chip: 3 }, 'ArrowDown')).toEqual({ tile: 2, chip: 3 });
    expect(move({ tile: 2, chip: 2 }, 'ArrowUp')).toEqual({ tile: 2, chip: 0 });
    expect(move({ tile: 2, chip: 0 }, 'ArrowUp')).toEqual({ tile: 1, chip: 0 });
    expect(move({ tile: 1, chip: 0 }, 'ArrowUp')).toEqual({ tile: 0, chip: 3 });
    expect(move({ tile: 0, chip: 0 }, 'ArrowUp')).toEqual({ tile: 0, chip: 0 });
  });

  it('Home and End go to the first and last chip of the list', () => {
    expect(move({ tile: 1, chip: 0 }, 'Home')).toEqual({ tile: 0, chip: 0 });
    expect(move({ tile: 0, chip: 3 }, 'End')).toEqual({ tile: 2, chip: 3 });
  });

  it('a row of finish swatches over the chips is the tile\'s first row: Left and Right walk on into the chips, Down and Up go by where things are', () => {
    // Tile 0: three swatches (24px apart from 12px), then chips of 3 columns 76px wide: middles at 38, 118, 198.
    const swatches = [0, 1, 2].map((i) => ({ row: 0, col: i, span: 1, x: 12 + i * 28 }));
    const chipCells = chipGrid([1, 1, 1, 1], 3).cells.map((c) => ({ ...c, row: c.row + 1, x: 38 + c.col * 80 }));
    const next = chipGrid([1, 1], 3);
    const withSwatches = [{ cells: [...swatches, ...chipCells], rows: 3 }, { cells: next.cells.map((c) => ({ ...c, x: 38 + c.col * 80 })), rows: next.rows }];
    const offs = tileOffsets([tileHeight(2, 2, 1), tileHeight(2, 1)]);
    const go = (at: ChipAt, key: Parameters<typeof chipMove>[3]): ChipAt => chipMove(withSwatches, offs, at, key, 100);
    expect(go({ tile: 0, chip: 0 }, 'ArrowRight')).toEqual({ tile: 0, chip: 1 });
    expect(go({ tile: 0, chip: 2 }, 'ArrowRight')).toEqual({ tile: 0, chip: 3 });
    // Down from the third swatch (middle 68px): the chip whose middle is nearest, the first (38px).
    expect(go({ tile: 0, chip: 2 }, 'ArrowDown')).toEqual({ tile: 0, chip: 3 });
    // Up from the second chip (118px): the swatch nearest, the third (68px).
    expect(go({ tile: 0, chip: 4 }, 'ArrowUp')).toEqual({ tile: 0, chip: 2 });
    expect(go({ tile: 0, chip: 0 }, 'ArrowUp')).toEqual({ tile: 0, chip: 0 });
    // Up from the next tile's first row lands on the last chip row of this one.
    expect(go({ tile: 1, chip: 0 }, 'ArrowUp')).toEqual({ tile: 0, chip: 6 });
    expect(go({ tile: 0, chip: 6 }, 'ArrowDown')).toEqual({ tile: 1, chip: 0 });
  });

  it('Page Up and Page Down go a screenful, at least a tile, and stop at the ends', () => {
    // Tile heights: 19 + 32 + 56 = 107, then 79, then 107.
    expect(offsets).toEqual([0, 107, 186, 293]);
    expect(move({ tile: 0, chip: 1 }, 'PageDown', 50)).toEqual({ tile: 1, chip: 0 });
    expect(move({ tile: 0, chip: 1 }, 'PageDown', 200)).toEqual({ tile: 2, chip: 1 });
    expect(move({ tile: 2, chip: 3 }, 'PageDown', 200)).toEqual({ tile: 2, chip: 3 });
    expect(move({ tile: 2, chip: 1 }, 'PageUp', 50)).toEqual({ tile: 1, chip: 0 });
    expect(move({ tile: 2, chip: 1 }, 'PageUp', 500)).toEqual({ tile: 0, chip: 1 });
    expect(move({ tile: 0, chip: 1 }, 'PageUp', 500)).toEqual({ tile: 0, chip: 1 });
  });
});
