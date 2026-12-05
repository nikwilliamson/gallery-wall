import { sx } from '@salon/geometry';
import type { FillAddition } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { buildCatalog, sizeKey, type CatalogEntry } from './catalog';
import { COLOR_FAMILIES } from './colorFamilies';
import { buildFillMenu, isPhotoEntry } from './fillMenu';
import { distinctLines, matchFill, matchProducts, type FrameMatch, type ProductMatch } from './fillMatch';
import type { CatalogFrame } from './frameCatalog';
import { inventoryRows } from './inventory';
import { inventory } from './inventoryData';
import type { Look } from '../../../../items/types';

const catalog = buildCatalog(inventoryRows(inventory));

/** A listed row whose outside is `w` x `h` inches. */
function listed(line: number, product: string, finish: string, w: number, h: number, price: number | null): CatalogFrame {
  return { line, retailer: 'Shop', product, finish, sizeLabel: `${w}x${h}`, sizeClass: null, art: null, matText: '', matOpening: null, frame: { w, h }, depth: null, price, regPrice: null, url: `https://example.com/${line}`, notes: '', colorFamilies: [], signature: [], worksWith: [] };
}

const added = (id: string, w: number, h: number): FillAddition => ({ id, sizeId: `${Math.min(w, h)}x${Math.max(w, h)}`, w: sx(w), h: sx(h), x: sx(0), y: sx(0), spaceId: 'wall' });

const lines = buildCatalog([
  listed(2, 'L1', 'Black', 9, 11, 50),
  listed(3, 'L1', 'Black', 11, 14, 60),
  listed(4, 'L2', 'Black', 9, 11, 30),
]);
const es = lines.entries;
const pick = (product: string, w: number): CatalogEntry => es.find((e) => e.row.product === product && e.row.frame?.w === w) as CatalogEntry;
const [l1A, l1B, l2A] = [pick('L1', 9), pick('L1', 11), pick('L2', 9)];
const addA = added('add-wall-0', 144, 176);
const addB = added('add-wall-1', 224, 176);
const addOdd = added('add-wall-2', 100, 100);

