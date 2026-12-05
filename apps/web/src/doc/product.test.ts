import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { buildCatalog, entriesOfSize, sizeKey, type CatalogEntry } from './catalog';
import { rowsFromLines } from './catalogTesting';
import { createEmptyDoc, createFrame } from './defaults';
import { newItemId } from './ids';
import { inventoryRows } from './inventory';
import { inventory } from './inventoryData';
import { colourOfFamily, detachesProduct, frameFamily, productFrameItem, productKeyOf, productLink, productRefOf, sharedListingNote, soldSizeLine, soldSizeOption, swapOptions, swapRows, wallFinishes } from './product';
import { swapLabel } from './productEdit';
import { parseDoc } from './schema';
import type { FrameItem, Pt, WallDoc } from './types';

const catalog = buildCatalog(inventoryRows(inventory));
const entry = (id: string): CatalogEntry => {
  const found = catalog.byId.get(id);
  if (found === undefined) throw new Error(`no catalogue entry ${id}`);
  return found;
};

const abel8x10 = entry('cb2|abel black picture frame|black|8x10');
const doc = createEmptyDoc();
const at = (x: number, y: number): Pt => ({ x: sx(x), y: sx(y) });

describe('productRefOf', () => {
  it('keeps the tidied id and the retailer, product, finish, size, price and link as listed', () => {
    expect(productRefOf(abel8x10)).toEqual({
      id: 'cb2|abel black picture frame|black|8x10',
      retailer: 'CB2',
      product: 'Abel Black Picture Frame',
      finish: 'Black',
      sizeLabel: '8x10',
      priceCents: 6300,
      url: 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702',
    });
  });

  it('marks a shared listing, and only then; the note says which finish to choose on the retailer\'s page', () => {
    expect('sharedListing' in productRefOf(abel8x10)).toBe(false);
    expect(sharedListingNote(productRefOf(abel8x10))).toBeNull();
    const walnut = entry('pottery barn|wood gallery frames|dark walnut|9x11');
    const ref = productRefOf(walnut);
    expect(ref.sharedListing).toBe(true);
    expect(sharedListingNote(ref)).toBe("Listed with other finishes. Choose Dark Walnut on the retailer's page; the price may differ.");
    expect(productFrameItem(doc, walnut, 'portrait', at(0, 0)).productRef?.sharedListing).toBe(true);
    expect(productRefOf(entry('pottery barn|wood gallery frames|white|9x11')).sharedListing).toBeUndefined();
  });

  it('holds only what a saved wall may: every entry in the catalogue gives a reference the schema accepts', () => {
    const frames = catalog.entries.map((e, i) => createFrame(rect(0, 0, inches(10), inches(12)), { id: newItemId(() => `f${i}`), label: `F${i}`, productRef: productRefOf(e) }));
    // A wall holds at most 500 pieces, so the frames go on in lots.
    for (let from = 0; from < frames.length; from += 300) {
      const lot = frames.slice(from, from + 300);
      const wall: WallDoc = { ...createEmptyDoc(), items: Object.fromEntries(lot.map((f) => [f.id, f])), itemOrder: lot.map((f) => f.id) };
      const result = parseDoc(JSON.parse(JSON.stringify(wall)));
      expect(result.ok ? [] : result.errors.slice(0, 5)).toEqual([]);
    }
  });

  it('productLink is the listed https link, and nothing for any other', () => {
    expect(productLink({ ...productRefOf(abel8x10), url: 'http://www.cb2.com/x' })).toBeNull();
    expect(productLink({ ...productRefOf(abel8x10), url: 'javascript:alert(1)' })).toBeNull();
    expect(productLink({ ...productRefOf(abel8x10), url: '' })).toBeNull();
  });

  it('productKeyOf builds the key the catalogue groups a product by, and productLink is the link', () => {
    for (const e of catalog.entries) expect(productKeyOf(productRefOf(e))).toBe(e.productKey);
    expect(productLink(productRefOf(abel8x10))).toBe(abel8x10.row.url);
  });
});

