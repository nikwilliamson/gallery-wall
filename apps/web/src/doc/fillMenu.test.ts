import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inches, rect } from '@salon/geometry';
import { SIZE_BAND_LARGE_ABOVE, SIZE_BAND_SMALL_BELOW } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import {
  buildCatalog,
  FINISH_FAMILIES,
  SIZE_BAND_LARGE_ABOVE as CATALOG_LARGE_ABOVE,
  SIZE_BAND_SMALL_BELOW as CATALOG_SMALL_BELOW,
  sizeKey,
  type CatalogEntry,
} from './catalog';
import { createEmptyDoc, createFrame } from './defaults';
import { buildFillMenu, chooseFillFamily, FILL_FAMILY_MIN_SIZES, hashString } from './fillMenu';
import { parseFrameCatalog, type CatalogFrame } from './frameCatalog';
import { productFrameItem } from './product';
import { newDocId } from './ids';
import type { FrameItem, WallDoc } from './types';

const csv = readFileSync(fileURLToPath(new URL('../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
const catalog = buildCatalog(parseFrameCatalog(csv));

/** A listed row whose outside is `w` x `h` inches. */
function listed(line: number, product: string, finish: string, w: number, h: number, price: number | null): CatalogFrame {
  return {
    line,
    retailer: 'Shop',
    product,
    finish,
    sizeLabel: `${w}x${h}`,
    art: null,
    matText: '',
    matOpening: null,
    frame: { w, h },
    depth: null,
    price,
    regPrice: null,
    url: `https://example.com/${line}`,
    notes: '',
  };
}

const es: readonly CatalogEntry[] = buildCatalog([
  listed(2, 'Thin', 'Black', 9, 11, 55),
  listed(3, 'Wide', 'Black', 9, 11, 40),
  listed(4, 'Thin', 'Black', 11, 14, null),
  listed(5, 'Thin', 'White', 9, 11, 20),
  listed(6, 'Square', 'Black', 12, 12, 30),
]).entries;

const docWith = (id: string, frames: readonly FrameItem[]): WallDoc => ({
  ...createEmptyDoc({ id: newDocId(() => id) }),
  items: Object.fromEntries(frames.map((f) => [f.id, f])),
  itemOrder: frames.map((f) => f.id),
});

describe('buildFillMenu', () => {
  it('is one size per outside in the family, at its cheapest price, smallest first; a budget leaves out what has no price', () => {
    expect(buildFillMenu(es, 'black', false)).toEqual([
      { id: '144x176', w: 144, h: 176, offers: 2, priceCents: 4000, turnable: true },
      { id: '192x192', w: 192, h: 192, offers: 1, priceCents: 3000, turnable: false },
      { id: '176x224', w: 176, h: 224, offers: 1, priceCents: null, turnable: true },
    ]);
    expect(buildFillMenu(es, 'black', true).map((s) => s.id)).toEqual(['144x176', '192x192']);
    expect(buildFillMenu(es, 'mixed', false)[0]).toMatchObject({ id: '144x176', offers: 3, priceCents: 2000 });
    const onlyUnpriced = es.filter((e) => e.priceCents === null);
    expect(buildFillMenu(onlyUnpriced, 'black', true)).toEqual([]);
  });

  it('counts as offers only what a match may choose: the priced entries of a size when any is priced', () => {
    const some = buildCatalog([listed(2, 'A', 'Black', 9, 11, 55), listed(3, 'B', 'Black', 9, 11, null)]).entries;
    expect(buildFillMenu(some, 'black', false)).toEqual([{ id: '144x176', w: 144, h: 176, offers: 1, priceCents: 5500, turnable: true }]);
  });

  it('agrees with the engine on the size bands', () => {
    expect([SIZE_BAND_SMALL_BELOW, SIZE_BAND_LARGE_ABOVE]).toEqual([CATALOG_SMALL_BELOW, CATALOG_LARGE_ABOVE]);
  });

  it('from the real catalogue: every size once, short side first, priced as its cheapest priced entry, the same whatever the order of the entries', () => {
    for (const family of [...FINISH_FAMILIES, 'mixed'] as const) {
      const pool = family === 'mixed' ? catalog.entries : catalog.entries.filter((e) => e.family === family);
      const menu = buildFillMenu(catalog.entries, family, false);
      expect(menu.map((s) => s.id).sort()).toEqual([...new Set(pool.map((e) => sizeKey(e.item.rect.w, e.item.rect.h)))].sort());
      for (const s of menu) {
        const of = pool.filter((e) => sizeKey(e.item.rect.w, e.item.rect.h) === s.id);
        const prices = of.flatMap((e) => (e.priceCents === null ? [] : [e.priceCents]));
        expect(s).toEqual({ id: `${s.w}x${s.h}`, w: s.w, h: s.h, offers: prices.length > 0 ? prices.length : of.length, priceCents: prices.length > 0 ? Math.min(...prices) : null, turnable: s.w !== s.h });
        expect(s.w).toBeLessThanOrEqual(s.h);
      }
      expect(buildFillMenu([...catalog.entries].reverse(), family, true)).toEqual(buildFillMenu(catalog.entries, family, true));
    }
  });
});

describe('chooseFillFamily', () => {
  it('takes the family most frames on the wall have, among those the entries offer', () => {
    const walnut = catalog.entries.find((e) => e.family === 'dark-wood') as CatalogEntry;
    const black = (n: number): FrameItem => createFrame(rect(inches(n * 20), inches(40), inches(9), inches(11)), { frameColor: 'black' });
    const doc = docWith('wall-b', [black(0), black(1)]);
    const withWalnut = docWith('wall-b', [black(0), black(1), productFrameItem(doc, walnut, 'portrait', { x: inches(60), y: inches(40) })]);
    expect(chooseFillFamily(withWalnut, catalog.entries, false)).toBe('black');
    // Black is not on offer: the walnut frame decides.
    expect(chooseFillFamily(withWalnut, catalog.entries.filter((e) => e.family !== 'black'), false)).toBe('dark-wood');
    expect(chooseFillFamily(withWalnut, catalog.entries, true)).toBe('mixed');
  });

  it('with no finish on the wall, picks by the wall id among families with enough sizes, the same every time', () => {
    const empty = (id: string): WallDoc => docWith(id, []);
    expect(chooseFillFamily(empty('wall-a'), catalog.entries, false)).toBe(chooseFillFamily(empty('wall-a'), catalog.entries, false));
    const eligible = FINISH_FAMILIES.filter((f) => buildFillMenu(catalog.entries, f, false).length >= FILL_FAMILY_MIN_SIZES);
    expect(chooseFillFamily(empty('wall-a'), catalog.entries, false)).toBe(eligible[hashString('wall-a') % eligible.length]);
    // No family offers enough sizes: the one with most.
    const few = buildCatalog([listed(2, 'A', 'White', 9, 11, 20), listed(3, 'B', 'Black', 9, 11, 20), listed(4, 'B', 'Black', 11, 14, 20)]).entries;
    expect(chooseFillFamily(empty('wall-a'), few, false)).toBe('black');
  });

  it('hashes with 32-bit FNV-1a', () => {
    expect(hashString('abc')).toBe(0x1a47e90b);
  });
});
