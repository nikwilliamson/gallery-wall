import { inches, rect } from '@salon/geometry';
import { SIZE_BAND_LARGE_ABOVE, SIZE_BAND_SMALL_BELOW } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import {
  buildCatalog,
  SIZE_BAND_LARGE_ABOVE as CATALOG_LARGE_ABOVE,
  SIZE_BAND_SMALL_BELOW as CATALOG_SMALL_BELOW,
  sizeKey,
  type CatalogEntry,
} from './catalog';
import { COLOR_FAMILIES } from './colorFamilies';
import { createEmptyDoc, createFrame } from './defaults';
import { buildFillMenu, chooseFillFamily, classBand, FILL_FAMILY_MIN_SIZES, hashString } from './fillMenu';
import type { CatalogFrame, SizeClass } from './frameCatalog';
import { inventoryRows } from './inventory';
import { inventory } from './inventoryData';
import { productFrameItem } from './product';
import { newDocId } from './ids';
import { holdsPiece } from './fillMix';
import type { FrameItem, Sx, WallDoc } from './types';

const catalog = buildCatalog(inventoryRows(inventory));

/** A listed row whose outside is `w` x `h` inches. */
function listed(line: number, product: string, finish: string, w: number, h: number, price: number | null, sizeClass: SizeClass | null = null): CatalogFrame {
  return {
    line,
    retailer: 'Shop',
    product,
    finish,
    sizeLabel: `${w}x${h}`,
    sizeClass,
    art: null,
    matText: '',
    matOpening: null,
    frame: { w, h },
    depth: null,
    price,
    regPrice: null,
    url: `https://example.com/${line}`,
    notes: '',
    colorFamilies: [],
    signature: [],
    worksWith: [],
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
    expect(buildFillMenu(es, 'Black', false)).toEqual([
      { id: '144x176', w: 144, h: 176, offers: 2, priceCents: 4000, turnable: true },
      { id: '192x192', w: 192, h: 192, offers: 1, priceCents: 3000, turnable: false },
      { id: '176x224', w: 176, h: 224, offers: 1, priceCents: null, turnable: true },
    ]);
    expect(buildFillMenu(es, 'Black', true).map((s) => s.id)).toEqual(['144x176', '192x192']);
    // Thin in black and in white is one line: two lines offer 9 x 11.
    expect(buildFillMenu(es, 'mixed', false)[0]).toMatchObject({ id: '144x176', offers: 2, priceCents: 2000 });
    const onlyUnpriced = es.filter((e) => e.priceCents === null);
    expect(buildFillMenu(onlyUnpriced, 'Black', true)).toEqual([]);
  });

  it('counts the lines a match may choose (priced when any is), and prices by an own listing before a cheaper shared one', () => {
    const some = buildCatalog([listed(2, 'A', 'Black', 9, 11, 55), listed(3, 'B', 'Black', 9, 11, null)]).entries;
    expect(buildFillMenu(some, 'Black', false)).toEqual([{ id: '144x176', w: 144, h: 176, offers: 1, priceCents: 5500, turnable: true }]);
    // P lists black first, so its white at $30 is a shared listing; Q lists white at $50 on its own.
    const shared = buildCatalog([listed(2, 'P', 'Black, White', 9, 11, 30), listed(3, 'Q', 'White', 9, 11, 50)]).entries;
    expect(buildFillMenu(shared, 'White', true)).toEqual([{ id: '144x176', w: 144, h: 176, offers: 2, priceCents: 5000, turnable: true }]);
    expect(buildFillMenu(shared.filter((e) => e.row.product === 'P'), 'White', true)[0]?.priceCents).toBe(3000);
  });

  it('agrees with the engine on the size bands', () => {
    expect([SIZE_BAND_SMALL_BELOW, SIZE_BAND_LARGE_ABOVE]).toEqual([CATALOG_SMALL_BELOW, CATALOG_LARGE_ABOVE]);
  });

  it("gives a size the band its products' size class puts it in, the majority of lines winning; none when unclassed or tied", () => {
    // 10 x 12 outside is small by its long side; two lines of three call it medium (md), one small (sm).
    const rows = [listed(2, 'A', 'Black', 10, 12, 40, 'md'), listed(3, 'B', 'Black', 10, 12, 40, 'md'), listed(4, 'C', 'Black', 10, 12, 40, 'sm')];
    expect(buildFillMenu(buildCatalog(rows).entries, 'Black', false)[0]?.band).toBe('medium');
    expect(buildFillMenu(buildCatalog(rows.slice(1)).entries, 'Black', false)[0]).not.toHaveProperty('band');
    expect(buildFillMenu(buildCatalog([listed(2, 'A', 'Black', 10, 12, 40)]).entries, 'Black', false)[0]).not.toHaveProperty('band');
    expect(buildFillMenu(buildCatalog([listed(2, 'A', 'Black', 10, 12, 40, 'xs')]).entries, 'Black', false)[0]?.band).toBe('small');
  });

  it('from the real catalogue: every size once, short side first, counted and priced by the rules, the same whatever the order of the entries', () => {
    for (const family of [...COLOR_FAMILIES, 'mixed'] as const) {
      const pool = family === 'mixed' ? catalog.entries : catalog.entries.filter((e) => e.families.includes(family));
      const menu = buildFillMenu(catalog.entries, family, false);
      expect(menu.map((s) => s.id).sort()).toEqual([...new Set(pool.map((e) => sizeKey(e.item.rect.w, e.item.rect.h)))].sort());
      for (const s of menu) {
        const of = pool.filter((e) => sizeKey(e.item.rect.w, e.item.rect.h) === s.id);
        const priced = of.filter((e) => e.priceCents !== null);
        const own = priced.filter((e) => !e.sharedListing);
        const setters = own.length > 0 ? own : priced;
        const band = classBand(of);
        expect(s).toEqual({
          id: `${s.w}x${s.h}`,
          w: s.w,
          h: s.h,
          offers: new Set((priced.length > 0 ? priced : of).map((e) => e.lineKey)).size,
          priceCents: setters.length > 0 ? Math.min(...setters.map((e) => e.priceCents as number)) : null,
          turnable: s.w !== s.h,
          ...(band === undefined ? {} : { band }),
        });
        expect(s.w).toBeLessThanOrEqual(s.h);
      }
      expect(buildFillMenu([...catalog.entries].reverse(), family, true)).toEqual(buildFillMenu(catalog.entries, family, true));
    }
  });
});

