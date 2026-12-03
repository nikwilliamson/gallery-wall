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
  countSentence,
  distinctSizes,
  entryPrices,
  finishShown,
  priceRange,
  productPrices,
  type ChipAt,
} from './productPicker';
import { chipGrid, tileHeight, tileOffsets } from './windowRange';

const csv = readFileSync(fileURLToPath(new URL('../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
const catalog = buildCatalog(parseFrameCatalog(csv));

describe('chipLabel', () => {
  it('reads a size the app’s way, short side first, and turns it for landscape', () => {
    expect(chipLabel('8x10', 'portrait')).toBe('8 × 10');
    expect(chipLabel('8x10', 'landscape')).toBe('10 × 8');
    expect(chipLabel('20x16', 'portrait')).toBe('16 × 20');
    expect(chipLabel('7x5', 'landscape')).toBe('7 × 5');
    expect(chipLabel('8¼x11¾', 'portrait')).toBe('8¼ × 11¾');
    expect(chipLabel('19¾x27½', 'landscape')).toBe('27½ × 19¾');
    expect(chipLabel('10.375x12.375', 'portrait')).toBe('10.375 × 12.375');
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

  it('a product on sale shows what it was, to strike through', () => {
    expect(productPrices([entry(5600, 7000)])).toEqual({ now: '$56', was: '$70' });
    expect(productPrices([entry(5600, 7000), entry(9000, null)])).toEqual({ now: '$56–$90', was: '$70–$90' });
    expect(productPrices([entry(4000, null), entry(6300, null)])).toEqual({ now: '$40–$63', was: null });
    expect(productPrices([entry(null, null)])).toEqual({ now: null, was: null });
    expect(entryPrices(entry(5600, 7000))).toEqual({ now: '$56', was: '$70' });
    expect(entryPrices(entry(5600, null))).toEqual({ now: '$56', was: null });
    expect(entryPrices(entry(null, null))).toEqual({ now: null, was: null });
  });
});

describe('finishShown', () => {
  it('shows a list of finishes as its first and how many more', () => {
    expect(finishShown('black, gray, white, natural, dark-walnut')).toEqual({ shown: 'black +4', full: 'black, gray, white, natural, dark-walnut' });
    expect(finishShown('Black/Brass')).toEqual({ shown: 'Black/Brass', full: 'Black/Brass' });
    expect(finishShown(' dark gray-brown ')).toEqual({ shown: 'dark gray-brown', full: 'dark gray-brown' });
    expect(finishShown('')).toEqual({ shown: '', full: '' });
  });
});

describe('filters and the count', () => {
  it('counts each ticked value, and a price limit once', () => {
    expect(activeFilterCount(EMPTY_FILTER)).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTER, families: ['black', 'white'], minPriceCents: 1, maxPriceCents: 2, text: 'abel' })).toBe(3);
    expect(clearedFilters({ ...EMPTY_FILTER, families: ['black'], text: 'abel' })).toEqual({ ...EMPTY_FILTER, text: 'abel' });
  });

  it('says what is shown as the start of a sentence', () => {
    expect(countSentence(EMPTY_FILTER, 235)).toEqual({ lead: '235 products', search: null });
    expect(countSentence(EMPTY_FILTER, 1)).toEqual({ lead: '1 product', search: null });
    expect(countSentence({ ...EMPTY_FILTER, families: ['black'] }, 60)).toEqual({ lead: '60 products in black', search: null });
    expect(countSentence({ ...EMPTY_FILTER, families: ['black', 'dark-wood'] }, 80).lead).toBe('80 products in black or dark wood');
    expect(countSentence({ ...EMPTY_FILTER, families: ['black', 'white', 'other'] }, 80).lead).toBe('80 products with 3 filters');
    expect(countSentence({ ...EMPTY_FILTER, families: ['black'], onSale: true }, 12).lead).toBe('12 products with 2 filters');
    expect(countSentence({ ...EMPTY_FILTER, shape: 'square' }, 12).lead).toBe('12 products with 1 filter');
    expect(countSentence({ ...EMPTY_FILTER, text: ' gallery frames walnut ' }, 7)).toEqual({ lead: '7 products', search: 'gallery frames walnut' });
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
