/**
 * Auto-distribute, as the panel calls it (LAYOUT-7..11, 13). `runAutoLayout` reads the gap
 * and alignment the panel holds in the UI store and runs the layout session; the session
 * (`store/layoutSession.ts`) does the work and is where the rules are tested.
 */
import type { LayoutFitFailure } from '../../doc/layoutMessages';
import { movablePieces, type LayoutScope } from '../../doc/toLayoutRequest';
import type { ItemId, LayoutMode, WallDoc } from '../../doc/types';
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

/** Runs `mode` over `scope` with the panel's settings. Shuffle shows Salon's next layout. */
export function runAutoLayout(
  session: LayoutSession,
  ui: UiStore,
  scope: LayoutScope,
  mode: LayoutMode,
  options: { shuffle?: boolean } = {},
): Promise<RunOutcome> {
  return session.run(scope, mode, { ...panelOptions(ui.getState(), mode), ...(options.shuffle === true ? { shuffle: true } : {}) });
}

/**
 * The fit failure's "Use a 1 1/4" gap" button: makes that the panel's gap (one gap, so a
 * grid's two are dropped) and runs the same mode over the same pieces again. The wall's
 * own minimum gap is not touched.
 */
export function retryWithGapThatFits(session: LayoutSession, ui: UiStore, failure: LayoutFitFailure): Promise<RunOutcome> | null {
  if (failure.gapThatFits === null) return null;
  ui.getState().setLayoutGap(failure.gapThatFits);
  ui.getState().setLayoutGridGaps(null);
  return runAutoLayout(session, ui, failure.scope, failure.mode);
}

export interface ScopeChoice {
  /** Two or more unlocked pieces are selected, so "Selected pieces" can be chosen. */
  readonly selectionAvailable: boolean;
  /** The unlocked selected pieces. */
  readonly selectedIds: readonly ItemId[];
  /** What the panel starts on for this selection. */
  readonly defaultKind: LayoutScope['kind'];
  /** Unlocked pieces on the whole wall. */
  readonly wallCount: number;
}

/**
 * Which scopes this selection offers. "Selected pieces" needs two or more unlocked pieces
 * selected, and is then the default, unless they are every unlocked piece on the wall:
 * that is the whole wall by another name, and it is what a whole-wall run leaves selected.
 */
export function scopeChoice(doc: WallDoc, selection: readonly string[]): ScopeChoice {
  const selectedIds = movablePieces(doc, { kind: 'selection', ids: selection as readonly ItemId[] }).movable.map((item) => item.id);
  const wallCount = selectAllIds(doc).length;
  const selectionAvailable = selectedIds.length >= 2;
  return {
    selectionAvailable,
    selectedIds,
    defaultKind: selectionAvailable && selectedIds.length < wallCount ? 'selection' : 'wall',
    wallCount,
  };
}
