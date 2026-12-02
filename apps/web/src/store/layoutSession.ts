/**
 * Runs auto-distribute and commits what comes back (docs/PLAN.md section 2.3, M1.9).
 *
 * One run: build the request from the doc, hand it to the engine (in the app, the layout
 * worker), and when the answer arrives
 *   - drop it if a newer run replaced this one, if the doc changed while it was out, or if
 *     a pointer gesture is in flight when it lands;
 *   - show the engine's error if it threw;
 *   - show the fit failure if the pieces don't fit, and move nothing;
 *   - otherwise re-check the placements here with `validatePlacements` and, only if they
 *     pass, commit them as ONE undo step together with the mode, seed and grid gaps.
 *
 * Groups: what the engine places is a block, a piece or a whole group as one rectangle,
 * and the commit moves every member of a block by the block's move (A-14). A group run
 * (`scope.kind === 'group'`) arranges one group's members, slides the result back over the
 * group's old center where that is still valid (`recenterOnBox`, A-15), and saves the mode
 * and seed on the group, not the wall.
 *
 * What a run remembers (m8). Only a whole-wall run writes the wall's `zone.lastMode`,
 * `zone.seed` and `zone.gridGap`; a group run writes the group's mode and seed. A run on a
 * selection is a one-off: it writes neither, so arranging two pieces never changes which
 * layout the wall is on. Its seed is kept here, in the session, for as long as its result
 * is the one on show, so Shuffle on the same pieces still steps through their own pool.
 * The pool size Shuffle wraps on is likewise taken only from a result of the same kind of
 * run on the same thing: the wall's from a wall run, a selection's from that selection's.
 *
 * Shelves (LAYOUT-12): a shelf with pieces on it is one block, so the pieces go where the
 * shelf goes. A shelf run (`scope.kind === 'shelf'`) is Row along one shelf: it moves only
 * that shelf's pieces, saves the gap it used as the shelf's own (so the "use a smaller
 * gap" retry is still one undo step), leaves the wall's mode and seed alone, and reports
 * under the shelf's id, for the shelf's inspector. Every commit ends with the shelf rule.
 *
 * The engine is injected, so all of this is tested with a fake one. No React.
 */
import { separation, sx, type Rect } from '@salon/geometry';
import { validatePlacements, type Violation } from '@salon/layout';
import { groupOf } from '../doc/groups';
import { describeEngineError, layoutCommitLabel, type LayoutGaps } from '../doc/layoutMessages';
import { itemName } from '../doc/items';
import { selectLayoutArea } from '../doc/selectors';
import { shelfOf } from '../doc/shelves';
import { buildLayoutRequest, memberPlacements, movablePieces, recenterOnBox, type BuiltLayoutRequest, type LayoutScope, type RowAlign } from '../doc/toLayoutRequest';
import type { LayoutMode, LayoutZone, Sx, WallDoc } from '../doc/types';
import { isSuperseded, type LayoutJob, type LayoutOutcome } from '../worker/protocol';
import type { DocStore } from './docStore';
import { settleDraft } from './actions/commitDoc';
import type { LayoutRunOwner, SelectableId, UiStore } from './uiStore';

export interface RunOptions {
  /** Salon: show the next layout in the ranked pool, not the one last shown. */
  readonly shuffle?: boolean;
  /** Left out: the wall's minimum gap. */
  readonly gap?: Sx;
  /** Grid only. */
  readonly gapX?: Sx;
  readonly gapY?: Sx;
  /** Row only. */
  readonly rowAlign?: RowAlign;
}

/** How one call to `run` ended. The same story is in the UI store's `layout`, for the panel. */
export type RunOutcome = 'committed' | 'failed' | 'error' | 'invalid' | 'stale' | 'superseded' | 'nothing';

