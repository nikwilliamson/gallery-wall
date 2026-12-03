import { sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { MenuSize } from '../src';
import { closeStack, commonLength, layoutStack, reachable, sideOptions } from '../src/fill/bands';

/** A menu size `w` x `h`, turnable or not (fill.helpers' `m` takes a price third). */
const m = (w: number, h: number, turnable: boolean): MenuSize => ({ id: `${w}x${h}`, w: sx(w), h: sx(h), offers: 1, priceCents: null, turnable });

describe('sideOptions', () => {
  it('lists the other side of every size with that side, turning only turnable sizes', () => {
    const menu = [m(144, 176, true), m(176, 224, true), m(144, 144, false)];
    expect(sideOptions(menu, 176)).toEqual([144, 224]);
    expect(sideOptions(menu, 144)).toEqual([144, 176]);
    // A row reads heights: 144x176 as listed is 176 tall; turned only if it may turn.
    expect(sideOptions([m(144, 176, false)], 176, 'height')).toEqual([144]);
    expect(sideOptions([m(144, 176, false)], 144, 'height')).toEqual([]);
  });
});

describe('stacks', () => {
  it('reaches the lengths a stack of cells and gaps can measure', () => {
    const r = reachable([160, 200], 32, 1000);
    expect([160, 200, 352, 392, 432].every((L) => r[L] === 1)).toBe(true);
    expect(r[300]).toBe(0);
  });

  it('closes a stack within the stretch, or not at all', () => {
    expect(closeStack([160, 200], 32, 400, 6, (o) => o[0]!)).toBeNull();
    expect(closeStack([160, 200], 32, 394, 6, (o) => o[0]!)).toMatchObject({ length: 392 });
    expect([...closeStack([160, 200], 32, 394, 6, (o) => o[0]!)!.cells].sort((a, b) => a - b)).toEqual([160, 200]);
    // A single cell closes only exactly; more cells may stretch more gaps.
    expect(closeStack([200], 32, 203, 6, (o) => o[0]!)).toBeNull();
    expect(closeStack([160], 32, 556, 6, (o) => o[0]!)).toEqual({ cells: [160, 160, 160], length: 544 });
  });

  it('finds the longest length every column can close', () => {
    expect(commonLength([[160, 200], [160]], 32, 400, 6)).toBe(358);
    expect(commonLength([[160], [200]], 32, 300, 6)).toBeNull();
  });

  it('spreads the extra over the gaps on the quantum grid', () => {
    expect(layoutStack([160, 200], 0, 394, 32, 2)).toEqual([0, 194]);
    expect(layoutStack([161, 200], 0, 396, 32, 2)).toEqual([0, 196]);
    expect(layoutStack([200], 0, 200, 32, 2)).toEqual([0]);
    // An odd cell with no extra cannot put the next start on the grid inside the length.
    expect(layoutStack([161, 200], 0, 393, 32, 2)).toEqual([]);
  });
});
