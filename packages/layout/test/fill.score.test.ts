import { describe, expect, it } from 'vitest';
import { compositionParts, fillScore, measureFill } from '../src';
import { ctx, fb, menuWith } from './fill.helpers';

// Space rect(0, 0, 1000, 1000), no obstacles, anchorY 928.
describe('measureFill', () => {
  it('measures coverage, preference, cost and offers', () => {
    expect(measureFill([fb(0, 0, 400, 400)], ctx({ style: 'mosaic' })).coverage).toBeCloseTo(160000 / 800000, 12);
    expect(measureFill([fb(0, 0, 160, 200, { added: true })], ctx({ preference: 'larger' })).preference).toBe(0.1);
    expect(measureFill([], ctx({ budgetCents: 10000, costCents: 2500 })).cost).toBe(0.75);
    expect(measureFill([fb(0, 0, 144, 176, { added: true, sizeId: '144x176' })], ctx({ menu: menuWith('144x176', { offers: 2 }) })).offers).toBe(0.5);
  });

  it('a large frame centred under the low line (640) costs `low`; a small one does not', () => {
    expect(compositionParts([fb(0, 100, 400, 400)], ctx({})).low).toBe(0);
    expect(compositionParts([fb(0, 100, 160, 200)], ctx({})).low).toBe(1);
  });
});

describe('fillScore', () => {
  it('is the weighted sum of the terms', () => {
    expect(fillScore({ coverage: 1, gapEven: 1, composition: 1, lines: 1, preference: 1, cost: 1, offers: 1 }, 'mosaic')).toBe(28);
  });
});
