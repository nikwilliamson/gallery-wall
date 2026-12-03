import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sx } from '@salon/geometry';
import type { FillAddition } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { buildCatalog, FINISH_FAMILIES, sizeKey, type CatalogEntry } from './catalog';
import { buildFillMenu } from './fillMenu';
import { matchProducts, type ProductMatch } from './fillMatch';
import { parseFrameCatalog, type CatalogFrame } from './frameCatalog';

const csv = readFileSync(fileURLToPath(new URL('../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
const catalog = buildCatalog(parseFrameCatalog(csv));

/** A listed row whose outside is `w` x `h` inches. */
function listed(line: number, product: string, finish: string, w: number, h: number, price: number | null): CatalogFrame {
  return { line, retailer: 'Shop', product, finish, sizeLabel: `${w}x${h}`, art: null, matText: '', matOpening: null, frame: { w, h }, depth: null, price, regPrice: null, url: `https://example.com/${line}`, notes: '' };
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
    expect(matchProducts([addA, addB], es, 'black', 0, null)).toEqual([{ additionId: addA.id, entry: l1A }, { additionId: addB.id, entry: l1B }]);
    expect(matchProducts([addA, addB], es, 'black', 0, 9000)).toEqual([{ additionId: addA.id, entry: l2A }, { additionId: addB.id, entry: l1B }]);
    expect(matchProducts([addA, addB], es, 'black', 0, 11000)).toEqual([{ additionId: addA.id, entry: l1A }, { additionId: addB.id, entry: l1B }]);
  });

  it('never invents a product: a size no entry of the family offers, or offers only unpriced under a budget, is missing', () => {
    expect(matchProducts([addA, addOdd], es, 'black', 0, null)).toEqual({ missing: addOdd.id });
    expect(matchProducts([addA], es, 'white', 0, null)).toEqual({ missing: addA.id });
    const unpriced = buildCatalog([listed(2, 'U', 'Black', 9, 11, null)]).entries;
    expect(matchProducts([addA], unpriced, 'black', 0, null)).toEqual([{ additionId: addA.id, entry: unpriced[0] }]);
    expect(matchProducts([addA], unpriced, 'black', 0, 5000)).toEqual({ missing: addA.id });
  });

  it('prefers an entry with its own listing to a shared one at the same price, whatever the seed, and keeps the mark on the one it takes', () => {
    // P lists black first, so its white is a shared listing; Q lists white on its own.
    const shared = buildCatalog([listed(2, 'P', 'Black, White', 9, 11, 40), listed(3, 'Q', 'White', 9, 11, 40)]).entries;
    const own = shared.find((e) => e.row.product === 'Q') as CatalogEntry;
    for (let seed = 0; seed < 8; seed++) {
      for (const budget of [null, 4000]) {
        const got = matchProducts([addA], shared, 'white', seed, budget) as ProductMatch[];
        expect(got[0]?.entry).toBe(own);
      }
    }
    const onlyShared = shared.filter((e) => e.row.product === 'P' && e.family === 'white');
    expect((matchProducts([addA], onlyShared, 'white', 0, null) as ProductMatch[])[0]?.entry.sharedListing).toBe(true);
  });

  it('from the real catalogue: every match has exactly the addition\'s outer size, either way up, in the family, and the same seed gives the same matches', () => {
    for (const family of [...FINISH_FAMILIES, 'mixed'] as const) {
      const menu = buildFillMenu(catalog.entries, family, true);
      const additions = menu.map((s, k) => (k % 2 === 1 && s.turnable ? added(`add-wall-${k}`, s.h, s.w) : added(`add-wall-${k}`, s.w, s.h)));
      const budget = menu.reduce((sum, s) => sum + (s.priceCents ?? 0), 0) + 5000;
      for (const cap of [null, budget]) {
        const matches = matchProducts(additions, catalog.entries, family, 7, cap);
        if (!Array.isArray(matches)) throw new Error(`missing ${matches.missing}`);
        expect(matches.map((m) => m.additionId)).toEqual(additions.map((a) => a.id));
        matches.forEach((m, k) => {
          const a = additions[k] as FillAddition;
          expect(sizeKey(m.entry.item.rect.w, m.entry.item.rect.h)).toBe(sizeKey(a.w, a.h));
          expect(m.entry.priceCents).not.toBeNull();
          if (family !== 'mixed') expect(m.entry.family).toBe(family);
        });
        if (cap !== null) expect(matches.reduce((sum, m) => sum + (m.entry.priceCents ?? 0), 0)).toBeLessThanOrEqual(cap);
        expect(matchProducts(additions, [...catalog.entries].reverse(), family, 7, cap)).toEqual(matches);
      }
    }
  });
});