export interface LayoutSessionDeps {
  readonly doc: DocStore;
  readonly ui: UiStore;
  /** Runs one job, latest wins: a job replaced by a newer one resolves as superseded. Never rejects. */
  readonly runLayout: (job: LayoutJob) => Promise<LayoutOutcome>;
  /**
   * Whether a pointer gesture is in flight just now. A result that arrives during one is
   * dropped: the drag was started on the wall as it was, and moving every piece under it
   * would make its release land somewhere nobody chose. Left out: never.
   */
  readonly gestureInFlight?: () => boolean;
  /** Clock for "running since", in milliseconds. */
  readonly now?: () => number;
  /** Where an invalid engine result is reported. It must never happen, so it is loud. */
  readonly reportInvalid?: (message: string, details: unknown) => void;
}

export interface LayoutSession {
  run(scope: LayoutScope, mode: LayoutMode, options?: RunOptions): Promise<RunOutcome>;
}

export const NOTHING_TO_ARRANGE = 'There are no unlocked pieces to arrange.';
export const NOTHING_SELECTED_TO_ARRANGE = 'None of the selected pieces can move: they are locked.';
export const NO_LAYOUT_AREA = 'The edge margin and trim leave no room on this wall. Make the edge margin smaller in the wall settings.';
export const GROUP_LOCKED = 'This group is locked, so its pieces stay where they are. Unlock it to arrange them.';
export const NOTHING_IN_GROUP_TO_ARRANGE = 'None of this group’s pieces can move: they are locked.';
export const SHELF_LOCKED = 'This shelf is locked, so its pieces stay where they are. Unlock it to arrange them.';
export const NOTHING_ON_SHELF_TO_ARRANGE = 'There are no unlocked pieces on this shelf to arrange.';
export const INVALID_LAYOUT = 'The layout engine returned an invalid layout, so nothing was moved. Please report this.';

/**
 * The seed a run uses (A-16). A plain run of the mode last used repeats its stored seed, so
 * it reproduces the layout; a run of another mode starts from seed 0, the best-ranked
 * layout, and so does the first run of all. Shuffle is the stored seed plus one, in the
 * same mode; asked for in another mode, there is nothing to follow on from, so it is a
 * plain run.
 *
 * `poolSize` is how many different layouts the last result said there are (Salon's
 * `variants.count`). With it, Shuffle wraps: after the last layout comes the first again,
 * so the seed never runs past the pool and "Layout N of M" never shows N above M.
 */
export function seedFor(zone: Pick<LayoutZone, 'lastMode' | 'seed'>, mode: LayoutMode, shuffle: boolean, poolSize?: number): number {
  if (zone.lastMode !== mode) return 0;
  if (!shuffle) return zone.seed;
  return poolSize !== undefined && poolSize > 0 ? (((zone.seed + 1) % poolSize) + poolSize) % poolSize : zone.seed + 1;
}

/**
 * What a run is on, within its kind: the pieces a selection run would move, a group's or
 * shelf's id, nothing for the wall. Two runs with the same kind and key are runs on the
 * same thing, so the second may follow on from the first (Shuffle), and the panel shows the
 * first's layout count beside it.
 */
export function layoutScopeKey(doc: WallDoc, scope: LayoutScope): string {
  if (scope.kind === 'wall') return '';
  if (scope.kind !== 'selection') return scope.id;
  return movablePieces(doc, scope)
    .movable.map((unit) => unit.id)
    .sort()
    .join('\n');
}

/**
 * The gap a run really used (G8). The engine places on a grid, so a gap typed off it
 * (1 15/16" on the 1/8" grid) comes out rounded up (2"); that is the gap to hold against the
 * wall's minimum, and to tell the user about. Pieces of an odd size can still end closer
 * than the rounded gap, so the smallest gap between two arranged pieces wins when it is
 * the smaller.
 */
export function gapUsed(asked: Sx, quantum: number, placed: readonly Rect[]): { gap: Sx; roundedFrom?: Sx } {
  const q = quantum > 0 ? quantum : 1;
  const rounded = Math.ceil(asked / q) * q;
  let smallest = Infinity;
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i];
      const b = placed[j];
      if (a !== undefined && b !== undefined) smallest = Math.min(smallest, separation(a, b));
    }
  }
  const gap = sx(Math.max(asked, Math.min(rounded, smallest)));
  return gap > asked && rounded !== asked ? { gap, roundedFrom: asked } : { gap };
}

