/**
 * What Fill the wall says: the summary of a fill that landed, and one plain sentence for each
 * way a fill can fail, so the person knows what to change. Pure; no React.
 */
import type { FillFailure } from '@salon/layout';
import { formatPrice } from './catalog';
import { formatDocSize } from './display';
import { AREA_ABOVE_CEILING_MARGIN, NO_LAYOUT_AREA } from './layoutMessages';
import { MAX_ITEMS } from './limits';
import type { FillRequestProblem, FillScope } from './toFillRequest';
import type { UnitSystem } from './types';

/** What a fill that landed did, for the summary and the Shuffle count. */
export interface FillSummary {
  readonly added: number;
  /** What the matched products cost, in whole cents (the unpriced count nothing). */
  readonly costCents: number;
  /** How many of the added frames have no price. */
  readonly unpriced: number;
  /** How many of the added frames are a finish of a listing shared with other finishes, whose price may differ. */
  readonly shared: number;
  /** Owned frames the fill moved. */
  readonly moved: number;
  /** Frames the fill took off the wall. */
  readonly removed: number;
  readonly variants: { readonly index: number; readonly count: number };
  readonly limitedBy: readonly ('items' | 'budget')[];
  readonly budgetCents: number | null;
  /** The person's "Up to how many frames" when it, not the wall's own limit, held the fill back; else null. */
  readonly frameCap: number | null;
  /** What the fill covered (`fillScopeKey`). */
  readonly scopeKey: string;
  readonly addedIds: readonly string[];
}

/**
 * Where Fill the wall stands. `revision` is the doc store's revision the outcome belongs to: once
 * the doc has changed again, the outcome is about a wall that no longer exists.
 */
export type FillRunState =
  | { readonly status: 'idle' }
  | { readonly status: 'running'; readonly since: number; readonly scopeKey: string }
  | { readonly status: 'done'; readonly revision: number; readonly summary: FillSummary }
  | { readonly status: 'failed'; readonly revision: number; readonly scopeKey: string; readonly message: string; readonly detail?: string };

export const FILL_IDLE: FillRunState = { status: 'idle' };

/** What a fill covers, as one string: `wall`, or the layout area's id. */
export const fillScopeKey = (scope: FillScope): string => (scope.kind === 'wall' ? 'wall' : scope.id);

export const FILL_INVALID = 'The fill came back invalid, so nothing was changed. Please report this.';
/** A fill worked out for a wall that has changed since (an edit, an undo, another wall): it is dropped. */
export const FILL_CHANGED = 'The wall changed while this was being worked out. Fill again.';
/** The catalogue did not load; it is asked for again on the next fill. */
export const FILL_CATALOG_FAILED = 'The frame list did not load, so nothing was filled. Fill again to retry.';
/** The request named an area that is not a layout area (a keep-clear area, or one since deleted). */
export const FILL_NOT_A_LAYOUT_AREA = 'Only a layout area can be filled. Choose a layout area, or fill the whole wall.';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The engine threw, or the worker failed. The error's own words go in the failed state's `detail`, for a details line. */
export const FILL_ERROR = 'The fill could not be worked out, so nothing was changed.';

/** Under a budget, the products matched to the fill came to more than it: cannot happen when the menu was costed in the same family. */
export function fillOverBudgetMessage(totalCents: number, budgetCents: number): string {
  return `The frames for this fill would cost ${formatPrice(totalCents)}, over your ${formatPrice(budgetCents)} budget. Raise the budget or widen the filter in the Library.`;
}

/** The summary's lines, in order, each only when it applies. */
export function describeFillSummary(summary: FillSummary): string[] {
  const { added, costCents, unpriced, shared, moved, removed, variants, limitedBy, budgetCents, frameCap } = summary;
  const lines: string[] = [];
  const frames = plural(added, 'frame', 'frames');
  if (added === 0) lines.push('No frames were added.');
  // A shared listing's price is another finish's, so the total is hedged as the shopping list hedges it.
  else lines.push(unpriced >= added ? `Added ${frames}.` : `Added ${frames}, ${shared > 0 ? 'about ' : ''}${formatPrice(costCents)}.`);
  if (unpriced > 0) lines.push(unpriced === 1 ? '1 of them has no price.' : `${unpriced} of them have no price.`);
  if (moved > 0) lines.push(`${moved} of your frames moved.`);
  if (removed > 0) lines.push(`Removed ${plural(removed, 'frame', 'frames')}.`);
  if (limitedBy.includes('items'))
    lines.push(frameCap !== null ? `More would fit with a higher limit than ${frameCap} frames.` : `Fewer frames were added than would fit: a wall holds at most ${MAX_ITEMS} pieces.`);
  if (budgetCents !== null) lines.push(`Kept under your ${formatPrice(budgetCents)} budget.`);
  if (variants.count > 1) lines.push(`Fill ${variants.index + 1} of ${variants.count}.`);
  return lines;
}

/**
 * The engine's reason a fill could not be made, as one sentence. `filterText` is the picker's
 * filter in words (`describeFilter`), `frameName` the name of the frame `no-room-for-frame` is about.
 */
export function describeFillFailure(
  failure: FillFailure,
  ctx: { readonly filterText: string; readonly unit: UnitSystem; readonly frameName?: string; readonly budgetCents: number | null },
): string {
  switch (failure.reason) {
    case 'no-space':
      return NO_LAYOUT_AREA;
    case 'no-menu':
      return `No frames match the pool you are choosing from (${ctx.filterText}). Widen the filter in the Library.`;
    case 'nothing-fits': {
      const { largestClear: a, smallestSize: b } = failure;
      if (a === undefined || b === undefined) return 'No frame in your pool fits here. Widen the filter in the Library, or make the area bigger.';
      return `No frame in your pool fits here: the largest clear space is ${formatDocSize(a.w, a.h, ctx.unit)}, and the smallest frame is ${formatDocSize(b.w, b.h, ctx.unit)}. Widen the filter in the Library, or make the area bigger.`;
    }
    case 'no-room-for-frame':
      return `${ctx.frameName ?? 'A frame'} is one of your frames, and no layout area has room for it. Move it into an area, make an area bigger, or untick "I already have this".`;
    case 'over-budget':
      return `Nothing fits a ${formatPrice(ctx.budgetCents ?? 0)} budget: the cheapest frame in your pool is ${formatPrice(failure.cheapestCents ?? 0)}. Raise the budget, or widen the filter in the Library.`;
    case 'no-items-left':
      return `This wall already holds ${MAX_ITEMS} pieces, the most a wall can.`;
  }
}

/** Why no fill request could be built, as one sentence. */
export function describeFillProblem(reason: FillRequestProblem['reason']): string {
  switch (reason) {
    case 'area-above-ceiling':
      return AREA_ABOVE_CEILING_MARGIN;
    case 'no-layout-area':
      return NO_LAYOUT_AREA;
    case 'not-a-layout-area':
      return FILL_NOT_A_LAYOUT_AREA;
  }
}
