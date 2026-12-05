import { describe, expect, it } from 'vitest';
import { COLOR_FAMILIES } from '../../../../items/types';
import { buildCatalog } from './catalog';
import { COLOR_FAMILY_SWATCH, familiesByCount, familyFill, guessFamily, LEGACY_FAMILIES } from './colorFamilies';
import { inventoryRows } from './inventory';
import { inventory } from './inventoryData';

describe('guessFamily', () => {
  it('reads a family from finish or product words', () => {
    expect(guessFamily('Antique Brass')).toBe('Gold');
    expect(guessFamily('walnut')).toBe('Dark Wood');
    expect(guessFamily('rattan')).toBe('Natural Fiber');
    expect(guessFamily('Matte Black')).toBe('Black');
    expect(guessFamily('Antique Bronze')).toBe('Bronze');
    expect(guessFamily('Polished Nickel')).toBe('Silver');
    expect(guessFamily('natural-oak')).toBe('Light Wood');
    expect(guessFamily('Golden Calacatta Marble')).toBe('Stone');
    expect(guessFamily('Acrylic')).toBe('Clear');
    expect(guessFamily('Ivory/Antique Brass')).toBe('Cream');
    expect(guessFamily('brass, black, silver')).toBe('Gold');
    expect(guessFamily('Antique Brass Rope Gallery Frame')).toBe('Gold');
  });

  it('has nothing to say about blank or unknown words', () => {
    expect(guessFamily('')).toBeNull();
    expect(guessFamily('   ')).toBeNull();
    expect(guessFamily('#123456')).toBeNull();
    expect(guessFamily('Plain Gallery Frame')).toBeNull();
  });
});

describe('the families as shown', () => {
  it('gives every family a swatch', () => {
    for (const f of COLOR_FAMILIES) expect(COLOR_FAMILY_SWATCH[f]).toBeTruthy();
  });

  it('gives every family a flat SVG fill, never a gradient', () => {
    for (const f of COLOR_FAMILIES) expect(familyFill(f)).toMatch(/^#[0-9a-f]{6}$/i);
    expect(familyFill('Gold')).toBe('#c9a03a');
    expect(familyFill('Multicolor')).toBe('#b9856a');
  });

  it('maps every old family, `other` to nothing', () => {
    expect(LEGACY_FAMILIES).toEqual({
      black: ['Black'],
      white: ['White'],
      'natural-wood': ['Light Wood', 'Medium Wood'],
      'dark-wood': ['Dark Wood'],
      'brass-gold': ['Gold', 'Bronze'],
      'silver-chrome': ['Silver'],
      colour: ['Red', 'Green', 'Blue'],
      other: [],
    });
  });

  it('lists the families the entries have, most entries first, none of those with no entry', () => {
    const catalog = buildCatalog(inventoryRows(inventory));
    const listed = familiesByCount(catalog.entries);
    const count = (f: string): number => catalog.entries.filter((e) => e.families.includes(f as never)).length;
    expect(listed[0]).toBe('Black');
    for (let i = 1; i < listed.length; i++) expect(count(listed[i - 1] as string)).toBeGreaterThanOrEqual(count(listed[i] as string));
    expect(listed.every((f) => count(f) > 0)).toBe(true);
    expect(familiesByCount(catalog.entries.filter((e) => e.families.includes('Natural Fiber')))).toContain('Natural Fiber');
    expect(familiesByCount([])).toEqual([]);
  });
});
