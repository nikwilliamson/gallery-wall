import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  applyFilter,
  buildCatalog,
  catalogId,
  describeFilter,
  EMPTY_FILTER,
  entriesOfSize,
  filteredProducts,
  finishFamily,
  finishKey,
  FINISH_FAMILIES,
  FINISH_FAMILY_NAMES,
  formatPrice,
  loadCatalog,
  loadOnce,
  rowFamily,
  sizeBand,
  sizeKey,
  sortProducts,
  splitFinishes,
  toCents,
  type CatalogProduct,
} from './catalog';
import { parseFrameCatalog } from './frameCatalog';

const csv = readFileSync(fileURLToPath(new URL('../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
const rows = parseFrameCatalog(csv);
const catalog = buildCatalog(rows);

describe('the catalogue', () => {
  it('gives every drawable row an entry with a unique id', () => {
    expect(catalog.entries.length).toBe(820);
    expect(catalog.undrawn.length).toBe(38);
    expect(catalog.byId.size).toBe(820);
    expect(catalog.products.length).toBe(209);
  });

  it('the id survives re-ordering the file', () => {
    expect(buildCatalog([...rows].reverse()).entries.map((e) => e.id).sort()).toEqual(catalog.entries.map((e) => e.id).sort());
  });

  it('catalogId normalises case and spaces', () => {
    expect(catalogId({ retailer: ' CB2', product: 'Abel  Black Picture Frame', finish: 'Black', sizeLabel: '5x7' })).toBe(
      'cb2|abel black picture frame|black|5x7',
    );
  });

  it('refuses two rows with one id', () => {
    const row = rows[0];
    if (row === undefined) throw new Error('no rows');
    expect(() => buildCatalog([row, row])).toThrow(/^Duplicate catalogue id: .+ \(lines 2 and 2\)$/);
    expect(() => buildCatalog([row, { ...row, line: 99 }])).toThrow(`(lines ${row.line} and 99)`);
  });

  it("today's file: 231 outer sizes either way up, 718 priced, 257 on sale", () => {
    expect(new Set(catalog.entries.map((e) => sizeKey(e.item.rect.w, e.item.rect.h))).size).toBe(231);
    expect(catalog.entries.filter((e) => e.priceCents !== null).length).toBe(718);
    expect(applyFilter(catalog, { ...EMPTY_FILTER, onSale: true }).length).toBe(257);
  });

  it('keeps entries in file order and each finish of a product smallest first', () => {
    const lines = catalog.entries.map((e) => e.row.line);
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
    for (const product of catalog.products)
      for (const finish of product.finishes) {
        const areas = finish.entries.map((e) => e.item.rect.w * e.item.rect.h);
        expect(areas).toEqual([...areas].sort((a, b) => a - b));
      }
    expect(catalog.retailers[0]).toBe('CB2');
  });

  it('reads art sizes short side first, de-duplicated', () => {
    const abel = catalog.byId.get('cb2|abel black picture frame|black|8x10');
    expect(abel?.artSizes).toContain('8x10');
    for (const e of catalog.entries) expect(new Set(e.artSizes).size).toBe(e.artSizes.length);
    expect(catalog.artSizes).toContain('8x10');
  });

  it('finds the entries of one outer size', () => {
    const first = catalog.entries[0];
    if (first === undefined) throw new Error('no entries');
    const key = sizeKey(first.item.rect.w, first.item.rect.h);
    const found = entriesOfSize(catalog.entries, key);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((e) => sizeKey(e.item.rect.w, e.item.rect.h) === key)).toBe(true);
  });
});

describe('finish families', () => {
  it('sorts finishes into families', () => {
    expect(
      [
        'Black',
        'black stained',
        'Graphite',
        'White Marble',
        'Golden Calacatta Marble',
        'Light Walnut',
        'Dark Walnut',
        'walnut effect',
        'Light Ash',
        'Antique Bronze',
        'Warm Silver',
        'dark gray-blue',
        'gray',
        'Multicolored',
        '',
        'brass, black, silver',
        'Ivory/Antique Brass',
        'oak effect/dark-brown',
      ].map(finishFamily),
    ).toEqual([
      'black',
      'black',
      'black',
      'other',
      'other',
      'natural-wood',
      'dark-wood',
      'dark-wood',
      'natural-wood',
      'brass-gold',
      'silver-chrome',
      'colour',
      'other',
      'colour',
      'other',
      'brass-gold',
      'white',
      'natural-wood',
    ]);
  });

  it('reads a blank finish from the product name, and never overrides a finish that is there', () => {
    expect(rowFamily({ finish: '', product: 'Antique Brass Rope Gallery Frame' })).toBe('brass-gold');
    expect(rowFamily({ finish: '', product: 'Walnut Carved Wood Frames' })).toBe('dark-wood');
    expect(rowFamily({ finish: '', product: 'Plain Gallery Frame' })).toBe('other');
    expect(rowFamily({ finish: 'Black', product: 'Antique Brass Rope Gallery Frame' })).toBe('black');
    expect(rowFamily({ finish: 'Acrylic', product: 'Walnut Carved Wood Frames' })).toBe('other');
    expect(finishFamily('')).toBe('other');
  });

  it('keeps a blank finish blank on the entry while giving it the name’s family', () => {
    // Today's file gives every row a finish, so two rows of our own stand in for the blank ones.
    expect(catalog.entries.filter((e) => e.row.finish === '')).toHaveLength(0);
    const blank = buildCatalog(
      parseFrameCatalog(
        [
          'Retailer,Product,Finish,Size (in),Art W (no mat),Art H (no mat),Art size with included mat(s),Mat opening,Frame W,Frame H,Frame D,Price,Reg. price,URL,Notes',
          'X,Antique Brass Rope Gallery Frame,,5x7,5,7,,,6,8,,,,u,',
          'X,Plain Gallery Frame,,5x7,5,7,,,6,8,,,,u,',
        ].join('\r\n'),
      ),
    ).entries;
    expect(blank.map((e) => [e.row.finish, e.family])).toEqual([
      ['', 'brass-gold'],
      ['', 'other'],
    ]);
  });

  it('names every family', () => {
    expect(FINISH_FAMILIES.map((f) => FINISH_FAMILY_NAMES[f])).toEqual([
      'Black',
      'White',
      'Natural wood',
      'Dark wood',
      'Brass and gold',
      'Silver and chrome',
      'Colour',
      'Other',
    ]);
  });

  it("spreads today's file over the families", () => {
    const counts: Record<string, number> = {};
    for (const e of catalog.entries) counts[e.family] = (counts[e.family] ?? 0) + 1;
    expect(counts).toEqual({ black: 202, white: 96, 'natural-wood': 106, 'dark-wood': 99, 'brass-gold': 170, 'silver-chrome': 69, colour: 29, other: 49 });
  });
});

describe('a row listing several finishes', () => {
  it('splits a list on commas, and keeps a two-tone finish or one with its mat whole', () => {
    expect(splitFinishes('natural, black, gray, white, dark-walnut')).toEqual(['natural', 'black', 'gray', 'white', 'dark-walnut']);
    expect(splitFinishes('Silver, Antique Bronze, Brass')).toEqual(['Silver', 'Antique Bronze', 'Brass']);
    for (const whole of ['Black/Brass', 'Black & Gold', 'Ivory/Antique Brass', 'oak effect/dark-brown', 'Antique Gold/Mat', 'White/Mat', 'Black', '']) {
      expect(splitFinishes(whole)).toEqual([whole]);
    }
    expect(finishKey('antique-bronze')).toBe(finishKey(' Antique  Bronze'));
  });

  it('is an entry for each finish: its own colour, family, id and finish (items/frameInventory.csv:323)', () => {
    const row = catalog.entries.filter((e) => e.row.line === 323);
    expect(row.map((e) => e.row.finish)).toEqual(['white', 'natural', 'gray', 'dark walnut', 'black']);
    expect(row.map((e) => e.family)).toEqual(['white', 'natural-wood', 'other', 'dark-wood', 'black']);
    expect(new Set(row.map((e) => e.item.frameColor)).size).toBe(5);
    expect(row.map((e) => e.id)).toEqual([
      'pottery barn|wood gallery frames|white|9x11',
      'pottery barn|wood gallery frames|natural|9x11',
      'pottery barn|wood gallery frames|gray|9x11',
      'pottery barn|wood gallery frames|dark walnut|9x11',
      'pottery barn|wood gallery frames|black|9x11',
    ]);
    // Ids stay unique over the whole file.
    expect(new Set(catalog.entries.map((e) => e.id)).size).toBe(catalog.entries.length);
  });

  it('marks an entry whose price and link come from a row listing another finish first (items/frameInventory.csv:323, 360-361)', () => {
    const wood = catalog.entries.filter((e) => e.row.line === 323);
    expect(wood.map((e) => [e.row.finish, e.sharedListing])).toEqual([
      ['white', false],
      ['natural', true],
      ['gray', true],
      ['dark walnut', true],
      ['black', true],
    ]);
    const hagen = catalog.entries.filter((e) => e.row.product === 'Hagen Picture Frames' && e.row.sizeLabel === '5x5');
    expect(hagen.map((e) => [e.row.finish, e.sharedListing])).toEqual([
      ['brass', false],
      ['silver', true],
      ['antique bronze', true],
    ]);
    expect(catalog.entries.filter((e) => e.row.line === 361).map((e) => [e.row.finish, e.sharedListing])).toEqual([
      ['silver', false],
      ['brass', true],
      ['antique bronze', true],
    ]);
    expect(catalog.entries.filter((e) => e.sharedListing)).toHaveLength(174);
  });

  it('a finish a row of its own lists first keeps that row: its price and link, not another row\'s', () => {
    // Today's file has no finish that one row lists after another and a row of the same size lists first, so two rows of our own do.
    const own = buildCatalog(
      parseFrameCatalog(
        [
          'Retailer,Product,Finish,Size (in),Art W (no mat),Art H (no mat),Art size with included mat(s),Mat opening,Frame W,Frame H,Frame D,Price,Reg. price,URL,Notes',
          'X,Hagen Picture Frames,"brass, antique-bronze, Silver",5x5,5,5,,,5.25,5.25,,$31.50,,https://x/brass,',
          'X,Hagen Picture Frames,Silver,5x5,5,5,,,5.25,5.25,,$39.50,,https://x/silver,',
        ].join('\r\n'),
      ),
    );
    expect(own.entries.map((e) => [e.row.finish, e.row.line, e.priceCents, e.row.url, e.sharedListing])).toEqual([
      ['brass', 2, 3150, 'https://x/brass', false],
      ['antique-bronze', 2, 3150, 'https://x/brass', true],
      ['Silver', 3, 3950, 'https://x/silver', false],
    ]);
  });
});

describe('products', () => {
  const named = (product: string): CatalogProduct[] => catalog.products.filter((p) => p.product === product);

  it('gathers a name\'s finishes at one retailer into one product, rows of their own included', () => {
    const metal = named('West Elm Metal Gallery Frames');
    expect(metal.map((p) => p.finishes.map((f) => f.finish))).toEqual([['Black', 'Polished Brass']]);
    const wood = named('Wood Gallery Frames');
    expect(wood).toHaveLength(1);
    expect(wood[0]?.finishes.map((f) => [f.finish, f.family])).toEqual([
      ['white', 'white'],
      ['gray', 'other'],
      ['natural', 'natural-wood'],
      ['black', 'black'],
      ['dark walnut', 'dark-wood'],
    ]);
    expect(named('Hagen Picture Frames')[0]?.finishes.map((f) => f.finish)).toEqual(['brass', 'silver', 'antique bronze']);
    expect(catalog.products.filter((p) => p.finishes.length > 1)).toHaveLength(47);
    expect(Math.max(...catalog.products.map((p) => p.finishes.length))).toBe(10);
  });

  it('keeps a name apart when its finishes share no size: two products, not one', () => {
    const rounded = named('Rounded Corner Wood Wall Hanging Frame - Hearth & Hand™ with Magnolia');
    expect(rounded.map((p) => p.finishes.map((f) => f.finish))).toEqual([['Brown'], ['Multicolored']]);
    expect(rounded.map((p) => p.key)).toEqual([
      'Target\u0000Rounded Corner Wood Wall Hanging Frame - Hearth & Hand™ with Magnolia',
      'Target\u0000Rounded Corner Wood Wall Hanging Frame - Hearth & Hand™ with Magnolia\u0000#2',
    ]);
    expect(new Set(catalog.products.map((p) => p.key)).size).toBe(catalog.products.length);
  });

  it('a finish filter keeps the finishes it ticks; a search picks the product and keeps its finishes', () => {
    const black = filteredProducts(catalog, { ...EMPTY_FILTER, families: ['black'] }).find((p) => p.product === 'Wood Gallery Frames');
    expect(black?.finishes.map((f) => f.finish)).toEqual(['black']);
    const walnut = filteredProducts(catalog, { ...EMPTY_FILTER, text: 'walnut' }).find((p) => p.product === 'Wood Gallery Frames');
    expect(walnut?.finishes).toHaveLength(5);
    const both = filteredProducts(catalog, { ...EMPTY_FILTER, text: 'walnut', families: ['black'] }).find((p) => p.product === 'Wood Gallery Frames');
    expect(both).toBeUndefined();
  });
});

describe('sizes and prices', () => {
  it('bands by outer long side', () => {
    expect([sizeBand(sx(100), sx(223)), sizeBand(sx(100), sx(224)), sizeBand(sx(100), sx(384)), sizeBand(sx(10), sx(385))]).toEqual(['small', 'medium', 'medium', 'large']);
  });

  it('keys the short side first', () => {
    expect([sizeKey(sx(144), sx(176)), sizeKey(sx(176), sx(144))]).toEqual(['144x176', '144x176']);
  });

  it('formats prices', () => {
    expect([formatPrice(8000), formatPrice(6350), formatPrice(123400)]).toEqual(['$80', '$63.50', '$1,234']);
    expect([toCents(63.5), toCents(null), toCents(19.99)]).toEqual([6350, null, 1999]);
  });
});

describe('the filter', () => {
  it('reads 8 x 10 as 8x10 and needs every word', () => {
    expect(applyFilter(catalog, { ...EMPTY_FILTER, text: 'abel 8 x 10' }).map((e) => e.id)).toContain('cb2|abel black picture frame|black|8x10');
    expect(applyFilter(catalog, { ...EMPTY_FILTER, text: 'abel zebra' })).toEqual([]);
  });

  it('leaves unpriced rows out when a price bound is set', () => {
    expect(applyFilter(catalog, { ...EMPTY_FILTER, minPriceCents: 0 }).every((e) => e.priceCents !== null)).toBe(true);
    expect(applyFilter(catalog, { ...EMPTY_FILTER, maxPriceCents: 1_000_000 }).every((e) => e.priceCents !== null)).toBe(true);
  });

  it('matches by family, band, shape, retailer and art size', () => {
    const black = applyFilter(catalog, { ...EMPTY_FILTER, families: ['black'] });
    expect(black.length).toBeGreaterThan(0);
    expect(black.every((e) => e.family === 'black')).toBe(true);
    const squares = applyFilter(catalog, { ...EMPTY_FILTER, shape: 'square' });
    expect(squares.every((e) => e.item.rect.w === e.item.rect.h)).toBe(true);
    const rects = applyFilter(catalog, { ...EMPTY_FILTER, shape: 'rectangular' });
    expect(rects.length + squares.length).toBe(catalog.entries.length);
    // The size filter goes by the list's own class, and combines with the others as they do with each other.
    const large = applyFilter(catalog, { ...EMPTY_FILTER, sizeClasses: ['lg'] });
    expect(large.length).toBeGreaterThan(0);
    expect(large.length).toBeLessThan(catalog.entries.length);
    expect(large.every((e) => e.sizeClass === 'lg')).toBe(true);
    const smallBlack = applyFilter(catalog, { ...EMPTY_FILTER, families: ['black'], sizeClasses: ['xs', 'sm'] });
    expect(smallBlack).toEqual(black.filter((e) => e.sizeClass === 'xs' || e.sizeClass === 'sm'));
    expect(applyFilter(catalog, { ...EMPTY_FILTER, retailers: ['CB2'] }).every((e) => e.row.retailer === 'CB2')).toBe(true);
    const eight = applyFilter(catalog, { ...EMPTY_FILTER, artSize: '8x10' });
    expect(eight.length).toBeGreaterThan(0);
    expect(eight.every((e) => e.artSizes.includes('8x10'))).toBe(true);
  });

  it('groups matching entries into products and drops empty ones', () => {
    const filter = { ...EMPTY_FILTER, families: ['black' as const], sizeClasses: ['sm' as const] };
    const products = filteredProducts(catalog, filter);
    const total = products.reduce((n, p) => n + p.entries.length, 0);
    expect(total).toBe(applyFilter(catalog, filter).length);
    expect(products.every((p) => p.entries.length > 0)).toBe(true);
    expect(filteredProducts(catalog, { ...EMPTY_FILTER, text: 'zebra' })).toEqual([]);
  });

  it('recomputes a product’s price range over its matching entries', () => {
    const product = catalog.products.find((p) => new Set(p.entries.map((e) => e.priceCents)).size > 2);
    if (product === undefined) throw new Error('no product with several prices');
    const prices = product.entries.map((e) => e.priceCents).filter((c): c is number => c !== null);
    const top = Math.max(...prices);
    const bottom = Math.min(...prices);
    expect(product.minPriceCents).toBe(bottom);
    expect(product.maxPriceCents).toBe(top);
    const narrowed = filteredProducts(catalog, { ...EMPTY_FILTER, retailers: [product.retailer], text: product.product, minPriceCents: bottom + 1 }).find(
      (p) => p.key === product.key,
    );
    expect(narrowed).toBeDefined();
    const kept = narrowed?.entries.map((e) => e.priceCents) ?? [];
    expect(kept.every((c) => c !== null && c > bottom)).toBe(true);
    expect(narrowed?.minPriceCents).toBe(Math.min(...(kept as number[])));
    expect(narrowed?.maxPriceCents).toBe(top);
    expect(narrowed?.minPriceCents).toBeGreaterThan(bottom);
  });

  it('describes the filter as the setup step shows it', () => {
    expect(describeFilter({ ...EMPTY_FILTER, retailers: ['West Elm', 'CB2'], families: ['black'], maxPriceCents: 8000 }, 41)).toBe(
      'West Elm and CB2, black, under $80: 41 products',
    );
    expect(describeFilter(EMPTY_FILTER, 1)).toBe('All frames: 1 product');
    expect(
      describeFilter(
        { ...EMPTY_FILTER, retailers: ['A', 'B', 'C'], artSize: '8x10', minPriceCents: 2000, maxPriceCents: 8000, onSale: true, shape: 'square', text: ' oak ' },
        3,
      ),
    ).toBe('A, B and C, for 8 × 10 art, $20 to $80, on sale, square, matching "oak": 3 products');
    expect(describeFilter({ ...EMPTY_FILTER, minPriceCents: 2000, families: ['natural-wood'], sizeClasses: ['xs', 'md'] }, 2)).toBe(
      'natural wood, extra small and medium, over $20: 2 products',
    );
  });
});

describe('sorting products', () => {
  const product = (key: string, family: CatalogProduct['family'], minPriceCents: number | null, more: CatalogProduct['family'][] = []): CatalogProduct => ({
    key,
    retailer: 'R',
    product: key,
    finishes: [family, ...more].map((f, i) => ({ key: i === 0 ? key : `${key}-${f}`, finish: f, family: f, entries: [], minPriceCents, maxPriceCents: minPriceCents })),
    finish: 'f',
    family,
    entries: [],
    minPriceCents,
    maxPriceCents: minPriceCents,
  });

  it('sorts on-the-wall product, then family on the wall, then price, unpriced last', () => {
    const p1onWall = product('P1', 'white', 9000);
    const p2familyOnWall = product('P2', 'black', 9500);
    const p3cheap = product('P3', 'brass-gold', 1000);
    const p4unpriced = product('P4', 'brass-gold', null);
    const onWall = { productKeys: new Set(['P1']), families: new Set(['black' as const]) };
    expect(sortProducts([p4unpriced, p3cheap, p2familyOnWall, p1onWall], onWall).map((p) => p.key)).toEqual(['P1', 'P2', 'P3', 'P4']);
  });

  it('ranks a product by its best finish', () => {
    const cheap = product('Cheap', 'white', 1000);
    const blackToo = product('BlackToo', 'brass-gold', 9000, ['black']);
    const onWall = { productKeys: new Set<string>(), families: new Set(['black' as const]) };
    expect(sortProducts([cheap, blackToo], onWall).map((p) => p.key)).toEqual(['BlackToo', 'Cheap']);
  });
});

describe('sorting ties', () => {
  const item = (retailer: string, name: string, finish: string, minPriceCents: number | null): CatalogProduct => ({
    key: `${retailer}|${name}|${finish}`,
    retailer,
    product: name,
    finishes: [{ key: `${retailer}|${name}|${finish}`, finish, family: 'black', entries: [], minPriceCents, maxPriceCents: minPriceCents }],
    finish,
    family: 'black',
    entries: [],
    minPriceCents,
    maxPriceCents: minPriceCents,
  });
  const none = { productKeys: new Set<string>(), families: new Set<never>() };

  it('breaks a price tie by retailer, then product, then finish', () => {
    const list = [item('West Elm', 'A', 'x', 5000), item('CB2', 'B', 'x', 5000), item('CB2', 'A', 'y', 5000), item('CB2', 'A', 'x', 5000)];
    expect(sortProducts(list, none).map((p) => p.key)).toEqual(['CB2|A|x', 'CB2|A|y', 'CB2|B|x', 'West Elm|A|x']);
  });

  it('puts unpriced products last, ordered by name among themselves', () => {
    const list = [item('Z', 'A', 'x', null), item('A', 'A', 'x', null), item('M', 'A', 'x', 9900), item('B', 'A', 'x', null)];
    expect(sortProducts(list, none).map((p) => p.retailer)).toEqual(['M', 'A', 'B', 'Z']);
  });
});

describe('loading', () => {
  it('loads once', async () => {
    const a = await loadCatalog();
    expect(await loadCatalog()).toBe(a);
    expect(a.entries.length).toBe(820);
  });

  it('shares one attempt and tries again after a failure', async () => {
    let calls = 0;
    const load = loadOnce(async () => {
      calls++;
      if (calls === 1) throw new Error('chunk failed');
      return calls;
    });
    const first = load();
    expect(load()).toBe(first);
    await expect(first).rejects.toThrow('chunk failed');
    expect(await load()).toBe(2);
    expect(await load()).toBe(2);
    expect(calls).toBe(2);
  });
});
