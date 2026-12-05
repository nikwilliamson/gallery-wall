import { describe, expect, test } from 'vitest';
import json from '../../../../items/wall-objects.json';
import {
  COLOR_FAMILIES,
  WALL_OBJECT_CATEGORIES,
  WALL_OBJECT_LOOK_IDS,
  WALL_OBJECT_PLACEMENTS,
  WALL_OBJECT_SHAPES,
  type WallObjectInventory,
  type WallObjectLookId,
} from '../../../../items/types';
import type { LookId } from '../onboarding/looks';

const inventory = json as unknown as WallObjectInventory;

// Type-level: the two look id unions are mutually assignable.
const _a: LookId = 'minimal' as WallObjectLookId;
const _b: WallObjectLookId = 'minimal' as LookId;
void _a;
void _b;

const KEYS = new Set([
  'id', 'name', 'category', 'shape', 'sizeInches', 'placement', 'colorFamilies', 'signature', 'worksWith',
  'innerDiameterInches', 'power', 'pair', 'attachesTo', 'trailing', 'acceptsSurfaceObjects', 'acceptsHungItems', 'notes',
]);

describe('items/wall-objects.json', () => {
  const items = inventory.items;

  test('header', () => {
    expect(inventory.version).toBe(2);
    expect(inventory.units).toBe('inches');
    expect(items).toHaveLength(117);
    expect(inventory.categories).toEqual([...WALL_OBJECT_CATEGORIES]);
  });

  test('ids and names', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const i of items) {
      expect(i.id).toMatch(/^[a-z0-9-]+$/);
      expect(i.name.length).toBeGreaterThan(0);
      expect(i.name.length).toBeLessThanOrEqual(200);
    }
  });

  test('enums and sizes', () => {
    for (const i of items) {
      expect(WALL_OBJECT_CATEGORIES).toContain(i.category);
      expect(WALL_OBJECT_SHAPES).toContain(i.shape);
      expect(WALL_OBJECT_PLACEMENTS).toContain(i.placement);
      const { w, h, d } = i.sizeInches;
      expect(w).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      expect(d).toBeGreaterThan(0);
      expect(Number.isInteger(w * 16)).toBe(true);
      expect(Number.isInteger(h * 16)).toBe(true);
    }
  });

  test('colour families, looks', () => {
    for (const i of items) {
      expect(i.colorFamilies.length).toBeGreaterThanOrEqual(1);
      expect(i.colorFamilies.length).toBeLessThanOrEqual(2);
      for (const c of i.colorFamilies) expect(COLOR_FAMILIES).toContain(c);
      expect(new Set(i.colorFamilies).size).toBe(i.colorFamilies.length);
      expect(i.signature.length).toBeLessThanOrEqual(1);
      for (const l of [...i.signature, ...i.worksWith]) expect(WALL_OBJECT_LOOK_IDS).toContain(l);
      for (const l of i.signature) expect(i.worksWith).not.toContain(l);
      expect(i.signature.length + i.worksWith.length).toBeGreaterThan(0);
      expect('looks' in i).toBe(false);
    }
  });

  test('inner diameter and keys', () => {
    for (const i of items) {
      if (i.innerDiameterInches !== undefined) {
        expect(i.innerDiameterInches).toBeGreaterThan(0);
        expect(i.innerDiameterInches).toBeLessThan(i.sizeInches.w);
      }
      for (const k of Object.keys(i)) expect(KEYS.has(k)).toBe(true);
    }
  });
});