describe('productFrameItem', () => {
  const landscape = productFrameItem(doc, abel8x10, 'landscape', at(32, 48));

  it('is the listed frame turned to the orientation asked, at the corner, labelled, with its product', () => {
    expect([landscape.rect.w, landscape.rect.h]).toEqual([176, 144]);
    expect([landscape.rect.x, landscape.rect.y]).toEqual([32, 48]);
    expect(landscape.label).toBe('Frame 1');
    expect(landscape.sizePreset).toBeNull();
    expect(landscape.productRef?.id).toBe(abel8x10.id);
    expect(landscape.frameColor).toBe(abel8x10.item.frameColor);
    expect(landscape.frameWidth).toBe(abel8x10.item.frameWidth);
    expect(landscape.rotation).toBe(0);
    expect(landscape.id).not.toBe(abel8x10.item.id);
  });

  it('as listed is the catalogue drawing; turned, the opening it shows turns with it', () => {
    const portrait = productFrameItem(doc, abel8x10, 'portrait', at(0, 0));
    expect([portrait.rect.w, portrait.rect.h]).toEqual([144, 176]);
    expect(portrait.mat).toEqual(abel8x10.item.mat);
    // Whatever shows through the listed frame shows through the turned one, a quarter turn about.
    const was = abel8x10.item;
    const wasOpening = frameOpeningOf(was);
    const turnedOpening = frameOpeningOf(landscape);
    expect(turnedOpening).toEqual(wasOpening === null ? null : { w: wasOpening.h, h: wasOpening.w });
    if (was.mat !== null) expect(landscape.mat?.color).toBe(was.mat.color);
  });

  it('a matted frame turns its mat with it: the same opening, a quarter turn about, to within an odd sixteenth', () => {
    const matted = catalog.entries.filter((e) => e.item.mat !== null && e.item.rect.w !== e.item.rect.h);
    expect(matted.length).toBeGreaterThan(20);
    for (const e of matted) {
      const way = e.item.rect.w > e.item.rect.h ? 'portrait' : 'landscape';
      const turned = productFrameItem(doc, e, way, at(0, 0));
      const before = frameOpeningOf(e.item);
      const after = frameOpeningOf(turned);
      expect(turned.mat?.color).toBe(e.item.mat?.color);
      expect(Math.abs((after?.w ?? 0) - (before?.h ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs((after?.h ?? 0) - (before?.w ?? 0))).toBeLessThanOrEqual(1);
    }
  });

  it('a square stays as listed whichever way it is asked for', () => {
    const square = catalog.entries.find((e) => e.item.rect.w === e.item.rect.h);
    if (square === undefined) throw new Error('no square frame in the catalogue');
    for (const way of ['portrait', 'landscape'] as const) {
      const item = productFrameItem(doc, square, way, at(0, 0));
      expect([item.rect.w, item.rect.h]).toEqual([square.item.rect.w, square.item.rect.h]);
      expect(item.mat).toEqual(square.item.mat);
    }
  });

  it('takes the next free label and a fresh id each time', () => {
    const withOne: WallDoc = { ...doc, items: { [landscape.id]: landscape }, itemOrder: [landscape.id] };
    const second = productFrameItem(withOne, abel8x10, 'portrait', at(0, 0));
    expect(second.label).toBe('Frame 2');
    expect(second.id).not.toBe(landscape.id);
  });
});

function frameOpeningOf(item: FrameItem): { w: number; h: number } | null {
  const w = item.rect.w - 2 * item.frameWidth - (item.mat === null ? 0 : 2 * item.mat.side);
  const h = item.rect.h - 2 * item.frameWidth - (item.mat === null ? 0 : item.mat.top + item.mat.bottom);
  return w > 0 && h > 0 ? { w, h } : null;
}

describe('detachesProduct', () => {
  const f = productFrameItem(doc, abel8x10, 'landscape', at(32, 48));

  it('a move is not a change of size, nor is swapping width and height', () => {
    expect(detachesProduct(f, { rect: { ...f.rect, x: sx(0) } })).toBe(false);
    expect(detachesProduct(f, { rect: { ...f.rect, w: f.rect.h, h: f.rect.w } })).toBe(false);
    expect(detachesProduct(f, {})).toBe(false);
  });

  it('a different size, moulding, colour or mat is', () => {
    expect(detachesProduct(f, { rect: { ...f.rect, w: sx(160) } })).toBe(true);
    expect(detachesProduct(f, { frameWidth: sx(f.frameWidth + 8) })).toBe(true);
    expect(detachesProduct(f, { frameColor: 'white' })).toBe(true);
    expect(detachesProduct(f, { mat: null })).toBe(f.mat !== null);
  });

  it('the same value again is not a change, and a mat is compared by what is in it', () => {
    expect(detachesProduct(f, { frameWidth: f.frameWidth })).toBe(false);
    expect(detachesProduct(f, { frameColor: f.frameColor })).toBe(false);
    if (f.mat !== null) {
      expect(detachesProduct(f, { mat: { ...f.mat } })).toBe(false);
      expect(detachesProduct(f, { mat: { ...f.mat, color: f.mat.color === 'black' ? 'white' : 'black' } })).toBe(true);
      expect(detachesProduct(f, { mat: { ...f.mat, top: sx(f.mat.top + 8) } })).toBe(true);
    }
  });
});

describe('detachesProduct, colours as drawn', () => {
  const f = productFrameItem(doc, abel8x10, 'portrait', at(0, 0));

  it('the palette id of the colour a frame already has is no change; any other colour is', () => {
    expect(f.frameColor).toBe('#1f1f1f');
    expect(detachesProduct(f, { frameColor: 'black' })).toBe(false);
    expect(detachesProduct(f, { frameColor: '#1F1F1F' })).toBe(false);
    expect(detachesProduct(f, { frameColor: '#202020' })).toBe(true);
    expect(detachesProduct(f, { frameColor: 'white' })).toBe(true);
  });

  it('the same goes for the colour of the mat', () => {
    const withMat: FrameItem = { ...f, mat: { color: 'bright-white', top: sx(32), side: sx(32), bottom: sx(32) } };
    expect(detachesProduct(withMat, { mat: { ...withMat.mat!, color: '#ffffff' } })).toBe(false);
    expect(detachesProduct(withMat, { mat: { ...withMat.mat!, color: 'off-white' } })).toBe(true);
    expect(detachesProduct(withMat, { mat: { ...withMat.mat!, color: '#ffffff', top: sx(48) } })).toBe(true);
  });
});

describe('frameFamily, without a product', () => {
  it('a frame that was a product and has been detached still reads as the palette colour its hex is', () => {
    const detached: FrameItem = { ...productFrameItem(doc, abel8x10, 'portrait', at(0, 0)) };
    delete detached.productRef;
    expect(detached.frameColor).toBe('#1f1f1f');
    expect(frameFamily(detached, catalog)).toBe('Black');
    const walnut = createFrame(rect(0, 0, inches(8), inches(10)), { id: newItemId(() => 'w'), frameColor: '#5c3d2a' });
    expect(frameFamily(walnut, catalog)).toBe('Dark Wood');
    const wall: WallDoc = { ...doc, items: { [detached.id]: detached }, itemOrder: [detached.id] };
    expect([...wallFinishes(wall, catalog).families]).toEqual(['Black']);
    expect(wallFinishes(wall, catalog).productKeys.size).toBe(0);
  });
});

describe('frameFamily', () => {
  const generic = (frameColor: string): FrameItem => createFrame(rect(0, 0, inches(8), inches(10)), { frameColor });

  it('a product no longer in the catalogue is guessed from the finish it kept', () => {
    const gone = productFrameItem(doc, abel8x10, 'portrait', at(0, 0));
    const ref = { ...productRefOf(abel8x10), id: 'gone|old frame|matte black|8x10', product: 'Old Frame', finish: 'Matte Black' };
    expect(frameFamily({ ...gone, productRef: ref }, catalog)).toBe('Black');
    expect(frameFamily({ ...gone, productRef: ref }, null)).toBe('Black');
  });

  it("a product frame is its catalogue entry's first family, the tag winning over any guess from its words", () => {
    expect(frameFamily(productFrameItem(doc, abel8x10, 'portrait', at(0, 0)), catalog)).toBe('Black');
    for (const e of catalog.entries) expect(frameFamily(productFrameItem(doc, e, 'portrait', at(0, 0)), catalog)).toBe(e.families[0]);
    // The floral frames are tagged Multicolor first, whatever their finish says.
    const floral = entry('pottery barn|printed floral enamel frames|blue striped|4x6');
    expect(frameFamily(productFrameItem(doc, floral, 'portrait', at(0, 0)), catalog)).toBe('Multicolor');
    expect(frameFamily(productFrameItem(doc, floral, 'portrait', at(0, 0)), null)).toBe('Blue');
  });

  it('a product with no finish listed, and gone from the catalogue, reads its name', () => {
    const blank = buildCatalog(rowsFromLines('X,Antique Brass Rope Gallery Frame,,5x7,5,7,,,6,8,,,,u,')).entries;
    const brass = blank.find((e) => e.row.product.startsWith('Antique Brass'));
    if (brass === undefined) throw new Error('no blank-finish row');
    expect(brass.families).toEqual(['Gold']);
    expect(frameFamily(productFrameItem(doc, brass, 'portrait', at(0, 0)), catalog)).toBe('Gold');
  });

  it('a generic frame is the family of its palette colour; a custom colour has none', () => {
    expect(frameFamily(generic('black'), catalog)).toBe('Black');
    expect(frameFamily(generic('white'), catalog)).toBe('White');
    expect(frameFamily(generic('natural-oak'), catalog)).toBe('Light Wood');
    expect(frameFamily(generic('walnut'), catalog)).toBe('Dark Wood');
    expect(frameFamily(generic('gold'), catalog)).toBe('Gold');
    expect(frameFamily(generic('silver'), catalog)).toBe('Silver');
    expect(frameFamily(generic('#123456'), catalog)).toBeNull();
  });
});

describe('colourOfFamily', () => {
  it('gives each family the nearest palette colour, and none where the palette has nothing close', () => {
    expect(colourOfFamily('Medium Wood')).toBe('natural-oak');
    expect(colourOfFamily('Bronze')).toBe('gold');
    expect(['Black', 'White', 'Cream', 'Light Wood', 'Dark Wood', 'Gold', 'Silver'].map((f) => colourOfFamily(f as never))).toEqual([
      'black',
      'white',
      'white',
      'natural-oak',
      'walnut',
      'gold',
      'silver',
    ]);
    expect(colourOfFamily('Red')).toBeNull();
    expect(colourOfFamily('Multicolor')).toBeNull();
    expect(colourOfFamily(undefined)).toBeNull();
  });
});

describe('wallFinishes', () => {
  it('lists the products and the families on the wall, over every frame', () => {
    const a = productFrameItem(doc, abel8x10, 'portrait', at(0, 0));
    const walnut = createFrame(rect(0, 0, inches(8), inches(10)), { id: newItemId(() => 'w'), frameColor: 'walnut' });
    const custom = createFrame(rect(0, 0, inches(8), inches(10)), { id: newItemId(() => 'c'), frameColor: '#123456' });
    const wall: WallDoc = { ...doc, items: { [a.id]: a, [walnut.id]: walnut, [custom.id]: custom }, itemOrder: [a.id, walnut.id, custom.id] };
    const { productKeys, families } = wallFinishes(wall, catalog);
    expect([...productKeys]).toEqual([abel8x10.productKey]);
    expect([...families].sort()).toEqual(['Black', 'Dark Wood']);
    expect(wallFinishes(doc, catalog)).toEqual({ productKeys: new Set(), families: new Set() });
  });
});

describe('swapOptions', () => {
  const sizeOf = (e: CatalogEntry): CatalogEntry[] => entriesOfSize(catalog.entries, sizeKey(e.item.rect.w, e.item.rect.h));
  const optionsFor = (e: CatalogEntry): CatalogEntry[] => swapOptions(sizeOf(e), productRefOf(e));

  it('lists every entry of the size once, the current one among them', () => {
    const options = optionsFor(abel8x10);
    expect(options).toHaveLength(sizeOf(abel8x10).length);
    expect(new Set(options.map((e) => e.id)).size).toBe(options.length);
    expect(options.map((e) => e.id)).toContain(abel8x10.id);
  });

  it("puts the same product's other finishes first, then its colour family, then the cheapest, unpriced last, then by id", () => {
    const options = optionsFor(abel8x10);
    // The Abel Black has one finish: itself leads, then another black frame (the Abel Brass is another product, in another family).
    expect(options.slice(0, 2).map((e) => e.id)).toEqual([abel8x10.id, 'ikea|knoppäng frame|black|8x10']);
    const rest = options.filter((e) => e.lineKey !== abel8x10.lineKey);
    const rank = (e: CatalogEntry): number => (e.families.includes('Black') ? 0 : 1);
    for (let i = 1; i < rest.length; i++) {
      const [a, b] = [rest[i - 1] as CatalogEntry, rest[i] as CatalogEntry];
      expect(rank(a)).toBeLessThanOrEqual(rank(b));
      if (rank(a) === rank(b)) {
        if (a.priceCents === null) expect(b.priceCents).toBeNull();
        else if (b.priceCents !== null) expect(a.priceCents).toBeLessThanOrEqual(b.priceCents);
      }
    }
  });

  it("a finish of a product with several leads with that product's other finishes, whatever their price", () => {
    const wood = entry('pottery barn|wood gallery frames|natural|9x11');
    const options = optionsFor(wood);
    expect(options.slice(0, 5).map((e) => e.row.finish)).toEqual(['White', 'Natural', 'Gray', 'Dark Walnut', 'Black']);
    expect(options.slice(0, 5).every((e) => e.lineKey === wood.lineKey)).toBe(true);
  });

  it('works from the saved reference alone: a product no longer listed has no current entry, and its family comes from its saved finish', () => {
    const gone = { ...productRefOf(abel8x10), id: 'gone|gone|gone|8x10', retailer: 'Gone', product: 'Gone' };
    const options = swapOptions(sizeOf(abel8x10), gone);
    expect(options.map((e) => e.id)).not.toContain(gone.id);
    expect(options).toHaveLength(sizeOf(abel8x10).length);
    // Black like the saved finish says: black frames come before the others.
    expect(options[0]?.families).toContain('Black');
  });
});

describe('how a product frame says its size', () => {
  const wood = entry('pottery barn|wood gallery frames|natural|6x8');
  it('Holds a picture when the label is the art it takes, Sold as when it is the frame\'s own outside or cannot be told', () => {
    // CB2 sells the Abel by the art: an 8 × 10 picture in a 9 × 11 frame.
    expect(soldSizeLine(productRefOf(abel8x10), abel8x10, 'portrait')).toBe('Holds an 8 × 10 picture');
    expect(soldSizeLine(productRefOf(abel8x10), abel8x10, 'landscape')).toBe('Holds a 10 × 8 picture');
    // Pottery Barn's 6x8 is the frame's own outside.
    expect(soldSizeLine(productRefOf(wood), wood, 'portrait')).toBe('Sold as 6 × 8');
    // With no entry (a product no longer listed) nothing says it is an art size.
    expect(soldSizeLine(productRefOf(abel8x10), undefined, 'portrait')).toBe('Sold as 8 × 10');
    expect(soldSizeLine({ ...productRefOf(abel8x10), sizeLabel: '3 round' }, abel8x10, 'portrait')).toBe('Sold as 3 round');
    const five = catalog.entries.find((e) => e.row.sizeLabel === '5x7' && e.artSizes.includes('5x7') && e.item.rect.w !== 80);
    if (five !== undefined) expect(soldSizeLine(productRefOf(five), five, 'portrait')).toBe('Holds a 5 × 7 picture');
  });

  it('the Standard size menu says the size as sold', () => {
    expect(soldSizeOption(productRefOf(abel8x10), 'portrait')).toBe('8 × 10, as sold');
    expect(soldSizeOption(productRefOf(abel8x10), 'landscape')).toBe('10 × 8, as sold');
  });

  it('every size label in the catalogue reads one way or the other', () => {
    for (const e of catalog.entries) expect(soldSizeLine(productRefOf(e), e, 'portrait')).toMatch(/^(Holds an? [^ ]+ × [^ ]+ picture|Sold as .+)$/);
  });
});

describe('swapLabel', () => {
  it('names the finish when the product is the same name', () => {
    const from = productRefOf(entry('pottery barn|wood gallery frames|white|9x11'));
    const to = productRefOf(entry('pottery barn|wood gallery frames|dark walnut|9x11'));
    expect(swapLabel('Frame 1', from, to)).toBe('Swap Frame 1 for Wood Gallery Frames, Dark Walnut');
    expect(swapLabel('Frame 1', productRefOf(abel8x10), to)).toBe('Swap Frame 1 for Wood Gallery Frames');
    expect(swapLabel('Frame 1', undefined, to)).toBe('Swap Frame 1 for Wood Gallery Frames');
  });
});

describe('swapRows', () => {
  const sizeOf = (e: CatalogEntry): CatalogEntry[] => entriesOfSize(catalog.entries, sizeKey(e.item.rect.w, e.item.rect.h));
  const keyOfEntry = new Map(catalog.products.flatMap((p) => p.entries.map((e) => [e.id, p.key] as const)));
  const rowsFor = (e: CatalogEntry) => swapRows(sizeOf(e), productRefOf(e), (x) => keyOfEntry.get(x.id) ?? x.lineKey);

  it('one row per product, each entry once, the same product first with its finishes in the list\'s order', () => {
    const wood = entry('pottery barn|wood gallery frames|dark walnut|9x11');
    const rows = rowsFor(wood);
    expect(rows.flatMap((r) => r.entries)).toHaveLength(sizeOf(wood).length);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(rows[0]?.entries.map((e) => e.row.finish)).toEqual(['White', 'Natural', 'Gray', 'Dark Walnut', 'Black']);
    expect(rows.length).toBeLessThan(sizeOf(wood).length);
  });

  it('a product with one finish at the size is a row of one, leading when it is the frame\'s own', () => {
    const rows = rowsFor(abel8x10);
    expect(rows[0]?.entries.map((e) => e.id)).toEqual([abel8x10.id]);
  });
});
