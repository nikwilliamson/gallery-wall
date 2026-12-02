/**
 * What an auto-distribute run reports, and how to say it in plain words. Pure: the panel
 * shows these strings as they are, and the tests pin the wording. Lengths are in the doc's
 * display unit.
 */
import type { LayoutWarning } from '@salon/layout';
import { formatDocLength } from './display';
import type { LayoutScope, RowAlign } from './toLayoutRequest';
import type { GroupId, LayoutMode, Sx, UnitSystem } from './types';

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
  /**
   * The gap the run actually used: the gap asked for, rounded up to the grid the engine
   * places on (pieces land on 1/8"), or the smallest gap between two arranged pieces when
   * that came out smaller (pieces of an odd size).
   */
  readonly gap: Sx;
  /** The gap that was asked for, when it was off the grid and so was rounded up to `gap`. */
  readonly roundedFrom?: Sx;
  /** The wall's minimum gap at the time, which the collision warnings go by. */
  readonly minGap: Sx;
  readonly centerlineHeight: Sx;
  readonly warnings: readonly LayoutWarning[];
  /** Salon, when the engine says: this is layout `index` (0 = best) of `count` different ones for these pieces. */
  readonly variants?: { readonly index: number; readonly count: number };
  /** A group run: the group whose members were arranged. Left out for a run on the wall. */
  readonly groupId?: GroupId;
  /**
   * What the run was on: the kind of scope and, within that kind, which thing (`layoutScopeKey`:
   * nothing for the wall, the ids arranged for a selection, a group's or a shelf's id). The
   * panel shows a result's layout count only beside the scope it belongs to.
   */
  readonly scope: { readonly kind: LayoutScope['kind']; readonly key: string };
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
  /** A run of one piece: its name, so the message can say which piece does not fit. */
  readonly pieceLabel?: string;
  /**
   * `blocked` only: what stands in the space the pieces were to go in. Wall features (doors,
   * windows, fixtures), pieces that are staying where they are (locked, or not in the
   * selection), or both. Left out: not known, and the message names both.
   */
  readonly blockers?: 'features' | 'pieces' | 'both';
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Arrange 12 pieces: Grid", or "Arrange Group 1: Row" for a group run: the undo step's label. */
export function layoutCommitLabel(pieces: number, mode: LayoutMode, groupName?: string): string {
  return `Arrange ${groupName ?? count(pieces, 'piece', 'pieces')}: ${LAYOUT_MODE_NAMES[mode]}`;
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
    case 'symmetric-fallback': {
      // The engine's detail is the reason, as a sentence: "3 pieces have no matching partner."
      const why = warning.detail.trim();
      if (why === '') return "Couldn't make a mirrored layout. Arranged as Salon instead.";
      const reason = `${why.charAt(0).toLowerCase()}${why.slice(1)}${/[.!?]$/.test(why) ? '' : '.'}`;
      return `Couldn't make a mirrored layout: ${reason} Arranged as Salon instead.`;
    }
  }
}

/**
 * A successful run, one sentence per line: how many pieces were arranged, each engine
 * warning, how many locked pieces stayed put, and a note when the gap used is under the
 * wall's minimum (the pieces are then marked as too close, which is true to the wall's rules).
 */
export function describeSummary(summary: LayoutSummary, unit: UnitSystem): string[] {
  const lines = [`Arranged ${count(summary.pieces, 'piece', 'pieces')}.`];
  if (summary.roundedFrom !== undefined && summary.roundedFrom !== summary.gap) {
    lines.push(`Used a ${formatDocLength(summary.gap, unit)} gap (rounded up from ${formatDocLength(summary.roundedFrom, unit)}).`);
  }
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
  /**
   * A group run that did not fit the group's own box: the label of the button that runs
   * the same members again with the whole layout area to go in (A-15). Null otherwise.
   */
  readonly wallAction: string | null;
}

export const ARRANGE_WITHIN_WALL = 'Arrange within the whole wall instead';

