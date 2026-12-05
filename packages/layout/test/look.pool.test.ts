import { describe, expect, it } from 'vitest';
import { walkPool } from '../src/look/pool';

describe('walkPool', () => {
  it('walks the best first, then the most-moved of the next four', () => {
    expect(walkPool([10, 9, 8, 7, 6], (a, b) => Math.abs(a - b))).toEqual([10, 6, 9, 7, 8]);
  });
});
