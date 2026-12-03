/**
 * Auto-distribute, as the panel calls it (LAYOUT-7..11, 13). `runAutoLayout` reads the gap
 * and alignment the panel holds in the UI store and runs the layout session; the session
 * (`store/layoutSession.ts`) does the work and is where the rules are tested.
 */
import type { LayoutFitFailure } from '../../doc/layoutMessages';
import { LINE_WEIGHTS, movablePieces, type LayoutScope } from '../../doc/toLayoutRequest';
import type { LayoutMode, Sx, WallDoc } from '../../doc/types';
import type { LayoutSession, RunOptions, RunOutcome } from '../layoutSession';
import type { UiState, UiStore } from '../uiStore';

/** The modes the panel can run. Symmetric arrives in M1.13. */
export type RunnableMode = Exclude<LayoutMode, 'symmetric'>;

/**
 * The options a run of `mode` takes from the panel's settings. "Straight lines" goes with every mode: a whole-wall run
 * hands an area with a mode of its own that mode, which may be Salon, and Symmetric can fall back to Salon.
 */
export function panelOptions(ui: Pick<UiState, 'layoutGap' | 'layoutGridGaps' | 'layoutRowAlign' | 'layoutStraightLines'>, mode: LayoutMode): RunOptions {
  return {
    ...(ui.layoutGap === null ? {} : { gap: ui.layoutGap }),
    ...(mode === 'grid' && ui.layoutGridGaps !== null ? { gapX: ui.layoutGridGaps.x, gapY: ui.layoutGridGaps.y } : {}),
    ...(mode === 'row' ? { rowAlign: ui.layoutRowAlign } : {}),
    lineWeight: LINE_WEIGHTS[ui.layoutStraightLines],
  };
}

/**
 * Runs `mode` over `scope` with the panel's settings. Shuffle shows Salon's next layout.
 * `areaGap` (an area run) is a gap to use and keep as the area's own.
 */
export function runAutoLayout(
  session: LayoutSession,
  ui: UiStore,
  scope: LayoutScope,
  mode: LayoutMode,
  options: { shuffle?: boolean; areaGap?: Sx } = {},
): Promise<RunOutcome> {
  return session.run(scope, mode, {
    ...panelOptions(ui.getState(), mode),
    ...(options.shuffle === true ? { shuffle: true } : {}),
    ...(options.areaGap === undefined ? {} : { areaGap: options.areaGap }),
  });
}

/**
 * A group run's "Arrange within the whole wall instead" (A-15): the same members and the
 * same mode again, with the whole layout area to go in rather than the group's own box.
 * Null when the failure was not a group run held to its box.
 */
export function retryWithinWall(session: LayoutSession, ui: UiStore, failure: LayoutFitFailure): Promise<RunOutcome> | null {
  const { scope } = failure;
  if (scope.kind !== 'group' || scope.within === 'wall') return null;
  return runAutoLayout(session, ui, { kind: 'group', id: scope.id, within: 'wall' }, failure.mode);
}

/**
 * The fit failure's "Use a 1 1/4" gap" button: makes that the panel's gap (one gap, so a
 * grid's two are dropped) and runs the same mode over the same pieces again. The wall's
 * own minimum gap is not touched.
 *
 * A run in a layout area goes by the area's own gap when it has one, so the panel's would
 * change nothing there: that retry sets the AREA's gap instead, saved with the result as
 * one undo step, and leaves the panel's gap as it was.
 */
export function retryWithGapThatFits(session: LayoutSession, ui: UiStore, failure: LayoutFitFailure): Promise<RunOutcome> | null {
  if (failure.gapThatFits === null) return null;
  ui.getState().setLayoutGridGaps(null);
  if (failure.scope.kind === 'area') return runAutoLayout(session, ui, failure.scope, failure.mode, { areaGap: failure.gapThatFits });
  ui.getState().setLayoutGap(failure.gapThatFits);
  return runAutoLayout(session, ui, failure.scope, failure.mode);
}

export interface ScopeChoice {
  /** Two or more unlocked pieces are selected, so "Selected pieces" can be chosen. A group counts as one. */
  readonly selectionAvailable: boolean;
  /** The unlocked selected pieces and groups. */
  readonly selectedIds: readonly string[];
  /** What the panel starts on for this selection. */
  readonly defaultKind: LayoutScope['kind'];
  /** Pieces on the whole wall that a run would move, a group counting as one. Neither locked pieces nor TVs, which arranging leaves where they are. */
  readonly wallCount: number;
  /** TVs on the wall that are not locked and so are not counted in `wallCount`, though a run leaves them where they hang too. */
  readonly wallTvs: number;
}

/**
 * Which scopes this selection offers. "Selected pieces" needs two or more pieces that a run
 * would move (unlocked, and not a TV) selected, and is then the default, unless they are every
 * such piece on the wall:
 * that is the whole wall by another name, and it is what a whole-wall run leaves selected.
 */
export function scopeChoice(doc: WallDoc, selection: readonly string[]): ScopeChoice {
  const selectedIds = movablePieces(doc, { kind: 'selection', ids: selection }).movable.map((unit) => unit.id);
  const wall = movablePieces(doc, { kind: 'wall' });
  const wallCount = wall.movable.length;
  const selectionAvailable = selectedIds.length >= 2;
  return {
    selectionAvailable,
    selectedIds,
    defaultKind: selectionAvailable && selectedIds.length < wallCount ? 'selection' : 'wall',
    wallCount,
    wallTvs: wall.tvsInScope,
  };
}
