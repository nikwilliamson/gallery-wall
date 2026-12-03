import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { validateFill, type FillRequest } from '../src';
import { add, m, ok, space, VALIDATE as r } from './fill.helpers';

describe('validateFill', () => {
  it('accepts a fill of menu sizes, on the grid, within the budget and the item cap', () => {
    const okValid = ok([add('144x176', 144, 176)], { costCents: 1000 });
    expect(validateFill(r, okValid)).toEqual([]);
  });

  it('refuses a size off the menu, a cost over the budget and a position off the grid', () => {
    expect(validateFill(r, ok([add('a', 100, 120)]))).toContainEqual({ kind: 'not-on-menu', id: 'add-A-0' });
    const three = [add('144x176', 144, 176, 400), add('144x176', 144, 176, 600), add('144x176', 144, 176, 800)];
    expect(validateFill(r, ok(three, { costCents: 3000 }))).toContainEqual({ kind: 'over-budget', costCents: 3000 }); // budget 2000
    expect(validateFill(r, ok([add('a', 144, 176, 1, 1)]))).toContainEqual({ kind: 'off-grid', id: 'add-A-0' });
    // A floor line holds additions only: f1 at y 100 stays where it is below it.
    const floored: FillRequest = { ...r, options: { ...r.options, floorY: sx(200) } };
    expect(validateFill(floored, ok([add('144x176', 144, 176, 400, 100)], { costCents: 1000 }))).toEqual([{ kind: 'below-floor', id: 'add-A-0' }]);
    expect(validateFill(floored, ok([add('144x176', 144, 176, 400, 200)], { costCents: 1000 }))).toEqual([]);
  });

  it('keeps the gap across spaces, and refuses a frame in no space', () => {
    // A ends at 1000 and B starts at 1016: an addition at A's right edge is 16 from one at B's left edge.
    const two: FillRequest = { ...r, spaces: [space('A', rect(0, 0, 1000, 1000)), space('B', rect(1016, 0, 1000, 1000))] };
    const across = ok([add('144x176', 144, 176, 856), { ...add('144x176', 144, 176, 1016), spaceId: 'B' }], { costCents: 2000 });
    expect(validateFill(two, across)).toContainEqual({ kind: 'item-gap', a: 'add-A-0', b: 'add-B-1', separation: sx(16) });
    const noSummary = ok([], { spaces: [{ id: 'A', variants: { index: 0, count: 1 }, coverage: 0, mustUse: [] }] });
    expect(validateFill(r, noSummary)).toContainEqual({ kind: 'missing', id: 'f1' });
    const nowhere = ok([{ ...add('144x176', 144, 176), spaceId: 'Z' }], { costCents: 1000 });
    expect(validateFill(r, nowhere)).toContainEqual({ kind: 'unknown', id: 'add-Z-0' });
  });

  it('turns a size only when it may turn, caps the additions, and recomputes the cost', () => {
    const turnable: FillRequest = { ...r, menu: [m(144, 176, 1000, { turnable: true })] };
    expect(validateFill(turnable, ok([add('144x176', 176, 144)], { costCents: 1000 }))).toEqual([]);
    expect(validateFill(r, ok([add('144x176', 176, 144)], { costCents: 1000 }))).toContainEqual({ kind: 'not-on-menu', id: 'add-A-0' });
    const capped: FillRequest = { ...r, options: { ...r.options, maxAdditions: 1 } };
    const two = [add('144x176', 144, 176, 400), add('144x176', 144, 176, 600)];
    expect(validateFill(capped, ok(two, { costCents: 2000 }))).toContainEqual({ kind: 'too-many', count: 2 });
    expect(validateFill(r, ok([add('144x176', 144, 176)], { costCents: 999 }))).toContainEqual({ kind: 'cost-mismatch', costCents: 1000, reported: 999 });
  });
});
