import { describe, expect, test } from 'vitest';
import type { FrameInventory } from '../../../../items/types';
import { buildCatalog } from './catalog';
import { inventoryRows } from './inventory';
import { inventory } from './inventoryData';

describe('the inventory as the catalogue source', () => {
  const rows = inventoryRows(inventory);

  test('one row per variant, in the CSV line order, so catalogue ids and order are as they were', () => {
    expect(rows).toHaveLength(684);
    expect(rows.map((r) => r.line)).toEqual(Array.from({ length: 684 }, (_, i) => i + 2));
    const catalog = buildCatalog(rows);
    expect(catalog.entries).toHaveLength(820);
    expect(catalog.undrawn).toHaveLength(38);
    expect(catalog.products).toHaveLength(209);
    expect(catalog.byId.get('cb2|abel black picture frame|black|8x10')?.priceCents).toBe(6300);
    expect(catalog.byId.get('pottery barn|wood gallery frames|dark walnut|9x11')?.row.line).toBe(323);
  });

  test('tags come through', () => {
    expect(rows.every((r) => r.colorFamilies.length > 0 && r.worksWith.length > 0)).toBe(true);
    expect(rows.filter((r) => r.signature.length > 0)).toHaveLength(216);
  });

  test('a variant reads its own value, then its product’s; round art is its diameter both ways; a finish list is one finish string', () => {
    const made: FrameInventory = {
      ...inventory,
      products: [
        {
          id: 'ikea/p',
          retailer: 'ikea',
          name: 'P',
          url: 'https://x/p',
          finish: 'Black',
          colorFamilies: ['Black'],
          signature: ['Boho'],
          worksWith: ['Minimal'],
          variants: [
            { id: 'a', line: 3, sku: null, shape: 'round', size: { label: '3 round', class: 'xs' }, art: { diameter: 3 }, frame: { width: 5, height: 5, depth: 1 }, price: { current: 10, regular: 12 } },
            { id: 'b', line: 2, sku: null, finish: 'Brass', colorFamilies: ['Gold'], worksWith: ['Japandi'], shape: 'rectangle', size: { label: null, class: null }, matText: 'White mat', price: { current: null }, issues: [{ type: 'info', note: 'one' }, { type: 'info', note: 'two' }] },
          ],
        },
        {
          id: 'ikea/q',
          retailer: 'ikea',
          name: 'Q',
          variants: [{ id: 'c', line: 4, sku: null, finishOptions: ['Black', 'White'], url: 'https://x/c', shape: 'rectangle', size: { label: '8x10', class: 'sm' }, price: { current: 5 } }],
        },
      ],
    };
    const [b, a, c] = inventoryRows(made);
    expect([b?.line, a?.line, c?.line]).toEqual([2, 3, 4]);
    expect(a).toMatchObject({ retailer: 'IKEA', product: 'P', finish: 'Black', sizeLabel: '3 round', sizeClass: 'xs', art: { w: 3, h: 3 }, frame: { w: 5, h: 5 }, depth: 1, price: 10, regPrice: 12, url: 'https://x/p', notes: '', colorFamilies: ['Black'], signature: ['Boho'], worksWith: ['Minimal'] });
    expect(b).toMatchObject({ finish: 'Brass', sizeLabel: '', sizeClass: null, art: null, matText: 'White mat', frame: null, depth: null, price: null, regPrice: null, notes: 'one; two', colorFamilies: ['Gold'], signature: ['Boho'], worksWith: ['Japandi'] });
    expect(c).toMatchObject({ finish: 'Black, White', url: 'https://x/c', colorFamilies: [], signature: [], worksWith: [] });
  });
});
