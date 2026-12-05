/**
 * What an auto-distribute run reports, and how to say it in plain words. Pure: the panel
 * shows these strings as they are, and the tests pin the wording. Lengths are in the doc's
 * display unit.
 */
import type { LayoutWarning } from '@salon/layout';
import { formatDocLength } from './display';
import { runMode } from './look';
import { areaCombo, comboCount, comboIndex } from './shuffleCombos';
import type { LayoutScope, RowAlign } from './toLayoutRequest';
import type { AreaId, GroupId, LayoutMode, Sx, UnitSystem } from './types';

export const LAYOUT_MODE_NAMES: Record<LayoutMode, string> = {
  grid: 'Grid',
  row: 'Row',
  salon: 'Salon',
  mixed: 'Mixed',
  organic: 'Organic',
  symmetric: 'Symmetric',
};

/** Salon keeps a ranked pool of this many layouts at most; Shuffle walks down it (docs/spikes/S1b-salon.md). */
export const SALON_POOL_SIZE = 16;

/** A layout area wholly in the band under the ceiling that arranging (and filling) keeps clear. */
export const AREA_ABOVE_CEILING_MARGIN = 'This area is above the ceiling margin. Move it down or make the ceiling margin smaller.';
/** The margins and trim leave nowhere to arrange (or fill). */
export const NO_LAYOUT_AREA = 'The edge margin and trim leave no room on this wall. Make the edge margin smaller in the wall settings.';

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
  /** TVs in scope that were not locked but stayed where they were: arranging never moves a TV. Left out when none. */
  readonly tvsLeft?: number;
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
  /** An area run: the layout area whose pieces were arranged. Left out for a run on the wall. */
  readonly areaId?: AreaId;
  /**
   * A whole-wall run over layout areas: what each got, in `areaOrder`. Then `warnings` is empty
   * (each area's own are here) and `variants` is left out: each area has its own pool.
   */
  readonly areas?: ReadonlyArray<{
    readonly id: AreaId;
    readonly name: string;
    /** The mode this area was arranged in: its own where it has one, else the run's. The summary names it where it is not the run's. */
    readonly mode?: LayoutMode;
    readonly pieces: number;
    readonly warnings: readonly LayoutWarning[];
    readonly variants?: { readonly index: number; readonly count: number };
  }>;
  /** A whole-wall run that left out layout areas because they overlap another layout area. */
  readonly skippedAreas?: boolean;
  /** A whole-wall run that left the layout areas out: a fill packed the wall between and beyond them (`wallRunAreas`). */
  readonly acrossAreas?: boolean;
  /** The run would have climbed the stairs, but the pieces could not all be placed climbing: they hang level, the stairs kept clear. */
  readonly leveled?: boolean;
  /** Every piece came back where it hung: the engine found no other layout it could place them all in, or this one is already up. */
  readonly unchanged?: boolean;
  /** A whole-wall run that left out these layout areas, by name, because they lie wholly above the ceiling margin. */
  readonly skippedAboveCeiling?: readonly string[];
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
  /**
   * The area's name, which the message names: an area run's, or the area a whole-wall run
   * over layout areas could not arrange.
   */
  readonly areaName?: string;
  /** A whole-wall run over layout areas in which this many pieces fit no area at all. */
  readonly tooBigForAnyArea?: number;
  /** A run of one piece: its name, so the message can say which piece does not fit. */
  readonly pieceLabel?: string;
  /**
   * `blocked` only: what stands in the space the pieces were to go in. Wall features (doors,
   * windows, fixtures), pieces that are staying where they are (locked, or not in the
   * selection), or both. Left out: not known, and the message names both.
   */
  readonly blockers?: 'features' | 'pieces' | 'both';
  /** `blocked` only: a keep-clear area reaches into that space too (it is neither a wall feature nor a piece). */
  readonly keepClear?: boolean;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "Area 2", "Area 2 and Area 3", "Area 2, Area 3 and Area 4". */
