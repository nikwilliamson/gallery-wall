/**
 * Auto-distribute, as the panel calls it (LAYOUT-7..11, 13). `runAutoLayout` reads the grid gaps
 * and alignment the panel holds in the UI store and runs the layout session; the session
 * (`store/layoutSession.ts`) does the work, at the wall's look gap, and is where the rules are tested.
 */
import type { LayoutFitFailure } from '../../doc/layoutMessages';
import { stairsOf } from '../../doc/stairsLayout';
import { LINE_WEIGHTS, movablePieces, type LayoutScope } from '../../doc/toLayoutRequest';
import type { LayoutMode, Sx, WallDoc } from '../../doc/types';
import type { DocStore, HistoryEntry } from '../docStore';
import { lookEditsOn, sameButLook } from '../lookEdits';
import { layoutScopeKey, type LayoutSession, type RunOptions, type RunOutcome } from '../layoutSession';
import type { UiState, UiStore } from '../uiStore';

/**
 * "Follow the stairs": whether a whole-wall or selected-pieces Row or Salon run on a stairs wall
 * climbs with the flight. One undo step. Absent on the doc reads as on.
 */
export function setFollowStairs(store: DocStore, on: boolean): void {
  if ((store.getState().doc.zone.followStairs ?? true) === on) return;
  store.getState().commit(on ? 'Follow the stairs' : 'Stop following the stairs', (draft) => {
    draft.zone.followStairs = on;
  });
}

/** The "Follow the stairs" switch: null (not shown) on a wall without stairs, else whether it is on. */
export function followStairsSwitch(doc: WallDoc): boolean | null {
  return stairsOf(doc) === null ? null : doc.zone.followStairs !== false;
}

/** The modes the panel can run. Symmetric arrives in M1.13. */
export type RunnableMode = Exclude<LayoutMode, 'symmetric'>;

/**
 * The options a run of `mode` takes from the panel's settings. "Straight lines" goes with every mode: a whole-wall run
 * hands an area with a mode of its own that mode, which may be Salon, and Symmetric can fall back to Salon.
 */
export function panelOptions(ui: Pick<UiState, 'layoutGridGaps' | 'layoutRowAlign' | 'layoutStraightLines'>, mode: LayoutMode): RunOptions {
  // No gap: the session arranges at the wall's look gap (`lookGap`), not the panel's.
  return {
    ...(mode === 'grid' && ui.layoutGridGaps !== null ? { gapX: ui.layoutGridGaps.x, gapY: ui.layoutGridGaps.y } : {}),
    ...(mode === 'row' ? { rowAlign: ui.layoutRowAlign } : {}),
    lineWeight: LINE_WEIGHTS[ui.layoutStraightLines],
  };
}

/**
 * Runs `mode` over `scope` with the panel's settings. Shuffle shows the mode's next layout.
 * `areaGap` (an area run) is a gap to use and keep as the area's own; `lookGap`, one to use and
 * keep as the wall's look gap; `gap`, one to use for this run only, in place of the look's.
 */
export function runAutoLayout(
  session: LayoutSession,
  ui: UiStore,
  scope: LayoutScope,
  mode: LayoutMode,
  options: { shuffle?: boolean; areaGap?: Sx; gap?: Sx; lookGap?: Sx } = {},
): Promise<RunOutcome> {
  return session.run(scope, mode, {
    ...panelOptions(ui.getState(), mode),
    ...(options.shuffle === true ? { shuffle: true } : {}),
    ...(options.areaGap === undefined ? {} : { areaGap: options.areaGap }),
    ...(options.gap === undefined ? {} : { gap: options.gap }),
    ...(options.lookGap === undefined ? {} : { lookGap: options.lookGap }),
  });
}

/** The step `rearrangeAfterLookEdit` last folded, per session, and the revision of the run it ends with: the arrangement on show, which the next Look change may replace in turn. */
const folded = new WeakMap<LayoutSession, { readonly revision: number; readonly step: HistoryEntry }>();

/** A re-run in flight, per session, and the Look changes made since it started. */
interface Rerun {
  readonly scope: LayoutScope;
  readonly key: string;
  /** The revision of the latest Look edit it answers for. */
  lastEdited: number;
  /** How many Look edits sit between the arrangement it replaces and the run. */
  edits: number;
  /** A Look edit came in while it was out: when it comes back stale, run once more. */
  queued: boolean;
}
const inFlight = new WeakMap<LayoutSession, Rerun>();

