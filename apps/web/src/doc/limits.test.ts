import { describe, expect, it } from 'vitest';
import { limitProblems, MAX_AREAS, MAX_FIXTURES, MAX_GROUPS, MAX_ITEMS, withinLimits } from './limits';
import { parseDoc } from './schema';
import { createSampleDoc } from './testing';
import type { AreaId, ItemId, WallDoc } from './types';

/** The sample wall with `n` pieces: copies of its first one. */
function withItems(n: number): WallDoc {
  const doc = createSampleDoc();
  const template = Object.values(doc.items)[0];
  if (template === undefined) throw new Error('sample doc changed');
  doc.items = {};
  doc.itemOrder = [];
  doc.groups = {};
  for (let i = 0; i < n; i++) {
    const id = `piece${i}` as ItemId;
    doc.items[id] = { ...template, id };
    doc.itemOrder.push(id);
  }
  return doc;
}

describe('withinLimits', () => {
  it('accepts the sample wall', () => {
    expect(withinLimits(createSampleDoc())).toBe(true);
    expect(limitProblems(createSampleDoc())).toEqual([]);
  });

  it('agrees with the schema at the edge: 500 pieces open, 501 do not', () => {
    const full = withItems(MAX_ITEMS);
    const countErrors = (doc: WallDoc): string[] => {
      const result = parseDoc(doc);
      return result.ok ? [] : result.errors.filter((e) => e.includes('at most'));
    };
    expect(withinLimits(full)).toBe(true);
    expect(countErrors(full)).toEqual([]);

    const over = withItems(MAX_ITEMS + 1);
    expect(withinLimits(over)).toBe(false);
    expect(countErrors(over)).toEqual(['items: has 501 pieces; a wall holds at most 500']);
    expect(limitProblems(over)).toEqual(['A wall holds at most 500 pieces.']);
  });

  it('counts what is about to be added', () => {
    const full = withItems(MAX_ITEMS);
    expect(withinLimits(full, { items: 1 })).toBe(false);
    expect(withinLimits(withItems(MAX_ITEMS - 3), { items: 3 })).toBe(true);
    expect(withinLimits(withItems(MAX_ITEMS - 3), { items: 4 })).toBe(false);
  });

  it('names every count that is over', () => {
    const many = (n: number): Record<string, unknown> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, {}]));
    expect(limitProblems({ items: many(MAX_ITEMS), fixtures: many(MAX_FIXTURES + 1), groups: many(MAX_GROUPS), areas: many(MAX_AREAS) }, { groups: 1, areas: 1 })).toEqual([
      `A wall holds at most ${MAX_FIXTURES} wall features.`,
      `A wall holds at most ${MAX_GROUPS} groups.`,
      `A wall holds at most ${MAX_AREAS} areas.`,
    ]);
  });
});

describe('areas', () => {
  it('agrees with the schema at the edge: 20 areas open, 21 do not', () => {
    const withAreas = (n: number): WallDoc => {
      const doc = createSampleDoc();
      const template = Object.values(doc.areas)[0];
      if (template === undefined) throw new Error('sample doc changed');
      doc.areas = {};
      doc.areaOrder = [];
      for (let i = 0; i < n; i++) {
        const id = `a${i}` as AreaId;
        doc.areas[id] = { ...template, id };
        doc.areaOrder.push(id);
      }
      return doc;
    };
    const countErrors = (doc: WallDoc): string[] => {
      const result = parseDoc(doc);
      return result.ok ? [] : result.errors.filter((e) => e.includes('at most'));
    };
    expect(withinLimits(withAreas(MAX_AREAS))).toBe(true);
    expect(countErrors(withAreas(MAX_AREAS))).toEqual([]);
    expect(withinLimits(withAreas(MAX_AREAS), { areas: 1 })).toBe(false);
    expect(withinLimits(withAreas(MAX_AREAS + 1))).toBe(false);
    expect(countErrors(withAreas(MAX_AREAS + 1))).toEqual(['areas: has 21 areas; a wall holds at most 20']);
    expect(limitProblems(withAreas(MAX_AREAS + 1))).toEqual(['A wall holds at most 20 areas.']);
  });
});
