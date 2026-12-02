import { describe, expect, it } from 'vitest';
import {
  addingProblem,
  clampPosition,
  growthProblem,
  limitProblems,
  MAX_FIXTURES,
  MAX_GROUPS,
  MAX_ITEMS,
  MAX_LENGTH,
  MAX_POSITION,
  positionWithinLimits,
  rectWithinLimits,
  withinLimits,
} from './limits';
import { parseDoc } from './schema';
import { createSampleDoc } from './testing';
import type { ItemId, WallDoc } from './types';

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
    expect(limitProblems({ items: many(MAX_ITEMS), fixtures: many(MAX_FIXTURES + 1), groups: many(MAX_GROUPS) }, { groups: 1 })).toEqual([
      `A wall holds at most ${MAX_FIXTURES} wall features.`,
      `A wall holds at most ${MAX_GROUPS} groups.`,
    ]);
  });
});

describe('what the app asks before it adds (L1)', () => {
  const many = (n: number): Record<string, unknown> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`id${i}`, {}]));
  const counted = (items: number, fixtures = 0, groups = 0) => ({ items: many(items), fixtures: many(fixtures), groups: many(groups) });

  it('addingProblem is a sentence for the first count that would go over, and null when it all fits', () => {
    expect(addingProblem(counted(MAX_ITEMS - 1), { items: 1 })).toBeNull();
    expect(addingProblem(counted(MAX_ITEMS), { items: 1 })).toBe('A wall can hold up to 500 pieces. Remove some before adding more.');
    expect(addingProblem(counted(0, MAX_FIXTURES), { fixtures: 1 })).toBe('A wall can hold up to 200 wall features. Remove some before adding more.');
    expect(addingProblem(counted(0, 0, MAX_GROUPS), { items: 2, groups: 1 })).toBe('A wall can hold up to 200 groups. Remove some before adding more.');
    // Only what is being added is held: a wall full of pieces still takes a group or a wall feature.
    expect(addingProblem(counted(MAX_ITEMS), { groups: 1, fixtures: 1 })).toBeNull();
    expect(addingProblem(counted(MAX_ITEMS + 5), {})).toBeNull();
  });

  it('growthProblem asks the same of a doc that was worked out whole', () => {
    expect(growthProblem(counted(MAX_ITEMS - 2), counted(MAX_ITEMS))).toBeNull();
    expect(growthProblem(counted(MAX_ITEMS - 2), counted(MAX_ITEMS + 1))).toBe('A wall can hold up to 500 pieces. Remove some before adding more.');
    expect(growthProblem(counted(4, 0, MAX_GROUPS), counted(4, 0, MAX_GROUPS + 1))).toBe('A wall can hold up to 200 groups. Remove some before adding more.');
    // Fewer is never a problem.
    expect(growthProblem(counted(MAX_ITEMS + 3), counted(MAX_ITEMS + 2))).toBeNull();
  });

  it('rectWithinLimits and positionWithinLimits agree with the schema at the edges', () => {
    const doc = withItems(1);
    const [id] = doc.itemOrder;
    const item = id === undefined ? undefined : doc.items[id];
    if (id === undefined || item === undefined) throw new Error('no piece');
    const cases = [
      { x: MAX_POSITION, y: -MAX_POSITION, w: MAX_LENGTH, h: 1 },
      { x: MAX_POSITION + 1, y: 0, w: 16, h: 16 },
      { x: 0, y: -MAX_POSITION - 1, w: 16, h: 16 },
      { x: 0, y: 0, w: MAX_LENGTH + 1, h: 16 },
      { x: 0, y: 0, w: 16, h: 0 },
    ];
    for (const r of cases) {
      const parsed = parseDoc({ ...doc, items: { [id]: { ...item, groupId: null, parentId: null, rect: r } } });
      expect(rectWithinLimits(r)).toBe(parsed.ok);
    }
    expect(positionWithinLimits({ x: MAX_POSITION, y: -MAX_POSITION })).toBe(true);
    expect(positionWithinLimits({ x: 0, y: MAX_POSITION + 1 })).toBe(false);
    expect([clampPosition(5), clampPosition(MAX_POSITION + 9), clampPosition(-MAX_POSITION - 9)]).toEqual([5, MAX_POSITION, -MAX_POSITION]);
  });
});