const listNames = (names: readonly string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`);
const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** "Salon", "Salon and Grid", "Salon, Grid and Row": the modes in the order given. */
export function modeNames(modes: readonly LayoutMode[]): string {
  const names = modes.map((mode) => LAYOUT_MODE_NAMES[mode]);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/**
 * "Arrange 12 pieces: Grid", "Arrange Group 1: Row" for a group run, or "Arrange 6 pieces in
 * Between the doors: Salon" for an area run: the undo step's label. A whole-wall run over
 * layout areas names the modes the areas that got pieces were arranged in (`modes`), which are the
 * run's unless an area has its own: "Arrange 14 pieces: Salon and Grid".
 */
export function layoutCommitLabel(pieces: number, mode: LayoutMode, groupName?: string, areaName?: string, modes?: readonly LayoutMode[]): string {
  const what = groupName ?? (areaName === undefined ? count(pieces, 'piece', 'pieces') : `${count(pieces, 'piece', 'pieces')} in ${areaName}`);
  return `Arrange ${what}: ${modes !== undefined && modes.length > 0 ? modeNames(modes) : LAYOUT_MODE_NAMES[mode]}`;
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
      if (why === '') return "Couldn't make a mirrored layout. Arranged as Organic instead.";
      const reason = `${why.charAt(0).toLowerCase()}${why.slice(1)}${/[.!?]$/.test(why) ? '' : '.'}`;
      return `Couldn't make a mirrored layout: ${reason} Arranged as Organic instead.`;
    }
  }
}

/**
 * A successful run, one sentence per line: how many pieces were arranged, each engine
 * warning, how many locked pieces and TVs stayed put, and a note when the gap used is under the
 * wall's minimum (the pieces are then marked as too close, which is true to the wall's rules).
 */