/**
 * A fit failure in plain words. It never suggests a bigger layout area: there is none to
 * grow. A group run that was held to the group's own box says so, and offers the whole wall.
 */
export function describeFailure(failure: LayoutFitFailure, unit: UnitSystem): FailureMessage {
  const one = failure.pieces === 1;
  const these = one ? 'This piece' : 'These pieces';
  const gapAction = failure.gapThatFits === null ? null : `Use a ${formatDocLength(failure.gapThatFits, unit)} gap`;
  const inBox = failure.scope.kind === 'group' && failure.scope.within !== 'wall';
  const wallAction = inBox ? ARRANGE_WITHIN_WALL : null;
  // What stands in the way, named for what it is. On the whole wall the pieces staying put are the locked ones.
  const staying = failure.scope.kind === 'wall' ? 'locked pieces' : 'the pieces staying put';
  const inTheWay =
    failure.blockers === 'features' ? 'wall features' : failure.blockers === 'pieces' ? staying : failure.blockers === 'both' ? `wall features and ${staying}` : 'wall features or locked pieces';
  if (failure.reason === 'blocked') {
    if (inBox) {
      return {
        text: 'The group’s pieces would fit its box if it were empty, but what else is there leaves too little clear space.',
        advice: 'Arrange them within the whole wall, or move the group somewhere clearer.',
        gapAction,
        wallAction,
      };
    }
    // What to do depends on what is in the way: locked pieces can be unlocked or moved, the wall's own features cannot.
    const fewer = one ? 'place it by hand' : 'select fewer pieces';
    const advice =
      gapAction !== null
        ? `Use a smaller gap, or ${fewer}.`
        : failure.blockers === 'pieces'
          ? failure.scope.kind === 'wall'
            ? `Unlock or move the locked pieces, or ${fewer}.`
            : `Move the pieces that are staying put, or ${fewer}.`
          : one
            ? 'Clear some space for it, or place it by hand.'
            : 'Select fewer pieces, or lock some in place and arrange the rest.';
    return {
      text: `${one ? 'It’d' : 'They’d'} fit an empty wall, but ${inTheWay} leave too little clear space.`,
      advice,
      gapAction,
      wallAction,
    };
  }
  // Only the dimensions that are actually short: never "0" more width".
  const short = [
    failure.overflowW > 0 ? `${formatDocLength(failure.overflowW, unit)} more width` : null,
    failure.overflowH > 0 ? `${formatDocLength(failure.overflowH, unit)} more height` : null,
  ].filter((part): part is string => part !== null);
  const more = short.length === 0 ? 'more room' : short.join(' and ');
  // One piece that does not fit an empty wall is simply too big for it: there are no fewer pieces to select.
  if (one && !inBox) {
    return {
      text: `${failure.pieceLabel ?? 'This piece'} is larger than the wall.`,
      advice: `It needs ${more} inside the wall’s margins. Make it smaller, or change the wall’s size in Edit wall.`,
      gapAction: null,
      wallAction,
    };
  }
  const need = one ? 'needs' : 'need';
  const text = `${these} ${need} ${more} ${atGap(failure.gaps, unit)}`;
  if (inBox) {
    return {
      text: `${text} than the group’s box has.`,
      advice: gapAction === null ? 'Arrange them within the whole wall, or try another layout.' : 'Arrange them within the whole wall, or use a smaller gap.',
      gapAction,
      wallAction,
    };
  }
  return {
    text: `${text}.`,
    advice: gapAction === null ? 'Select fewer pieces, or try another layout.' : 'Use a smaller gap, or select fewer pieces.',
    gapAction,
    wallAction,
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

/**
 * Which of its mirrored layouts a Symmetric run showed. "Layout 2 of 3" when the engine has said
 * how many there are; from the seed alone, "Layout 2". (When the pieces could not be mirrored the
 * count is Salon's, whose layouts the run then steps through.)
 */
export function describeSymmetricSeed(seed: number, variants?: { readonly index: number; readonly count: number }): string {
  if (variants !== undefined && variants.count > 0) return `Layout ${variants.index + 1} of ${variants.count}`;
  return `Layout ${Math.max(0, seed) + 1}`;
}

export const SHUFFLE_ONE_LAYOUT = 'These pieces have one mirrored layout, so there is nothing to shuffle.';

/**
 * Whether Shuffle has another layout to show after a run of `mode`, and if not, why. Salon always
 * has; Symmetric has unless the engine said there is only one; Grid and Row have one result each.
 * `never` is what to say when nothing has been arranged yet.
 */
export function shuffleBlockedReason(
  mode: LayoutMode | null,
  variants: { readonly index: number; readonly count: number } | undefined,
  never: string,
): string | null {
  if (mode === null) return never;
  if (mode === 'salon') return null;
  if (mode === 'symmetric') return variants !== undefined && variants.count <= 1 ? SHUFFLE_ONE_LAYOUT : null;
  return 'Grid and Row have one result. Shuffle is for Salon and Symmetric.';
}

/** What the Shuffle button and the hint beside it say for one scope. */
export interface ShuffleHints {
  /** The mode this scope was last arranged with, which its button is marked with. Null: none that is known. */
  readonly lastMode: LayoutMode | null;
  /** The mode Shuffle runs. */
  readonly shuffleMode: LayoutMode;
  /** Why Shuffle is unavailable, or null when it has another layout to show. */
  readonly shuffleBlocked: string | null;
  /** "Layout 3 of 7", or null when there is no count to give. */
  readonly layoutHint: string | null;
}

/**
 * Shuffle and its hint, for the scope the panel is on (G7).
 *
 * `shown` is the result on show WHEN it came from a run on this same scope (same kind, same
 * thing) and the wall has not changed since; null otherwise. With one, everything is read
 * off it: its mode, and "Layout N of M" from the engine's own count. Without one there is
 * no count to give, so there is no layout hint at all: after an undo, or a reload, the panel
 * does not guess ("of up to 16"). What is left then is the mode that was stored, which
 * still says whether Shuffle has anything to follow on from: the wall's for a wall run, a
 * group's for a group run. A selection run stores nothing (it is a one-off), so for a
 * selection nothing is known until it has been arranged.
 */
export function shuffleHints(
  scopeKind: 'wall' | 'selection' | 'group',
  stored: { readonly lastMode: LayoutMode | null; readonly seed: number } | null,
  shown: Pick<LayoutSummary, 'mode' | 'seed' | 'variants'> | null,
  never: string,
): ShuffleHints {
  const lastMode = shown !== null ? shown.mode : scopeKind === 'selection' ? null : (stored?.lastMode ?? null);
  const variants = shown?.variants;
  const counted = variants !== undefined && variants.count > 0;
  const layoutHint =
    shown === null
      ? null
      : shown.mode === 'salon'
        ? counted
          ? describeSalonSeed(shown.seed, variants)
          : null
        : shown.mode === 'symmetric'
          ? describeSymmetricSeed(shown.seed, variants)
          : null;
  return {
    lastMode,
    shuffleMode: lastMode === 'symmetric' ? 'symmetric' : 'salon',
    shuffleBlocked: shuffleBlockedReason(lastMode, variants, never),
    layoutHint,
  };
}

/** The result on show, if it is a fresh one from a run on exactly this scope. */
export function shownFor(
  layout: { readonly status: string; readonly summary?: LayoutSummary; readonly revision?: number },
  revision: number,
  scope: { readonly kind: LayoutScope['kind']; readonly key: string },
): LayoutSummary | null {
  if (layout.status !== 'done' || layout.summary === undefined || layout.revision !== revision) return null;
  const { summary } = layout;
  return summary.scope.kind === scope.kind && summary.scope.key === scope.key ? summary : null;
}

/** An engine or worker error, as shown. The engine's own sentence is kept; it is already plain. */
export function describeEngineError(mode: LayoutMode, error: string): string {
  return `${LAYOUT_MODE_NAMES[mode]} couldn’t run: ${error}`;
}