describe('chooseFillFamily', () => {
  const empty = (id: string): WallDoc => docWith(id, []);

  it('finds a wall frame\'s family in the lookup when the filter has left its product out of the entries', () => {
    const walnut = catalog.entries.find((e) => e.families[0] === 'Dark Wood') as CatalogEntry;
    const walnutFrame = productFrameItem(empty('wall-c'), walnut, 'portrait', { x: inches(60), y: inches(40) });
    const doc = docWith('wall-c', [walnutFrame]);
    const filtered = catalog.entries.filter((e) => e.id !== walnut.id);
    expect(chooseFillFamily(doc, filtered, false, catalog)).toBe('Dark Wood');
  });

  it('takes the family most frames on the wall have, among those the entries offer; under a budget, among those with enough priced sizes', () => {
    const walnut = catalog.entries.find((e) => e.families.includes('Dark Wood')) as CatalogEntry;
    const black = (n: number): FrameItem => createFrame(rect(inches(n * 20), inches(40), inches(9), inches(11)), { frameColor: 'black' });
    const doc = docWith('wall-b', [black(0), black(1)]);
    const walnutFrame = productFrameItem(doc, walnut, 'portrait', { x: inches(60), y: inches(40) });
    const withWalnut = docWith('wall-b', [black(0), black(1), walnutFrame]);
    expect(chooseFillFamily(withWalnut, catalog.entries, false)).toBe('Black');
    // Black is not on offer: the walnut frame decides.
    expect(chooseFillFamily(withWalnut, catalog.entries.filter((e) => !e.families.includes('Black')), false)).toBe('Dark Wood');
    // A family only unpriced (Gold, less its priced frames): without a budget it is still the wall's; with one, the seeded pick.
    const unpricedGold = catalog.entries.find((e) => e.families[0] === 'Gold' && e.priceCents === null) as CatalogEntry;
    const unpricedOnly = catalog.entries.filter((e) => !e.families.includes('Gold') || e.priceCents === null);
    const onlyGold = docWith('wall-b', [productFrameItem(doc, unpricedGold, 'portrait', { x: inches(60), y: inches(40) })]);
    expect(chooseFillFamily(onlyGold, unpricedOnly, false)).toBe('Gold');
    expect(chooseFillFamily(onlyGold, unpricedOnly, true)).not.toBe('Gold');
    expect(chooseFillFamily(onlyGold, unpricedOnly, true)).toBe(chooseFillFamily(empty('wall-b'), unpricedOnly, true));
  });

  it('with no finish on the wall, picks by the wall id among families with enough sizes, only neutral staples while one qualifies', () => {
    expect(chooseFillFamily(empty('wall-a'), catalog.entries, false)).toBe(chooseFillFamily(empty('wall-a'), catalog.entries, false));
    const LAST_RESORT: readonly string[] = ['Clear', 'Multicolor', 'Stone', 'Green', 'Red', 'Blue', 'Brown', 'Natural Fiber', 'Gray'];
    // Eligible: enough sizes, and a size each generic piece could take (a mirror is the choosiest).
    const eligibleIn = (budgetSet: boolean) => COLOR_FAMILIES.filter((f) => {
      const menu = buildFillMenu(catalog.entries, f, budgetSet);
      return !LAST_RESORT.includes(f) && menu.length >= FILL_FAMILY_MIN_SIZES && (['canvas', 'mirror', 'object'] as const).every((k) => menu.some((m) => holdsPiece(k, m.w as Sx, m.h as Sx)));
    });
    const eligible = eligibleIn(false);
    expect(chooseFillFamily(empty('wall-a'), catalog.entries, false)).toBe(eligible[hashString('wall-a') % eligible.length]);
    const picks = new Set(Array.from({ length: 200 }, (_, i) => chooseFillFamily(empty(`wall-${i}`), catalog.entries, i % 2 === 0)));
    expect([...picks].some((f) => LAST_RESORT.includes(f))).toBe(false);
    expect(picks).toEqual(new Set([...eligibleIn(false), ...eligibleIn(true)]));
    // Only the last resorts qualify: one of them is picked.
    const leftovers = catalog.entries.filter((e) => e.families.every((f) => LAST_RESORT.includes(f)));
    expect(LAST_RESORT).toContain(chooseFillFamily(empty('wall-a'), leftovers, true));
    // No family offers enough sizes: the one with most.
    const few = buildCatalog([listed(2, 'A', 'White', 9, 11, 20), listed(3, 'B', 'Black', 9, 11, 20), listed(4, 'B', 'Black', 11, 14, 20)]).entries;
    expect(chooseFillFamily(empty('wall-a'), few, false)).toBe('Black');
  });

  it('with no finish on the wall, never picks a family whose menu has no size a mirror (or canvas) could take', () => {
    // Six families with six sizes each; Cream's are all under 14" long, so no mirror or canvas could land.
    const families = ['Black', 'White', 'Gold', 'Silver', 'Natural Wood'] as const;
    const roomy = [[10, 14], [11, 14], [12, 16], [16, 20], [18, 24], [20, 24]] as const;
    const tiny = [[4, 6], [5, 7], [6, 8], [8, 10], [9, 11], [10, 12]] as const;
    let line = 2;
    const rows = [
      ...families.flatMap((finish) => roomy.map(([w, h]) => listed(line++, 'Line', finish, w, h, 20))),
      ...tiny.map(([w, h]) => listed(line++, 'Line', 'Cream', w, h, 20)),
    ];
    const made = buildCatalog(rows).entries;
    expect(buildFillMenu(made, 'Cream', false).length).toBeGreaterThanOrEqual(FILL_FAMILY_MIN_SIZES);
    const picks = new Set(Array.from({ length: 200 }, (_, i) => chooseFillFamily(empty(`wall-${i}`), made, i % 2 === 0)));
    expect(picks.has('Cream')).toBe(false);
    expect(picks.size).toBe(families.length);
    // Only the small family qualifies: today's pick stands rather than none.
    const creamOnly = made.filter((e) => e.families.includes('Cream'));
    expect(chooseFillFamily(empty('wall-a'), creamOnly, false)).toBe('Cream');
  });

  it('hashes with 32-bit FNV-1a', () => {
    expect(hashString('abc')).toBe(0x1a47e90b);
  });
});