export function describeSummary(summary: LayoutSummary, unit: UnitSystem): string[] {
  const lines = [`Arranged ${count(summary.pieces, 'piece', 'pieces')}.`];
  if (summary.roundedFrom !== undefined && summary.roundedFrom !== summary.gap) {
    lines.push(`Used a ${formatDocLength(summary.gap, unit)} gap (rounded up from ${formatDocLength(summary.roundedFrom, unit)}).`);
  }
  // Over layout areas: where the pieces went (an area with none is left out), then each area's own warnings under its name.
  const placed = (summary.areas ?? []).filter((area) => area.pieces > 0);
  // An area that was arranged in a mode other than the run's says which.
  const where = (area: (typeof placed)[number]): string => `${area.pieces} in ${area.name}${area.mode !== undefined && area.mode !== summary.mode ? ` (${LAYOUT_MODE_NAMES[area.mode]})` : ''}`;
  if (placed.length > 0) lines.push(`${placed.map(where).join(', ')}.`);
  for (const area of summary.areas ?? []) {
    for (const warning of area.warnings) lines.push(`${area.name}: ${describeWarning(warning, summary, unit)}`);
  }
  for (const warning of summary.warnings) lines.push(describeWarning(warning, summary, unit));
  if (summary.acrossAreas === true) lines.push('Arranged across the whole wall, as the fill hung it.');
  if (summary.leveled === true) lines.push('Too many pieces to climb with the stairs, so they hang level, clear of the stairs.');
  if (summary.unchanged === true) {
    lines.push(
      (summary.variants?.count ?? 1) > 1
        ? 'Nothing moved: this layout is already on the wall. Shuffle for another.'
        : 'Nothing moved: the pieces fill the wall too closely to hang any other way. Take a piece off or narrow the gap, then try again.',
    );
  }
  if (summary.skippedAreas === true) lines.push('Overlapping areas were skipped.');
  const above = summary.skippedAboveCeiling ?? [];
  if (above.length > 0) lines.push(`Skipped ${listNames(above)}: ${above.length === 1 ? 'it is' : 'they are'} above the ceiling margin.`);
  if (summary.lockedLeft > 0) lines.push(`${count(summary.lockedLeft, 'locked piece', 'locked pieces')} stayed put.`);
  // Arranging never moves a TV, locked or not: one that is not locked is told apart from the locked pieces.
  if (summary.tvsLeft !== undefined && summary.tvsLeft > 0) lines.push(`${count(summary.tvsLeft, 'TV', 'TVs')} stayed put.`);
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
 * An area run names the area and offers no wall retry: the pieces belong to that area.
 */
export function describeFailure(failure: LayoutFitFailure, unit: UnitSystem): FailureMessage {
  const one = failure.pieces === 1;
  const these = one ? 'This piece' : 'These pieces';
  const gapAction = failure.gapThatFits === null ? null : `Use a ${formatDocLength(failure.gapThatFits, unit)} gap`;
  const inBox = failure.scope.kind === 'group' && failure.scope.within !== 'wall';
  const wallAction = inBox ? ARRANGE_WITHIN_WALL : null;
  // What stands in the way, named for what it is. On the whole wall the pieces staying put are the locked ones.
  const staying = failure.scope.kind === 'wall' ? 'locked pieces' : 'the pieces staying put';
  const named =
    failure.blockers === 'features' ? 'wall features' : failure.blockers === 'pieces' ? staying : failure.blockers === 'both' ? `wall features and ${staying}` : null;
  const inTheWay =
    failure.keepClear === true
      ? named === null
        ? 'keep-clear areas'
        : failure.blockers === 'both'
          ? `wall features, keep-clear areas and ${staying}`
          : `${named} and keep-clear areas`
      : (named ?? 'wall features or locked pieces');
  // Only the dimensions that are actually short: never "0" more width".
  const short = [
    failure.overflowW > 0 ? `${formatDocLength(failure.overflowW, unit)} more width` : null,
    failure.overflowH > 0 ? `${formatDocLength(failure.overflowH, unit)} more height` : null,
  ].filter((part): part is string => part !== null);
  const more = short.length === 0 ? 'more room' : short.join(' and ');
  const area = failure.scope.kind === 'area' ? (failure.areaName ?? 'this area') : (failure.areaName ?? null);
  if (failure.tooBigForAnyArea !== undefined) {
    const n = failure.tooBigForAnyArea;
    return {
      text: `${count(n, 'piece', 'pieces')} ${n === 1 ? 'is' : 'are'} too big for any layout area.`,
      advice: 'Enlarge an area, or remove the areas to arrange across the whole wall.',
      gapAction: null,
      wallAction: null,
    };
  }
  if (area !== null) {
    // A whole-wall run chose the pieces for this area itself, so there is no moving them by hand.
    const elsewhere = failure.scope.kind === 'area' ? 'move some pieces to another area' : 'select fewer pieces';
    if (failure.reason === 'blocked') {
      return {
        text: `${one ? 'It’d' : 'They’d'} fit ${area} if it were empty, but what else is there leaves too little clear space.`,
        advice: gapAction === null ? `${capital(elsewhere)}, or enlarge the area.` : `Use a smaller gap, ${elsewhere}, or enlarge the area.`,
        gapAction,
        wallAction: null,
      };
    }
    return {
      text: `${these} ${one ? 'needs' : 'need'} ${more} ${atGap(failure.gaps, unit)} than ${area} has.`,
      advice: gapAction === null ? `${capital(elsewhere)}, or enlarge the area.` : `Use a smaller gap, ${elsewhere}, or enlarge the area.`,
      gapAction,
      wallAction: null,
    };
  }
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
  // One piece that does not fit an empty wall is simply too big for it: there are no fewer pieces to select.
  if (one && !inBox) {
    return {
      text: `${failure.pieceLabel ?? 'This piece'} is larger than the wall.`,
      advice: `It needs ${more} inside the wall’s margins. Make it smaller, or change the wall’s size under Room basics.`,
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

/** What the hint beside Shuffle says after a whole-wall run over layout areas: there is no single "Layout N of M" then. */
export const SHUFFLE_STEPS_AREAS = 'Shuffle steps each area to its next layout.';

/** Why Shuffle is off when the pieces have only one layout in `mode`: "These pieces have one layout in Grid." */
export function shuffleOneLayout(mode: LayoutMode): string {
  return `These pieces have one layout in ${LAYOUT_MODE_NAMES[runMode(mode)]}.`;
}

/**
 * Whether Shuffle has another layout to show after a run of `mode`, and if not, why. Every mode
 * has a pool; Shuffle is off only when the engine said it holds one layout. Not knowing the count
 * (after a reload) leaves Shuffle on, and the engine wraps the seed. `never` is what to say when
 * nothing has been arranged yet.
 */
export function shuffleBlockedReason(
  mode: LayoutMode | null,
  variants: { readonly index: number; readonly count: number } | undefined,
  never: string,
): string | null {
  if (mode === null) return never;
  return variants !== undefined && variants.count === 1 ? shuffleOneLayout(mode) : null;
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
 * group's or an area's for its own run. A selection run stores nothing (it is a one-off), so
 * for a selection nothing is known until it has been arranged.
 *
 * `overAreas`: the wall scope, on a wall with layout areas, where a run arranges each area
 * from its own pool. There is no one "Layout N of M" then: the hint says Shuffle steps each
 * area (`SHUFFLE_STEPS_AREAS`), or "Layout N of M" over the combinations of the areas' layouts when every
 * area's pool is known (`shuffleCombos`) and `combinable` (no two areas close enough to affect each other's pool:
 * `areasCanCombine`), whenever a mode is stored or shown, and
 * the largest pool among the areas that got pieces says whether Shuffle has more to show.
 *
 * `layout`: the mode Shuffle runs, the wall's look (`look.layout`) or an area's or group's own.
 * Left out: the mode last run. Every mode has a pool, so the count is given for any of them.
 */
export function shuffleHints(
  scopeKind: 'wall' | 'selection' | 'group' | 'area',
  stored: { readonly lastMode: LayoutMode | null; readonly seed: number } | null,
  shown: Pick<LayoutSummary, 'mode' | 'seed' | 'variants' | 'areas'> | null,
  never: string,
  overAreas = false,
  combinable = true,
  layout: LayoutMode | null = null,
): ShuffleHints {
  // A stored Salon (an older doc) is followed as Organic.
  const lastMode = runMode(shown !== null ? shown.mode : scopeKind === 'selection' ? null : (stored?.lastMode ?? null));
  const shuffleMode = runMode(layout) ?? lastMode ?? 'organic';
  const pools = (shown?.areas ?? []).flatMap((area) => (area.pieces > 0 && area.variants !== undefined ? [area.variants.count] : []));
  const variants = overAreas ? (pools.length === 0 ? undefined : { index: 0, count: Math.max(...pools) }) : shown?.variants;
  // A pool of one has no count worth giving: the hint keeps "N pieces to arrange", and Shuffle says why it is off.
  const counted = variants !== undefined && variants.count > 1;
  const single = variants !== undefined && variants.count === 1;
  // Over areas Shuffle walks the combinations of the areas' layouts: counted only when every area's pool is known.
  // Not when the areas can affect each other (`areasCanCombine`): then Shuffle steps each area by one.
  const combo = overAreas && combinable && shown?.areas !== undefined ? areaCombo(shown.areas, runMode(shown.mode)) : null;
  const layoutHint = overAreas
    ? lastMode !== null
      ? combo === null
        ? SHUFFLE_STEPS_AREAS
        : comboCount(combo.pools) === 1
          ? null
          : `Layout ${comboIndex(combo.indices, combo.pools) + 1} of ${comboCount(combo.pools)}`
      : null
    : shown === null
      ? null
      : counted
        ? `Layout ${variants.index + 1} of ${variants.count}`
        : shown.mode === 'symmetric' && !single
          ? describeSymmetricSeed(shown.seed, variants)
          : null;
  return {
    lastMode,
    shuffleMode,
    // Shuffle in another layout than the one on show is a first run of that layout: the old pool does not block it.
    shuffleBlocked: lastMode !== null && lastMode !== shuffleMode ? null : shuffleBlockedReason(lastMode, variants, never),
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
