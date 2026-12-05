import { inches, sx } from '@salon/geometry';
import type { FillFailure } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { describeFillAnswers, describeFillFailure, describeFillProblem, describeFillSummary, type FillSummary } from './fillMessages';
import { DEFAULT_LOOK } from './look';
import { DEFAULT_FILL_ANSWERS } from './toFillRequest';
import { AREA_ABOVE_CEILING_MARGIN, NO_LAYOUT_AREA } from './layoutMessages';

const summary = (over: Partial<FillSummary> = {}): FillSummary => ({
  added: 14,
  canvases: 0,
  mirrors: 0,
  objects: 0,
  costCents: 81200,
  unpriced: 0,
  shared: 0,
  moved: 0,
  removed: 0,
  variants: { index: 0, count: 1 },
  limitedBy: [],
  budgetCents: null,
  scopeKey: 'wall',
  addedIds: [],
  ...over,
});

describe('the fill summary', () => {
  it('says each line only when it applies, in order', () => {
    expect(describeFillSummary(summary())).toEqual(['Added 14 frames, $812.']);
    expect(describeFillSummary(summary({ added: 1, costCents: 5500 }))).toEqual(['Added 1 frame, $55.']);
    expect(describeFillSummary(summary({ added: 3, costCents: 0, unpriced: 3 }))).toEqual(['Added 3 frames.', '3 of them have no price.']);
    expect(
      describeFillSummary(summary({ unpriced: 2, moved: 3, removed: 2, limitedBy: ['items', 'budget'], budgetCents: 80000, variants: { index: 0, count: 9 } })),
    ).toEqual([
      'Added 14 frames, $812.',
      '2 of them have no price.',
      '3 of your frames moved.',
      'Removed 2 frames.',
      'Fewer frames were added than would fit: a wall holds at most 500 pieces.',
      'Kept under your $800 budget.',
      'Fill 1 of 9.',
    ]);
    // Canvases, mirrors and objects are counted with the frames, and the price is the frames'.
    expect(describeFillSummary(summary({ added: 38, canvases: 4, mirrors: 1, objects: 3, costCents: 190000, shared: 1 }))[0]).toBe(
      'Added 38 frames, 4 canvases, 1 mirror and 3 objects, about $1,900 for the frames.',
    );
    expect(describeFillSummary(summary({ shared: 2 }))[0]).toBe('Added 14 frames, about $812.');
    expect(describeFillSummary(summary({ unpriced: 1, moved: 1, removed: 1 })).slice(1)).toEqual(['1 of them has no price.', '1 of your frames moved.', 'Removed 1 frame.']);
  });
});

describe('fill failures', () => {
  const ctx = { filterText: 'black, under $80: 41 products', unit: 'imperial' as const, budgetCents: 30000 };
  const failure = (f: Omit<FillFailure, 'ok'>): FillFailure => ({ ok: false, ...f });

  it('names the cause in one sentence a person can act on', () => {
    expect(describeFillFailure(failure({ reason: 'no-space' }), ctx)).toBe(NO_LAYOUT_AREA);
    expect(describeFillFailure(failure({ reason: 'no-menu' }), ctx)).toBe('No frames match the pool you are choosing from (black, under $80: 41 products). Widen the filter in the Library.');
    expect(
      describeFillFailure(failure({ reason: 'nothing-fits', largestClear: { w: inches(6), h: sx(130) }, smallestSize: { w: inches(8), h: inches(10) } }), ctx),
    ).toBe('No frame in your pool fits here: the largest clear space is 6" × 8 1/8", and the smallest frame is 8" × 10". Widen the filter in the Library, or make the area bigger.');
    expect(describeFillFailure(failure({ reason: 'no-room-for-frame', frameId: 'item1' }), { ...ctx, frameName: 'Frame 3' })).toBe(
      'Frame 3 is one of your frames, and there is no room for it here. Make room for it, or untick "I have this".',
    );
    expect(describeFillFailure(failure({ reason: 'over-budget', cheapestCents: 4250 }), { ...ctx, budgetCents: 4000 })).toBe('Nothing fits a $40 budget: the cheapest frame in your pool is $42.50. Raise the budget, or widen the filter in the Library.');
    expect(describeFillFailure(failure({ reason: 'no-items-left' }), ctx)).toBe('This wall already holds 500 pieces, the most a wall can.');
    expect(describeFillProblem('area-above-ceiling')).toBe(AREA_ABOVE_CEILING_MARGIN);
    expect(describeFillProblem('no-layout-area')).toBe(NO_LAYOUT_AREA);
  });
});

describe('describeFillAnswers', () => {
  it("names the owner's colour families in lower case, the main one first", () => {
    const answers = { ...DEFAULT_FILL_ANSWERS, contents: 'even' as const, canvases: 'none' as const, mirrors: 'none' as const, objects: 'none' as const };
    const look = { ...DEFAULT_LOOK, size: 'larger' as const };
    expect(describeFillAnswers(answers, look, ['Light Wood', 'Gold', 'Natural Fiber'], 'the whole wall')).toBe(
      'Fills the whole wall with mostly larger light wood frames and gold and natural fiber accents, half for photographs and half for artwork.',
    );
    expect(describeFillAnswers(answers, look, [], 'the whole wall')).toMatch(/^Fills the whole wall with mostly larger frames in a colour Salon chooses,/);
  });

  it("takes the size from the wall's look", () => {
    expect(describeFillAnswers(DEFAULT_FILL_ANSWERS, { ...DEFAULT_LOOK, size: 'smaller' }, [], 'Left')).toMatch(/^Fills Left with mostly smaller frames/);
  });
});
