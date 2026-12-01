/**
 * What an auto-distribute run reports, and how to say it in plain words. Pure: the panel
 * shows these strings as they are, and the tests pin the wording. Lengths are in the doc's
 * display unit.
 */
import type { LayoutWarning } from '@salon/layout';
import { formatDocLength } from './display';
import type { LayoutScope, RowAlign } from './toLayoutRequest';
import type { LayoutMode, Sx, UnitSystem } from './types';

export const LAYOUT_MODE_NAMES: Record<LayoutMode, string> = {
  grid: 'Grid',
  row: 'Row',
  salon: 'Salon',
  symmetric: 'Symmetric',
};

/** Salon keeps a ranked pool of this many layouts at most; Shuffle walks down it (docs/spikes/S1b-salon.md). */
export const SALON_POOL_SIZE = 16;

/** The gaps and alignment one run was made with. */
export interface LayoutGaps {
  readonly gap: Sx;
  /** Grid only: set when the run used different gaps across and up. */
  readonly gapX?: Sx;
  readonly gapY?: Sx;
  readonly rowAlign?: RowAlign;
}

/** A run that arranged its pieces. */
export interface LayoutSummary {
  readonly mode: LayoutMode;
  readonly seed: number;
  /** Pieces arranged. */
  readonly pieces: number;
  /** Locked pieces in scope, which stayed where they were. */
  readonly lockedLeft: number;
  /** The smallest gap between two arranged pieces. */
  readonly gap: Sx;
  /** The wall's minimum gap at the time, which the collision warnings go by. */
  readonly minGap: Sx;
  readonly centerlineHeight: Sx;
  readonly warnings: readonly LayoutWarning[];
  /** Salon, when the engine says: this is layout `index` (0 = best) of `count` different ones for these pieces. */
  readonly variants?: { readonly index: number; readonly count: number };
}

/** A run whose pieces did not fit. Nothing was moved. */
export interface LayoutFitFailure {
  readonly mode: LayoutMode;
  readonly scope: LayoutScope;
  readonly gaps: LayoutGaps;
  readonly pieces: number;
  readonly reason: 'overflow' | 'blocked';
  readonly overflowW: Sx;
  readonly overflowH: Sx;
  /** The largest gap at which the same pieces fit, if there is one. */
  readonly gapThatFits: Sx | null;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Arrange 12 pieces: Grid": the undo step's label. */
export function layoutCommitLabel(pieces: number, mode: LayoutMode): string {
  return `Arrange ${count(pieces, 'piece', 'pieces')}: ${LAYOUT_MODE_NAMES[mode]}`;
}

/** One engine warning in plain words. */
export function describeWarning(warning: LayoutWarning, summary: Pick<LayoutSummary, 'centerlineHeight'>, unit: UnitSystem): string {
  switch (warning.code) {
    case 'cells-skipped': {
      // The engine's detail starts with how many cells it skipped.
      const n = Number(/^\d+/.exec(warning.detail)?.[0] ?? NaN);
      return Number.isFinite(n)
        ? `Skipped ${count(n, 'grid position', 'grid positions')} blocked by fixtures.`
        : 'Skipped grid positions blocked by fixtures.';
    }
    case 'off-centerline':
      return `Couldn't center on ${formatDocLength(summary.centerlineHeight, unit)}; moved to fit.`;
    case 'symmetric-fallback':
      return 'The pieces don’t pair up, so they were arranged as a Salon layout.';
  }
}

/**
 * A successful run, one sentence per line: how many pieces were arranged, each engine
 * warning, how many locked pieces stayed put, and a note when the gap used is under the
 * wall's minimum (the pieces are then marked as too close, which is true to the wall's rules).
 */
export function describeSummary(summary: LayoutSummary, unit: UnitSystem): string[] {
  const lines = [`Arranged ${count(summary.pieces, 'piece', 'pieces')}.`];
  for (const warning of summary.warnings) lines.push(describeWarning(warning, summary, unit));
  if (summary.lockedLeft > 0) lines.push(`${count(summary.lockedLeft, 'locked piece', 'locked pieces')} stayed put.`);
  if (summary.gap < summary.minGap) {
    lines.push(
      `This gap is under the wall’s minimum of ${formatDocLength(summary.minGap, unit)}, so the pieces are marked as too close. Lower the minimum gap in the wall settings to clear the marks.`,
    );
  }
  return lines;
}

/** "at a 2" gap", or both gaps when a grid has two. */
function atGap(gaps: LayoutGaps, unit: UnitSystem): string {
  if (gaps.gapX !== undefined && gaps.gapY !== undefined && gaps.gapX !== gaps.gapY) {
    return `at gaps of ${formatDocLength(gaps.gapX, unit)} across and ${formatDocLength(gaps.gapY, unit)} up`;
  }
  return `at a ${formatDocLength(gaps.gapX ?? gaps.gap, unit)} gap`;
}

export interface FailureMessage {
  /** What went wrong. */
  readonly text: string;
  /** What to do about it. */
  readonly advice: string;
  /** The label of the button that re-runs with the gap that fits, when there is one. */
  readonly gapAction: string | null;
}

/** A fit failure in plain words. It never suggests a bigger layout area: there is none to grow. */
export function describeFailure(failure: LayoutFitFailure, unit: UnitSystem): FailureMessage {
  const these = failure.pieces === 1 ? 'This piece' : 'These pieces';
  const gapAction = failure.gapThatFits === null ? null : `Use a ${formatDocLength(failure.gapThatFits, unit)} gap`;
  if (failure.reason === 'blocked') {
    return {
      text:
        failure.pieces === 1
          ? 'It’d fit an empty wall, but fixtures leave too little clear space.'
          : 'They’d fit an empty wall, but fixtures leave too little clear space.',
      advice: 'Select fewer pieces, or lock some in place and arrange the rest.',
      gapAction,
    };
  }
  const need = failure.pieces === 1 ? 'needs' : 'need';
  return {
    text: `${these} ${need} ${formatDocLength(failure.overflowW, unit)} more width and ${formatDocLength(failure.overflowH, unit)} more height ${atGap(failure.gaps, unit)}.`,
    advice: gapAction === null ? 'Select fewer pieces, or try another layout.' : 'Use a smaller gap, or select fewer pieces.',
    gapAction,
  };
}

/**
 * Where a Salon layout sits in the ranked pool. "Layout 3 of 11" when the engine has said
 * how many different layouts these pieces have; from the seed alone, "Layout 3 of up to 16".
 */
export function describeSalonSeed(seed: number, variants?: { readonly index: number; readonly count: number }): string {
  if (variants !== undefined && variants.count > 0) return `Layout ${variants.index + 1} of ${variants.count}`;
  const index = ((seed % SALON_POOL_SIZE) + SALON_POOL_SIZE) % SALON_POOL_SIZE;
  return `Layout ${index + 1} of up to ${SALON_POOL_SIZE}`;
}

/** An engine or worker error, as shown. The engine's own sentence is kept; it is already plain. */
export function describeEngineError(mode: LayoutMode, error: string): string {
  if (/arrives in v1|not implemented/i.test(error)) return `${LAYOUT_MODE_NAMES[mode]} isn’t available yet: ${error}.`;
  return `${LAYOUT_MODE_NAMES[mode]} couldn’t run: ${error}`;
}