describe('matchProducts', () => {
  it('prefers the line offering most of the sizes; under a budget starts cheapest and upgrades while the total allows', () => {
    expect(matchProducts([addA, addB], es, 'Black', 0, null)).toEqual([{ additionId: addA.id, entry: l1A }, { additionId: addB.id, entry: l1B }]);
    expect(matchProducts([addA, addB], es, 'Black', 0, 9000)).toEqual([{ additionId: addA.id, entry: l2A }, { additionId: addB.id, entry: l1B }]);
    expect(matchProducts([addA, addB], es, 'Black', 0, 11000)).toEqual([{ additionId: addA.id, entry: l1A }, { additionId: addB.id, entry: l1B }]);
  });

  it('under a budget the preferred line cannot meet, starts from one line for the sizes it offers rather than the cheapest of each', () => {
    // L1 offers all three at $100; L2 offers A and B at $40; L3 and L4 offer A and B alone at $30.
    const four = buildCatalog([
      listed(2, 'L1', 'Black', 9, 11, 100),
      listed(3, 'L1', 'Black', 11, 14, 100),
      listed(4, 'L1', 'Black', 12, 16, 100),
      listed(5, 'L2', 'Black', 9, 11, 40),
      listed(6, 'L2', 'Black', 11, 14, 40),
      listed(7, 'L3', 'Black', 9, 11, 30),
      listed(8, 'L4', 'Black', 11, 14, 30),
    ]).entries;
    const addC = added('add-wall-3', 192, 256);
    const got = matchProducts([addA, addB, addC], four, 'Black', 0, 20000) as ProductMatch[];
    expect(got.map((m) => m.entry.row.product)).toEqual(['L2', 'L2', 'L1']);
    expect(distinctLines(got)).toBe(2);
  });

  it('says what the cheapest matches cost when even they are over the budget', () => {
    expect(matchProducts([addA, addB], es, 'Black', 0, 8999)).toEqual({ overBudget: 9000 });
  });

  it('never invents a product: a size no entry of the family offers, or offers only unpriced under a budget, is missing', () => {
    expect(matchProducts([addA, addOdd], es, 'Black', 0, null)).toEqual({ missing: addOdd.id });
    expect(matchProducts([addA], es, 'White', 0, null)).toEqual({ missing: addA.id });
    const unpriced = buildCatalog([listed(2, 'U', 'Black', 9, 11, null)]).entries;
    expect(matchProducts([addA], unpriced, 'Black', 0, null)).toEqual([{ additionId: addA.id, entry: unpriced[0] }]);
    expect(matchProducts([addA], unpriced, 'Black', 0, 5000)).toEqual({ missing: addA.id });
  });

  it('prefers an entry with its own listing to a shared one at the same price, whatever the seed, and keeps the mark on the one it takes', () => {
    // P lists black first, so its white is a shared listing; Q lists white on its own.
    const shared = buildCatalog([listed(2, 'P', 'Black, White', 9, 11, 40), listed(3, 'Q', 'White', 9, 11, 40)]).entries;
    const own = shared.find((e) => e.row.product === 'Q') as CatalogEntry;
    for (let seed = 0; seed < 8; seed++) {
      for (const budget of [null, 4000]) {
        const got = matchProducts([addA], shared, 'White', seed, budget) as ProductMatch[];
        expect(got[0]?.entry).toBe(own);
      }
    }
    // An own listing at $50 beats a shared one at $30 for the cheapest pick too: the $30 is another finish's price.
    const dearer = buildCatalog([listed(2, 'P', 'Black, White', 9, 11, 30), listed(3, 'Q', 'White', 9, 11, 50)]).entries;
    expect((matchProducts([addA], dearer, 'White', 0, 5000) as ProductMatch[])[0]?.entry.row.product).toBe('Q');
    const onlyShared = shared.filter((e) => e.row.product === 'P' && e.families.includes('White'));
    expect((matchProducts([addA], onlyShared, 'White', 0, null) as ProductMatch[])[0]?.entry.sharedListing).toBe(true);
  });

  it('from the real catalogue: every match has exactly the addition\'s outer size, either way up, in the family, and the same seed gives the same matches', () => {
    for (const family of [...COLOR_FAMILIES, 'mixed'] as const) {
      const menu = buildFillMenu(catalog.entries, family, true);
      const additions = menu.map((s, k) => (k % 2 === 1 && s.turnable ? added(`add-wall-${k}`, s.h, s.w) : added(`add-wall-${k}`, s.w, s.h)));
      const cheapest = menu.reduce((sum, s) => sum + (s.priceCents ?? 0), 0);
      for (const cap of [null, cheapest, cheapest + 5000]) {
        const matches = matchProducts(additions, catalog.entries, family, 7, cap);
        if (!Array.isArray(matches)) throw new Error(`no match: ${JSON.stringify(matches)}`);
        expect(matches.map((m) => m.additionId)).toEqual(additions.map((a) => a.id));
        matches.forEach((m, k) => {
          const a = additions[k] as FillAddition;
          expect(sizeKey(m.entry.item.rect.w, m.entry.item.rect.h)).toBe(sizeKey(a.w, a.h));
          expect(m.entry.priceCents).not.toBeNull();
          if (family !== 'mixed') expect(m.entry.families).toContain(family);
        });
        if (cap !== null) expect(matches.reduce((sum, m) => sum + (m.entry.priceCents ?? 0), 0)).toBeLessThanOrEqual(cap);
        expect(matchProducts(additions, [...catalog.entries].reverse(), family, 7, cap)).toEqual(matches);
      }
    }
  });

  it('from the real catalogue: twelve black frames in four sizes come from few product lines', () => {
    // The four black sizes the most lines offer.
    const four = [...buildFillMenu(catalog.entries, 'Black', false)].sort((a, b) => b.offers - a.offers || (a.id < b.id ? -1 : 1)).slice(0, 4);
    const twelve = Array.from({ length: 12 }, (_, k) => {
      const s = four[k % 4] as (typeof four)[number];
      return added(`add-wall-${k}`, s.w, s.h);
    });
    // One black line offers all four, so the twelve come from it alone.
    const black = catalog.entries.filter((e) => e.families.includes('Black'));
    const linesOffering = (id: string): Set<string> => new Set(black.filter((e) => sizeKey(e.item.rect.w, e.item.rect.h) === id).map((e) => e.lineKey));
    const offerAll = [...linesOffering((four[0] as (typeof four)[number]).id)].filter((line) => four.every((s) => linesOffering(s.id).has(line)));
    expect(offerAll).toEqual(['Pottery Barn\u0000Wood Gallery Frames']);
    for (let seed = 0; seed < 4; seed++) {
      const matches = matchProducts(twelve, catalog.entries, 'Black', seed, null) as ProductMatch[];
      expect(distinctLines(matches)).toBe(1);
    }
  });
});

