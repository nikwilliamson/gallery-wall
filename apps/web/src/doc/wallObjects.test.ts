import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { WallObject, WallObjectInventory } from '../../../../items/types';
import { createEmptyDoc } from './defaults';
import { parseDoc } from './schema';
import { buildWallObjects, filterWallObjects, wallObjectItem, wallObjectLookTier } from './wallObjects';

const row = (over: Partial<WallObject> & Pick<WallObject, 'id' | 'shape'>): WallObject => ({
  name: over.id,
  category: 'mirror',
  sizeInches: { w: 20, h: 30, d: 1 },
  placement: 'wall',
  colorFamilies: ['Gold'],
  signature: [],
  worksWith: [],
  ...over,
});

const inventory: WallObjectInventory = {
  version: 2,
  units: 'inches',
  notes: '',
  categories: ['mirror', 'plate', 'textile'],
  items: [
    row({ id: 'rect', shape: 'rect', name: 'Plain mirror' }),
    row({ id: 'round', shape: 'circle', sizeInches: { w: 24, h: 24, d: 1 } }),
    row({ id: 'wide-circle', shape: 'circle', sizeInches: { w: 23, h: 30, d: 1 } }),
    row({ id: 'sun', shape: 'radial', sizeInches: { w: 30, h: 30, d: 2 }, innerDiameterInches: 10, signature: ['boho'], worksWith: ['japandi'] }),
    row({ id: 'arch', shape: 'arch' }),
    row({ id: 'cap', shape: 'capsule' }),
    row({ id: 'blob', shape: 'freeform' }),
    row({ id: 'oval', shape: 'ellipse' }),
    row({ id: 'pennant', shape: 'triangle', category: 'textile', name: 'Felt pennant', sizeInches: { w: 24, h: 9, d: 0.1 } }),
    row({ id: 'tri-up', shape: 'triangle', category: 'textile', sizeInches: { w: 9, h: 24, d: 1 } }),
    row({ id: 'plate', shape: 'circle', category: 'plate', name: 'Blue plate', sizeInches: { w: 10, h: 10, d: 1 }, colorFamilies: ['Blue', 'White'] }),
  ],
};
const catalog = buildWallObjects(inventory);
const get = (id: string) => {
  const e = catalog.byId.get(id);
  if (e === undefined) throw new Error(id);
  return e;
};

describe('buildWallObjects', () => {
  it('maps shapes, keeping a non-square circle as an ellipse', () => {
    expect(['rect', 'round', 'wide-circle', 'sun', 'arch', 'cap', 'blob', 'oval', 'pennant'].map((id) => get(id).shape)).toEqual([
      'rect', 'circle', 'ellipse', 'radial', 'arch', 'capsule', 'freeform', 'ellipse', 'polygon',
    ]);
  });

  it('points a triangle by its long side', () => {
    expect(get('pennant').points).toEqual([[0, 1], [1, 0.5], [0, 0]]);
    expect(get('tri-up').points).toEqual([[0.5, 1], [1, 0], [0, 0]]);
    expect(get('rect').points).toBeNull();
  });

  it('sizes in 1/16 inch, depth at least one unit, and reads the core ratio', () => {
    expect(get('rect').w).toBe(inches(20));
    expect(get('pennant').depth).toBe(2); // 0.1" is 1.6/16, rounded
    expect(get('sun').depth).toBe(32);
    expect(get('sun').coreRatio).toBeCloseTo(1 / 3);
    expect(get('rect').coreRatio).toBeNull();
  });

  it('keeps order and the category list', () => {
    expect(catalog.entries.map((e) => e.id)[0]).toBe('rect');
    expect(catalog.categories).toEqual(['mirror', 'plate', 'textile']);
  });
});

describe('wallObjectItem', () => {
  it('validates in a doc, takes the main colour, and numbers a second copy', () => {
    const doc = createEmptyDoc();
    const first = wallObjectItem(doc, get('plate'), { x: inches(0), y: inches(0) });
    expect(first).toMatchObject({ type: 'object', label: 'Blue plate', colorFamily: 'Blue', catalogRef: { id: 'plate', category: 'plate', name: 'Blue plate', coreRatio: null } });
    doc.items[first.id] = first;
    doc.itemOrder.push(first.id);
    const second = wallObjectItem(doc, get('plate'), { x: inches(0), y: inches(0) });
    expect(second.label).toBe('Blue plate 2');
    doc.items[second.id] = second;
    doc.itemOrder.push(second.id);
    expect(parseDoc(doc)).toMatchObject({ ok: true });
  });
});

describe('wallObjectLookTier', () => {
  it('is 0 for the signature or no look, 1 for works-with, 2 otherwise', () => {
    const sun = get('sun');
    expect(wallObjectLookTier(sun, null)).toBe(0);
    expect(wallObjectLookTier(sun, 'boho')).toBe(0);
    expect(wallObjectLookTier(sun, 'japandi')).toBe(1);
    expect(wallObjectLookTier(sun, 'industrial')).toBe(2);
  });
});

describe('filterWallObjects', () => {
  it('filters by category and by every word of the query', () => {
    expect(filterWallObjects(catalog, { category: 'plate', query: '' }).map((e) => e.id)).toEqual(['plate']);
    expect(filterWallObjects(catalog, { category: 'all', query: 'blue PLATE' }).map((e) => e.id)).toEqual(['plate']);
    expect(filterWallObjects(catalog, { category: 'all', query: 'textiles felt' }).map((e) => e.id)).toEqual(['pennant']);
    expect(filterWallObjects(catalog, { category: 'plate', query: 'felt' })).toEqual([]);
    expect(filterWallObjects(catalog, { category: 'all', query: '  ' })).toHaveLength(inventory.items.length);
  });
});
