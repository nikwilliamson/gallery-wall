import { inches, stairsTopHeight, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createStairs } from './presets';
import {
  addingProblem,
  clampStairs,
  STAIRS_LIMITS,
  clampPosition,
  growthProblem,
  limitProblems,
  MAX_AREAS,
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

describe('what the app asks before it adds (L1)', () => {
  const many = (n: number): Record<string, unknown> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`id${i}`, {}]));
  const counted = (items: number, fixtures = 0, groups = 0, areas = 0) => ({ items: many(items), fixtures: many(fixtures), groups: many(groups), areas: many(areas) });

  it('addingProblem is a sentence for the first count that would go over, and null when it all fits', () => {
    expect(addingProblem(counted(MAX_ITEMS - 1), { items: 1 })).toBeNull();
    expect(addingProblem(counted(MAX_ITEMS), { items: 1 })).toBe('A wall can hold up to 500 pieces. Remove some before adding more.');
    expect(addingProblem(counted(0, MAX_FIXTURES), { fixtures: 1 })).toBe('A wall can hold up to 200 wall features. Remove some before adding more.');
    expect(addingProblem(counted(0, 0, MAX_GROUPS), { items: 2, groups: 1 })).toBe('A wall can hold up to 200 groups. Remove some before adding more.');
    // Only what is being added is held: a wall full of pieces still takes a group or a wall feature.
    expect(addingProblem(counted(MAX_ITEMS), { groups: 1, fixtures: 1 })).toBeNull();
    expect(addingProblem(counted(MAX_ITEMS + 5), {})).toBeNull();
    expect(addingProblem(counted(0, 0, 0, MAX_AREAS - 1), { areas: 1 })).toBeNull();
    expect(addingProblem(counted(0, 0, 0, MAX_AREAS), { areas: 1 })).toBe('A wall can hold up to 20 areas. Remove some before adding more.');
    expect(addingProblem(counted(0, 0, 0, MAX_AREAS), { items: 1 })).toBeNull();
  });

  it('growthProblem asks the same of a doc that was worked out whole', () => {
    expect(growthProblem(counted(MAX_ITEMS - 2), counted(MAX_ITEMS))).toBeNull();
    expect(growthProblem(counted(MAX_ITEMS - 2), counted(MAX_ITEMS + 1))).toBe('A wall can hold up to 500 pieces. Remove some before adding more.');
    expect(growthProblem(counted(4, 0, MAX_GROUPS), counted(4, 0, MAX_GROUPS + 1))).toBe('A wall can hold up to 200 groups. Remove some before adding more.');
    expect(growthProblem(counted(0, 0, 0, MAX_AREAS - 1), counted(0, 0, 0, MAX_AREAS + 1))).toBe('A wall can hold up to 20 areas. Remove some before adding more.');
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

describe('clampStairs', () => {
  const wallHeight = inches(120);

  it('leaves the defaults alone on a tall enough wall', () => {
    const stairs = createStairs(inches(48));
    expect(clampStairs(stairs, wallHeight)).toEqual(stairs);
  });

  it('holds each field to its range', () => {
    const low = clampStairs(
      createStairs(sx(0), { riserHeight: sx(1), treadDepth: sx(1), nosing: sx(-5), steps: 0, skirt: { height: sx(1) }, rail: { height: sx(1) } }),
      wallHeight,
    );
    expect(low).toMatchObject({ riserHeight: STAIRS_LIMITS.riserHeight.min, treadDepth: STAIRS_LIMITS.treadDepth.min, nosing: 0, steps: 1 });
    expect([low.skirt?.height, low.rail?.height]).toEqual([STAIRS_LIMITS.skirtHeight.min, STAIRS_LIMITS.railHeight.min]);
    const high = clampStairs(
      createStairs(sx(0), { riserHeight: inches(20), treadDepth: inches(40), nosing: inches(9), steps: 99, skirt: { height: inches(40) }, rail: { height: inches(80) } }),
      inches(1000),
    );
    expect(high).toMatchObject({ riserHeight: STAIRS_LIMITS.riserHeight.max, treadDepth: STAIRS_LIMITS.treadDepth.max, nosing: STAIRS_LIMITS.nosing.max, steps: 40 });
    expect([high.skirt?.height, high.rail?.height]).toEqual([STAIRS_LIMITS.skirtHeight.max, STAIRS_LIMITS.railHeight.max]);
  });

  it('reduces steps until the top is 12" under the ceiling', () => {
    const clamped = clampStairs(createStairs(sx(0), { baseHeight: inches(10) }), inches(96));
    expect(clamped.steps).toBe(9);
    expect(stairsTopHeight(clamped)).toBeLessThanOrEqual(inches(96 - 12));
    expect(stairsTopHeight({ ...clamped, steps: 10 })).toBeGreaterThan(inches(96 - 12));
  });

  it('keeps landings deeper than a tread and drops those past the last riser', () => {
    const clamped = clampStairs(
      createStairs(sx(0), { steps: 6, landings: [{ afterStep: 2, depth: inches(3) }, { afterStep: 6, depth: inches(40) }] }),
      wallHeight,
    );
    expect(clamped.landings).toEqual([{ afterStep: 2, depth: inches(10) }]);
  });

  it('sorts landings by step and keeps the first of two at the same step', () => {
    const clamped = clampStairs(
      createStairs(sx(0), { steps: 10, landings: [{ afterStep: 7, depth: inches(30) }, { afterStep: 3, depth: inches(20) }, { afterStep: 3, depth: inches(40) }] }),
      wallHeight,
    );
    expect(clamped.landings).toEqual([{ afterStep: 3, depth: inches(20) }, { afterStep: 7, depth: inches(30) }]);
  });

  it('holds the base height to 0 and to 12" plus one riser under the ceiling', () => {
    expect(clampStairs(createStairs(sx(0), { baseHeight: sx(-40) }), wallHeight).baseHeight).toBe(0);
    const high = clampStairs(createStairs(sx(0), { baseHeight: inches(500) }), wallHeight);
    expect(high.baseHeight).toBe(wallHeight - inches(12) - high.riserHeight);
    expect(high.steps).toBe(1);
  });
});