describe('matchFill: colours, and photo or art', () => {
  // Sixty frames over the sizes black, white and natural wood all offer.
  const families = ['Black', 'White', 'Light Wood'] as const;
  const inAll = buildFillMenu(catalog.entries, 'Black', true).filter((m) =>
    families.every((f) => catalog.entries.some((e) => e.families.includes(f) && e.priceCents !== null && sizeKey(e.item.rect.w, e.item.rect.h) === m.id)),
  );
  const sixty = Array.from({ length: 60 }, (_, k) => {
    const s = inAll[k % inAll.length] as (typeof inAll)[number];
    return added(`add-wall-${k}`, s.w, s.h);
  });
  const run = (colours: readonly (typeof families)[number][], photoShare: number, seed = 3): FrameMatch[] => {
    const matches = matchFill(sixty, catalog.entries, colours, photoShare, seed, null);
    if (!Array.isArray(matches)) throw new Error(`no match: ${JSON.stringify(matches)}`);
    return matches;
  };
  const count = <T,>(list: readonly T[], is: (x: T) => boolean): number => list.filter(is).length;

  it('the main colour takes about two thirds of the frames and the accents share the rest; one colour is every frame', () => {
    expect(inAll.length).toBeGreaterThan(3);
    const matches = run(families, 0.5);
    expect(matches.map((m) => m.additionId)).toEqual(sixty.map((a) => a.id));
    matches.forEach((m, k) => expect(sizeKey(m.entry.item.rect.w, m.entry.item.rect.h)).toBe(sizeKey((sixty[k] as FillAddition).w, (sixty[k] as FillAddition).h)));
    expect(families.map((f) => count(matches, (m) => m.entry.families.includes(f)))).toEqual([40, 10, 10]);
    // Spread, not bunched: no long run without the main colour, and the accents are not all at one end.
    const firstHalf = matches.slice(0, 30);
    expect(count(firstHalf, (m) => !m.entry.families.includes('Black'))).toBeGreaterThanOrEqual(7);
    expect(count(run(['White'], 0.5), (m) => m.entry.families.includes('White'))).toBe(60);
    expect(run(families, 0.5)).toEqual(matches);
    // The first picked is the main one, whichever it is.
    expect(count(run(['Light Wood', 'Black'], 0.5), (m) => m.entry.families.includes('Light Wood'))).toBe(40);
  });

  it('gives the share of photographs asked for, in matted photo frames where the size has one', () => {
    for (const [share, photos] of [[1, 60], [0.75, 45], [0.5, 30], [0.25, 15], [0, 0]] as const) {
      expect(count(run(['Black'], share), (m) => m.holds === 'photo'), `share ${share}`).toBe(photos);
    }
    const even = run(['Black'], 0.5);
    const black = catalog.entries.filter((e) => e.families.includes('Black'));
    const sameSize = (m: FrameMatch): CatalogEntry[] => black.filter((e) => sizeKey(e.item.rect.w, e.item.rect.h) === sizeKey(m.entry.item.rect.w, m.entry.item.rect.h));
    for (const m of even) {
      // A photo frame is a photo frame whenever its size offers one; an art frame has no mat whenever its size offers that.
      if (m.holds === 'photo' && sameSize(m).some(isPhotoEntry)) expect(isPhotoEntry(m.entry), m.additionId).toBe(true);
      if (m.holds === 'art' && sameSize(m).some((e) => e.item.mat === null)) expect(m.entry.item.mat, m.additionId).toBeNull();
    }
    // Photographs come at large sizes too: no size ceiling.
    const all = run(['Black'], 1);
    expect(Math.max(...all.map((m) => Math.max(m.entry.item.rect.w, m.entry.item.rect.h)))).toBeGreaterThan(384);
  });

  it('never leaves a frame unmatched while a picked colour offers its size, and keeps to a budget', () => {
    const onlyBlack = buildFillMenu(catalog.entries, 'Black', true).find((m) => !catalog.entries.some((e) => e.families.includes('White') && sizeKey(e.item.rect.w, e.item.rect.h) === m.id));
    if (onlyBlack === undefined) throw new Error('every black size is also white');
    const lone = [added('add-wall-0', onlyBlack.w, onlyBlack.h)];
    const matched = matchFill(lone, catalog.entries, ['White', 'Black'], 0.5, 0, null) as FrameMatch[];
    expect(matched[0]?.entry.families).toContain('Black');
    expect(matchFill(lone, catalog.entries, ['White'], 0.5, 0, null)).toEqual({ missing: 'add-wall-0' });
    const cheapest = sixty.reduce((sum, a) => sum + (inAll.find((m) => m.id === sizeKey(a.w, a.h))?.priceCents ?? 0), 0);
    const capped = matchFill(sixty, catalog.entries, ['Black', 'White', 'Light Wood'], 0.5, 3, cheapest + 20000) as FrameMatch[];
    expect(capped.reduce((sum, m) => sum + (m.entry.priceCents ?? 0), 0)).toBeLessThanOrEqual(cheapest + 20000);
  });
});

