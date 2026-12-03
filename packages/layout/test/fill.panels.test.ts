import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { choosePanels } from '../src/fill/panels';
import { obstacle } from './fill.helpers';

// A 100" x 50" space with a door (18 3/4" x 37 1/2") 25" from the left, kept 2" clear.
const door = obstacle('door', rect(400, 0, 300, 600), 32);

describe('choosePanels', () => {
  it('takes the largest clear region, then the largest left once it is a gap away, down to the shortest side allowed', () => {
    expect(choosePanels(rect(0, 0, 1600, 800), [door], 160, 32)).toEqual([rect(732, 0, 868, 800), rect(0, 0, 368, 800), rect(400, 632, 300, 168)]);
    expect(choosePanels(rect(0, 0, 1600, 800), [door], 200, 32)).toHaveLength(2);
  });
});
