import { describe, expect, it } from 'vitest';
import { columnRecipes, fillColumns, recipeKey, type Column } from '../src/symmetric/columns';
import { pairUp, type Pair } from '../src/symmetric/pairing';
import { MAX_RECIPES } from '../src/symmetric/tuning';
import { IN, item } from './salon.helpers';

const GAP = 2 * IN;
/** One pair per size given in inches, largest first as `pairUp` returns them. */
const pairsOf = (...sizes: ReadonlyArray<readonly [number, number]>): Pair[] =>
  pairUp(sizes.flatMap(([w, h], i) => [item(`l${i}`, w * IN, h * IN), item(`r${i}`, w * IN, h * IN)])).pairs;
const heights = (columns: readonly Column[]): number[][] => columns.map((c) => c.pairs.map((p) => p.h / IN));

describe('fillColumns', () => {
  const pairs = pairsOf([16, 20], [11, 14], [8, 10]);

  it('stacks largest first and starts a new column when the target is passed', () => {
    // 20 + 2 + 14 = 36 fits a 36" target exactly; the 8x10 does not, so it goes outside.
    const columns = fillColumns(pairs, 36 * IN, GAP);
    expect(heights(columns)).toEqual([[20, 14], [10]]);
    expect(columns.map((c) => [c.w / IN, c.h / IN])).toEqual([
      [16, 36],
      [8, 10],
    ]);
  });

  it('lets a small piece fill the room under a large one in an earlier column', () => {
    // Target 32": the 11x14 does not fit under the 16x20, the 8x10 does.
    expect(heights(fillColumns(pairs, 32 * IN, GAP))).toEqual([[20, 10], [14]]);
  });

  it('allows a column to pass the target by one gap, and no more', () => {
    // A TV 31 7/8" tall: 20 + 2 + 10 = 32" is 1/8" over.
    expect(heights(fillColumns(pairs, 31.875 * IN, GAP))).toEqual([[20, 10], [14]]);
    expect(heights(fillColumns(pairs, 29.5 * IN, GAP))).toEqual([[20], [14, 10]]);
  });

  it('gives a piece taller than the target a column of its own', () => {
    expect(heights(fillColumns(pairs, 5 * IN, GAP))).toEqual([[20], [14], [10]]);
    expect(fillColumns([], 100, GAP)).toEqual([]);
  });
});

describe('columnRecipes', () => {
  const pairs = pairsOf([16, 20], [11, 14], [8, 10]);
  const area = (24 * 36 + 2 * (16 * 20 + 11 * 14 + 8 * 10)) * IN * IN;

  it('puts the reference height first, then the 1.6-to-1 box, then one to all pairs in a column', () => {
    const recipes = columnRecipes(pairs, 36 * IN, GAP, area);
    expect(recipes.map(heights)).toEqual([
      [[20, 14], [10]], // level with a 36" anchor (the area target, 35.1", gives the same and is dropped)
      [[20], [14], [10]], // a row
      [[20, 14, 10]], // one column
    ]);
  });

  it('has no reference without a center column', () => {
    // The area target is 26.3": a 20" and a 24" column. Then the row, 36" and one column.
    const recipes = columnRecipes(pairs, null, GAP, 2 * (16 * 20 + 11 * 14 + 8 * 10) * IN * IN);
    expect(recipes.map(heights)).toEqual([[[20], [14, 10]], [[20], [14], [10]], [[20, 14], [10]], [[20, 14, 10]]]);
  });

  it('is one recipe with no columns when there are no pairs', () => {
    expect(columnRecipes([], 36 * IN, GAP, 100)).toEqual([[]]);
    expect(columnRecipes([], null, GAP, 100)).toEqual([[]]);
  });

  it('keeps at most MAX_RECIPES, all different', () => {
    const many = pairsOf(...Array.from({ length: 30 }, (_, i) => [10 + i, 10 + i] as const));
    const recipes = columnRecipes(many, null, GAP, 30 * 400 * IN * IN);
    expect(recipes).toHaveLength(MAX_RECIPES);
    expect(new Set(recipes.map((r) => recipeKey(r, many))).size).toBe(MAX_RECIPES);
  });

  it('tells apart two recipes with the same column sizes but different pieces', () => {
    const four = pairsOf([10, 10], [9, 9], [2, 2], [1, 1]);
    const [a, b, c, d] = four as [Pair, Pair, Pair, Pair];
    const col = (...ps: Pair[]): Column => ({ pairs: ps, w: 0, h: 0 });
    expect(recipeKey([col(a, c), col(b, d)], four)).not.toBe(recipeKey([col(a, d), col(b, c)], four));
  });
});
