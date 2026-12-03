import { describe, expect, it } from 'vitest';
import { validateFill } from '../src';
import { add, ok, VALIDATE as r } from './fill.helpers';

describe('validateFill', () => {
  it('accepts a fill of menu sizes, on the grid, within the budget and the item cap', () => {
    const okValid = ok([add('144x176', 144, 176)], { costCents: 1000 });
    expect(validateFill(r, okValid)).toEqual([]);
  });

  it('refuses a size off the menu, a cost over the budget and a position off the grid', () => {
    expect(validateFill(r, ok([add('a', 100, 120)]))).toContainEqual({ kind: 'not-on-menu', id: 'add-A-0' });
    expect(validateFill(r, ok([], { costCents: 2001 }))).toContainEqual({ kind: 'over-budget', costCents: 2001 });
    expect(validateFill(r, ok([add('a', 144, 176, 1, 1)]))).toContainEqual({ kind: 'off-grid', id: 'add-A-0' });
  });
});