/**
 * A Look edit was just committed, as one step, while the panel is on `scope` ("Whole wall" or "Selected pieces").
 * The arrangement on show for that scope is arranged again in the look's layout, in its place, when the steps on top of
 * the step this session committed for it (`shownRun`) are all Look edits (`lookEditsOn`; a Size change Arrange ignores
 * counts), and that step has not been folded into another (onboarding's "add and arrange"). The arrangement, the Look
 * edits and the new run then become one undo step, so one undo returns to the wall as it was before that arrangement;
 * nothing else is folded in.
 * Otherwise an arrangement still on show for the scope (onboarding's) is arranged again as a step of its own; with
 * none on show for the scope, nothing runs and null is returned.
 *
 * A Look edit made while a re-run is still out joins it (null is returned for it): the re-run comes back stale, the
 * wall having moved, and runs once more at the latest look. The fold then takes in every joined Look edit, and still
 * nothing else: an edit joins only when it came straight after the one before (the revision one on).
 * `joinOnly` (a Size edit, which Arrange ignores): join a re-run that is out, so it is not left stale, but start none.
 */
export async function rearrangeAfterLookEdit(
  session: LayoutSession,
  ui: UiStore,
  store: DocStore,
  scope: LayoutScope,
  options: { readonly joinOnly?: boolean } = {},
): Promise<RunOutcome | null> {
  const state = store.getState();
  const { revision: edited, undoStack, doc } = state;
  const key = layoutScopeKey(doc, scope);
  const running = inFlight.get(session);
  if (running !== undefined) {
    // A re-run for an earlier Look change is still out. This edit joins it when it came straight after the last one,
    // on the same scope: the re-run then comes back stale and runs once more at the latest look. Otherwise something
    // else changed the wall in between, and nothing is on show to replace.
    if (edited === running.lastEdited + 1 && running.scope.kind === scope.kind && running.key === key) {
      running.lastEdited = edited;
      running.edits += 1;
      running.queued = true;
    }
    return null;
  }
  // A Size edit: Arrange ignores size, so it only ever joins a re-run that is out.
  if (options.joinOnly === true) return null;
  const { layout } = ui.getState();
  const shown = session.shownRun();
  // The result on show: this session's last commit, for this scope.
  if (shown === null || layout.status !== 'done' || layout.groupId !== undefined || layout.revision !== shown.revision || shown.kind !== scope.kind || shown.key !== key) return null;
  // Its step, or the step a fold made of it; none when it moved nothing, or its step went into another (onboarding's).
  const last = folded.get(session);
  const step = shown.step !== undefined && undoStack.includes(shown.step) ? shown.step : last !== undefined && last.revision === shown.revision ? last.step : undefined;
  // How many Look edits sit on it: the wall unchanged since but for its look.
  const edits = step !== undefined ? lookEditsOn({ revision: shown.revision, doc: shown.doc, step }, state) : edited > shown.revision && sameButLook(doc, shown.doc) ? 1 : null;
  const onShow = edits !== null && edits > 0;
  if (!onShow) return null;
  const replacing = step !== undefined;
  if (scope.kind === 'wall') ui.getState().setEnteredGroup(null);
  const rerun: Rerun = { scope, key, lastEdited: edited, edits, queued: false };
  inFlight.set(session, rerun);
  try {
    for (;;) {
      rerun.queued = false;
      const outcome = await runAutoLayout(session, ui, scope, store.getState().doc.look.layout);
      // Stale because a later Look edit moved the wall while it was out: once more, at the latest look.
      if (outcome === 'stale' && rerun.queued && store.getState().revision === rerun.lastEdited) continue;
      const after = store.getState();
      // Only the new run landed on top of the Look edits: the arrangement it replaces, the edits and the run become one step.
      if (replacing && outcome === 'committed' && after.revision === rerun.lastEdited + 1) {
        after.mergeLast(rerun.edits + 2, after.undoStack.at(-1)?.label ?? '');
        const merged = store.getState().undoStack.at(-1);
        const run = session.shownRun();
        if (merged !== undefined && run !== null) folded.set(session, { revision: run.revision, step: merged });
      }
      return outcome;
    }
  } finally {
    inFlight.delete(session);
  }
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
 * The fit failure's "Use a 1 1/4" gap" button: runs the same mode over the same pieces again
 * at that gap (one gap, so a grid's two are dropped) and keeps it as the wall's look gap, in the
 * same undo step, so the next Arrange or Shuffle is at it too. A shelf run keeps it as the
 * shelf's gap instead. The wall's own minimum gap is not touched.
 *
 * A run in a layout area goes by the area's own gap when it has one, so the panel's would
 * change nothing there: that retry sets the AREA's gap instead, saved with the result as
 * one undo step, and leaves the panel's gap as it was.
 */
export function retryWithGapThatFits(session: LayoutSession, ui: UiStore, failure: LayoutFitFailure): Promise<RunOutcome> | null {
  if (failure.gapThatFits === null) return null;
  ui.getState().setLayoutGridGaps(null);
  if (failure.scope.kind === 'area') return runAutoLayout(session, ui, failure.scope, failure.mode, { areaGap: failure.gapThatFits });
  // A shelf run saves the gap it ran at as the shelf's own.
  if (failure.scope.kind === 'shelf') return runAutoLayout(session, ui, failure.scope, failure.mode, { gap: failure.gapThatFits });
  return runAutoLayout(session, ui, failure.scope, failure.mode, { lookGap: failure.gapThatFits });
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