/**
 * What stands in the space a blocked run was to go in: the obstacles that reach into its
 * zone, told apart by what the doc says they are. A piece that is staying put (locked, or
 * outside the selection) is an item; everything else is the wall's: a door, a window, a
 * fixture, a band of trim.
 */
export function blockersOf(doc: WallDoc, request: Pick<BuiltLayoutRequest, 'obstacles' | 'zone'>): 'features' | 'pieces' | 'both' | undefined {
  const { zone } = request;
  let features = false;
  let pieces = false;
  for (const o of request.obstacles) {
    const reach = o.clearance ?? 0;
    const reaches = o.rect.x - reach < zone.x + zone.w && o.rect.x + o.rect.w + reach > zone.x && o.rect.y - reach < zone.y + zone.h && o.rect.y + o.rect.h + reach > zone.y;
    if (!reaches) continue;
    if (Object.hasOwn(doc.items, o.id)) pieces = true;
    else features = true;
  }
  return features && pieces ? 'both' : pieces ? 'pieces' : features ? 'features' : undefined;
}

export function createLayoutSession(deps: LayoutSessionDeps): LayoutSession {
  const { doc, ui, runLayout } = deps;
  const now = deps.now ?? (() => Date.now());
  const reportInvalid = deps.reportInvalid ?? ((message, details) => console.error(message, details));
  /** Counts runs, so a run that is no longer the newest leaves the panel's state alone. */
  let current = 0;

  /**
   * The run whose result the UI is showing: what kind of scope it had, on what, and the
   * mode and seed it ended on. `revision` ties it to that result (`layout.revision`).
   */
  let shown: { readonly revision: number; readonly kind: LayoutScope['kind']; readonly key: string; readonly mode: LayoutMode; readonly seed: number } | null = null;

  const keyOf = (scope: LayoutScope): string => layoutScopeKey(doc.getState().doc, scope);

  /** Whose inspector the run reports in: the group's or the shelf's. Undefined for a run on the wall. */
  const ownerOf = (scope: LayoutScope): LayoutRunOwner | undefined => (scope.kind === 'group' || scope.kind === 'shelf' ? scope.id : undefined);

  function commit(request: BuiltLayoutRequest, mode: LayoutMode, seed: number, placements: ReadonlyArray<{ id: string; x: Sx; y: Sx }>): void {
    const { opts, scope } = request;
    const gridGap = mode === 'grid' && opts.gapX !== undefined && opts.gapY !== undefined ? { x: opts.gapX, y: opts.gapY } : null;
    const moves = memberPlacements(request, placements);
    const group = scope.kind === 'group' ? groupOf(doc.getState().doc, scope.id) : undefined;
    const shelf = scope.kind === 'shelf' ? shelfOf(doc.getState().doc, scope.id) : undefined;
    const label = shelf !== undefined ? `Arrange pieces along ${itemName(shelf)}` : layoutCommitLabel(request.movable.length, mode, group?.name);
    doc.getState().commit(label, (draft) => {
      // A block's move goes to each of its members: a group's pieces keep their places in it.
      for (const move of moves) {
        const item = draft.items[move.id];
        if (item === undefined) continue;
        item.rect.x = sx(item.rect.x + move.dx);
        item.rect.y = sx(item.rect.y + move.dy);
      }
      if (scope.kind === 'shelf') {
        // The gap the pieces were spaced at is the shelf's gap from here on.
        const target = draft.items[scope.id];
        if (target?.type === 'shelf') target.childGap = opts.gap;
        // The pieces are in their new order along the shelf.
        settleDraft(draft);
        return;
      }
      // A piece arranged off its shelf is released, one arranged onto a shelf adopted.
      settleDraft(draft);
      if (scope.kind === 'group') {
        // GROUP-3: the group carries its own mode and seed; the wall's are left alone.
        const target = draft.groups[scope.id];
        if (target !== undefined) {
          target.layoutMode = mode;
          target.layoutSeed = seed;
        }
        return;
      }
      // A run on a selection is a one-off: only a whole-wall run is what the wall remembers.
      if (scope.kind !== 'wall') return;
      draft.zone.lastMode = mode;
      draft.zone.seed = seed;
      draft.zone.gridGap = gridGap;
    });
  }

  return {
    async run(scope, mode, options = {}) {
      const mine = ++current;
      const before = doc.getState();
      const groupId = ownerOf(scope);
      const tag = groupId === undefined ? {} : { groupId };
      const group = scope.kind !== 'group' ? undefined : groupOf(before.doc, scope.id);
      const key = keyOf(scope);
      // The result on show, when it came from a run of this kind on this same thing. One the
      // wall has moved on from (an undo, an edit) is not on show any more: the panel has
      // stopped showing it, and a run does not follow on from it.
      const last = ui.getState().layout;
      const same =
        last.status === 'done' && last.revision === before.revision && shown !== null && shown.revision === last.revision && shown.kind === scope.kind && shown.key === key
          ? shown
          : null;
      // A shelf run is always the one Row: it keeps no seed. A selection's is kept only here.
      const stored =
        scope.kind === 'shelf'
          ? { lastMode: null, seed: 0 }
          : scope.kind === 'selection'
            ? { lastMode: same?.mode ?? null, seed: same?.seed ?? 0 }
            : scope.kind === 'wall'
              ? before.doc.zone
              : { lastMode: group?.layoutMode ?? null, seed: group?.layoutSeed ?? 0 };
      // The pool size is that result's: never one from another kind of run, whose pool is not this one.
      const poolSize = same !== null && last.status === 'done' && last.summary.mode === 'salon' ? last.summary.variants?.count : undefined;
      const seed = seedFor(stored, mode, options.shuffle === true, poolSize);
      const fail = (failMode: LayoutMode, message: string): void => {
        ui.getState().setLayout({ status: 'error', mode: failMode, message, revision: doc.getState().revision, ...tag });
      };
      const request = buildLayoutRequest(before.doc, scope, {
        mode,
        seed,
        ...(options.gap === undefined ? {} : { gap: options.gap }),
        ...(options.gapX === undefined ? {} : { gapX: options.gapX }),
        ...(options.gapY === undefined ? {} : { gapY: options.gapY }),
        ...(options.rowAlign === undefined ? {} : { rowAlign: options.rowAlign }),
      });
      if (!request.ok) {
        const message =
          request.reason === 'no-layout-area'
            ? NO_LAYOUT_AREA
            : request.reason === 'group-locked'
              ? GROUP_LOCKED
              : request.reason === 'shelf-locked'
                ? SHELF_LOCKED
                : scope.kind === 'shelf'
                  ? NOTHING_ON_SHELF_TO_ARRANGE
                  : scope.kind === 'selection'
                ? NOTHING_SELECTED_TO_ARRANGE
                : scope.kind === 'group'
                  ? NOTHING_IN_GROUP_TO_ARRANGE
                  : NOTHING_TO_ARRANGE;
        fail(mode, message);
        return 'nothing';
      }

      ui.getState().setLayout({ status: 'running', mode, since: now(), ...tag });
      const { items, obstacles, zone, opts } = request;
      const outcome = await runLayout({ items, obstacles, zone, opts });

      // A newer run owns the panel now; this one says nothing.
      if (isSuperseded(outcome) || mine !== current) return 'superseded';
      // The doc changed while the engine was working: the answer is for a wall that is gone.
      // Or a drag is in flight: the pieces are not moved out from under it (run it again).
      if (doc.getState().revision !== before.revision || deps.gestureInFlight?.() === true) {
        ui.getState().setLayout({ status: 'idle' });
        return 'stale';
      }
      if (!outcome.ok) {
        fail(mode, describeEngineError(mode, outcome.error));
        return 'error';
      }

      const { result } = outcome;
      const gaps: LayoutGaps = {
        gap: opts.gap,
        ...(opts.gapX !== undefined && opts.gapY !== undefined ? { gapX: opts.gapX, gapY: opts.gapY } : {}),
        ...(opts.rowAlign === undefined ? {} : { rowAlign: opts.rowAlign }),
      };
      if (!result.ok) {
        const only = request.blocks.length === 1 ? request.blocks[0] : undefined;
        const onlyItem = only === undefined ? undefined : before.doc.items[only.id as keyof typeof before.doc.items];
        const pieceLabel = only === undefined ? undefined : onlyItem !== undefined ? itemName(onlyItem) : groupOf(before.doc, only.id)?.name;
        const blockers = result.reason === 'blocked' ? blockersOf(before.doc, request) : undefined;
        ui.getState().setLayout({
          status: 'failed',
          revision: before.revision,
          ...tag,
          failure: {
            mode,
            scope,
            gaps,
            pieces: items.length,
            reason: result.reason,
            overflowW: result.overflowW,
            overflowH: result.overflowH,
            gapThatFits: result.suggestion.gapThatFits,
            ...(pieceLabel === undefined ? {} : { pieceLabel }),
            ...(blockers === undefined ? {} : { blockers }),
          },
        });
        return 'failed';
      }

      // The engine's contract, checked again on this side of the worker before anything moves.
      const violations: Violation[] = validatePlacements(items, result.placements, obstacles, zone, request.minItemGap);
      if (violations.length > 0) {
        reportInvalid('Auto-distribute: the engine returned an invalid layout; nothing was committed.', {
          violations,
          request: { items, obstacles, zone, opts },
          placements: result.placements,
        });
        fail(mode, INVALID_LAYOUT);
        return 'invalid';
      }

      // A group run goes back over the group's old center, if it can (A-15).
      const placements = recenterOnBox(request, result.placements, selectLayoutArea(before.doc));
      // The seed kept is where this layout sits in the pool, so it never runs past the pool's size.
      const kept = result.variants === undefined ? seed : result.variants.index;
      commit(request, mode, kept, placements);
      const after = doc.getState();
      // The gap really used: the one asked for, rounded up to the grid the pieces were placed on.
      const sizes = new Map(items.map((item) => [item.id, item]));
      const used = gapUsed(
        request.minItemGap,
        opts.quantum ?? 1,
        placements.flatMap((p) => {
          const size = sizes.get(p.id);
          return size === undefined ? [] : [{ x: p.x, y: p.y, w: size.w, h: size.h }];
        }),
      );
      shown = { revision: after.revision, kind: scope.kind, key, mode, seed: kept };
      // A group run leaves the selection as it is: the group, or whatever is picked inside it. So does a shelf run: the shelf.
      if (scope.kind === 'wall' || scope.kind === 'selection') ui.getState().setSelection(request.movable as SelectableId[]);
      ui.getState().setLayout({
        status: 'done',
        revision: after.revision,
        ...tag,
        summary: {
          mode,
          seed: kept,
          ...(scope.kind === 'group' ? { groupId: scope.id } : {}),
          pieces: items.length,
          lockedLeft: request.lockedInScope,
          ...used,
          // Pieces on one shelf go by the shelf's gap, which is the one they were just spaced at.
          minGap: scope.kind === 'shelf' ? request.minItemGap : after.doc.constraints.minGap,
          centerlineHeight: after.doc.constraints.centerlineHeight,
          // A row on a shelf is held to the shelf, not to the centerline: that is not news.
          warnings: scope.kind === 'shelf' ? result.warnings.filter((warning) => warning.code !== 'off-centerline') : result.warnings,
          ...(result.variants === undefined ? {} : { variants: result.variants }),
          scope: { kind: scope.kind, key },
        },
      });
      return 'committed';
    },
  };
}