describe('matchProducts and matchFill: a look', () => {
  /** `row` as a frame signature for `signature` and suiting `worksWith`. */
  const tagged = (row: CatalogFrame, signature: readonly Look[], worksWith: readonly Look[] = []): CatalogFrame => ({ ...row, signature, worksWith });
  const addC = added('add-wall-3', 192, 256);
  const products = (got: ProductMatch[] | FrameMatch[] | unknown): string[] => (got as ProductMatch[]).map((m) => m.entry.row.product);

  it('takes every frame from the signature line when lines of all three tiers offer the set', () => {
    // The rest are cheaper, so the look, not the price, decides.
    const three = buildCatalog([
      tagged(listed(2, 'Sig', 'Black', 9, 11, 50), ['Boho']),
      tagged(listed(3, 'Sig', 'Black', 11, 14, 60), ['Boho']),
      tagged(listed(4, 'Works', 'Black', 9, 11, 40), [], ['Boho']),
      tagged(listed(5, 'Works', 'Black', 11, 14, 40), [], ['Boho']),
      tagged(listed(6, 'Rest', 'Black', 9, 11, 20), ['Minimal']),
      tagged(listed(7, 'Rest', 'Black', 11, 14, 20), ['Minimal']),
    ]).entries;
    for (let seed = 0; seed < 8; seed++) {
      expect(products(matchProducts([addA, addB], three, 'Black', seed, null, 'Boho')), `seed ${seed}`).toEqual(['Sig', 'Sig']);
      expect(products(matchFill([addA, addB], three, ['Black'], 0, seed, null, 'Boho')), `seed ${seed}`).toEqual(['Sig', 'Sig']);
    }
  });

  it('one line for the set beats scattered signature frames: a works-with line covering the set wins over a signature line covering part of it', () => {
    const two = buildCatalog([
      tagged(listed(2, 'Sig', 'Black', 9, 11, 50), ['Boho']),
      tagged(listed(3, 'Works', 'Black', 9, 11, 50), [], ['Boho']),
      tagged(listed(4, 'Works', 'Black', 11, 14, 50), [], ['Boho']),
    ]).entries;
    for (let seed = 0; seed < 8; seed++) expect(products(matchProducts([addA, addB], two, 'Black', seed, null, 'Boho')), `seed ${seed}`).toEqual(['Works', 'Works']);
  });

  it('uses a frame that does not suit the look only when no frame that does offers the size', () => {
    // Rest covers both sizes, but each has a works-with frame.
    const split = buildCatalog([
      tagged(listed(2, 'Rest', 'Black', 9, 11, 50), []),
      tagged(listed(3, 'Rest', 'Black', 11, 14, 50), []),
      tagged(listed(4, 'W1', 'Black', 9, 11, 50), [], ['Boho']),
      tagged(listed(5, 'W2', 'Black', 11, 14, 50), [], ['Boho']),
    ]).entries;
    for (let seed = 0; seed < 8; seed++) expect(products(matchProducts([addA, addB], split, 'Black', seed, null, 'Boho')), `seed ${seed}`).toEqual(['W1', 'W2']);
    // 12x16 only Rest offers: matched from it, not missing.
    const lone = buildCatalog([tagged(listed(2, 'Works', 'Black', 9, 11, 50), [], ['Boho']), tagged(listed(3, 'Rest', 'Black', 12, 16, 50), [])]).entries;
    expect(products(matchProducts([addA, addC], lone, 'Black', 0, null, 'Boho'))).toEqual(['Works', 'Rest']);
  });

  it('under a budget only a frame that does not suit the look keeps to, takes it rather than failing', () => {
    // The engine costed 9x11 at Rest's $20; Works' $60 would go over the $30.
    const dear = buildCatalog([tagged(listed(2, 'Works', 'Black', 9, 11, 60), [], ['Boho']), tagged(listed(3, 'Rest', 'Black', 9, 11, 20), [])]).entries;
    expect(products(matchProducts([addA], dear, 'Black', 0, 3000, 'Boho'))).toEqual(['Rest']);
    expect(products(matchProducts([addA], dear, 'Black', 0, 6000, 'Boho'))).toEqual(['Works']);
    expect(products(matchFill([addA], dear, ['Black'], 0, 0, 3000, 'Boho'))).toEqual(['Rest']);
  });

  it('under a budget gives back the frames that do not suit the look only for the sizes that need them', () => {
    // Suiting frames only: $20 + $60 is over the $50. Rest covers both sizes for $35, but only 11x14 needs it.
    const mixed = buildCatalog([
      tagged(listed(2, 'Works', 'Black', 9, 11, 20), [], ['Boho']),
      tagged(listed(3, 'Works', 'Black', 11, 14, 60), [], ['Boho']),
      tagged(listed(4, 'Rest', 'Black', 9, 11, 15), []),
      tagged(listed(5, 'Rest', 'Black', 11, 14, 20), []),
    ]).entries;
    for (let seed = 0; seed < 8; seed++) expect(products(matchProducts([addA, addB], mixed, 'Black', seed, 5000, 'Boho')), `seed ${seed}`).toEqual(['Works', 'Rest']);
  });

  it('with no look, matches as without the argument', () => {
    for (const budget of [null, 9000, 11000]) expect(matchProducts([addA, addB], es, 'Black', 0, budget, null)).toEqual(matchProducts([addA, addB], es, 'Black', 0, budget));
    const sizes = buildFillMenu(catalog.entries, 'Black', true).slice(0, 6);
    const six = sizes.map((s, k) => added(`add-wall-${k}`, s.w, s.h));
    expect(matchFill(six, catalog.entries, ['Black', 'White'], 0.5, 3, null, null)).toEqual(matchFill(six, catalog.entries, ['Black', 'White'], 0.5, 3, null));
  });

  it('Boho under a $50 budget the frames cost more than: over budget, as without a look', () => {
    const boho = ['Natural Fiber', 'Light Wood'] as const;
    const sizes = buildFillMenu(catalog.entries.filter((e) => e.families.some((f) => (boho as readonly string[]).includes(f))), 'mixed', true).slice(0, 6);
    const six = sizes.map((s, k) => added(`add-wall-${k}`, s.w, s.h));
    const got = matchFill(six, catalog.entries, boho, 0, 0, 5000, 'Boho');
    expect(got).toHaveProperty('overBudget');
    expect((got as { overBudget: number }).overBudget).toBeGreaterThan(5000);
    expect(got).toEqual(matchFill(six, catalog.entries, boho, 0, 0, 5000));
  });
});
