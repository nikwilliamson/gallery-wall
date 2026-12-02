import { describe, expect, it } from 'vitest';
import { isRowKey, rowAfterRemoval, rowKeyTarget } from './rowKeys';

describe('rowKeyTarget', () => {
  it('moves up and down a row at a time from a row that is not selected', () => {
    expect(rowKeyTarget('ArrowDown', 0, 5, false)).toBe(1);
    expect(rowKeyTarget('ArrowUp', 3, 5, false)).toBe(2);
  });

  it('stops at the ends', () => {
    expect(rowKeyTarget('ArrowUp', 0, 5, false)).toBeNull();
    expect(rowKeyTarget('ArrowDown', 4, 5, false)).toBeNull();
  });

  it('leaves the arrows to the wall when the row is selected: they nudge the piece', () => {
    expect(rowKeyTarget('ArrowUp', 2, 5, true)).toBeNull();
    expect(rowKeyTarget('ArrowDown', 2, 5, true)).toBeNull();
  });

  it('Home and End go to the first and last row, selected or not', () => {
    expect(rowKeyTarget('Home', 3, 5, false)).toBe(0);
    expect(rowKeyTarget('End', 1, 5, true)).toBe(4);
    expect(rowKeyTarget('Home', 0, 5, false)).toBeNull();
    expect(rowKeyTarget('End', 4, 5, true)).toBeNull();
  });

  it('does nothing without rows or from a row that is not in the list', () => {
    expect(rowKeyTarget('ArrowDown', 0, 0, false)).toBeNull();
    expect(rowKeyTarget('ArrowDown', -1, 5, false)).toBeNull();
    expect(rowKeyTarget('End', 9, 5, false)).toBeNull();
  });

  it('knows its keys', () => {
    expect(isRowKey('ArrowUp')).toBe(true);
    expect(isRowKey('End')).toBe(true);
    expect(isRowKey('ArrowLeft')).toBe(false);
    expect(isRowKey('Enter')).toBe(false);
  });
});

describe('rowAfterRemoval', () => {
  it('is the row that took the place of the one removed, or the last', () => {
    expect(rowAfterRemoval(2, 4)).toBe(2);
    expect(rowAfterRemoval(4, 4)).toBe(3);
    expect(rowAfterRemoval(0, 1)).toBe(0);
    expect(rowAfterRemoval(0, 0)).toBeNull();
  });
});
