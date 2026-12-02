/**
 * Auto-distribute, as the panel calls it (LAYOUT-7..11, 13). `runAutoLayout` reads the gap
 * and alignment the panel holds in the UI store and runs the layout session; the session
 * (`store/layoutSession.ts`) does the work and is where the rules are tested.
 */
import type { LayoutFitFailure } from '../../doc/layoutMessages';
import { movablePieces, type LayoutScope } from '../../doc/toLayoutRequest';
import type { LayoutMode, Sx, WallDoc } from '../../doc/types';
import { selectAllIds } from '../../interaction/selection';
import type { LayoutSession, RunOptions, RunOutcome } from '../layoutSession';
import type { UiState, UiStore } from '../uiStore';

/** The modes the panel can run. Symmetric arrives in M1.13. */
export type RunnableMode = Exclude<LayoutMode, 'symmetric'>;

/** The gap options a run of `mode` takes from the panel's settings. */
export function panelOptions(ui: Pick<UiState, 'layoutGap' | 'layoutGridGaps' | 'layoutRowAlign'>, mode: LayoutMode): RunOptions {
  return {
    ...(ui.layoutGap === null ? {} : { gap: ui.layoutGap }),
    ...(mode === 'grid' && ui.layoutGridGaps !== null ? { gapX: ui.layoutGridGaps.x, gapY: ui.layoutGridGaps.y } : {}),
    ...(mode === 'row' ? { rowAlign: ui.layoutRowAlign } : {}),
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
  /** Unlocked pieces on the whole wall, a group counting as one. */
  readonly wallCount: number;
}

/**
 * Which scopes this selection offers. "Selected pieces" needs two or more unlocked pieces
 * selected, and is then the default, unless they are every unlocked piece on the wall:
 * that is the whole wall by another name, and it is what a whole-wall run leaves selected.
 */
export function scopeChoice(doc: WallDoc, selection: readonly string[]): ScopeChoice {
  const selectedIds = movablePieces(doc, { kind: 'selection', ids: selection }).movable.map((unit) => unit.id);
  const wallCount = selectAllIds(doc).length;
  const selectionAvailable = selectedIds.length >= 2;
  return {
    selectionAvailable,
    selectedIds,
    defaultKind: selectionAvailable && selectedIds.length < wallCount ? 'selection' : 'wall',
    wallCount,
  };
}
