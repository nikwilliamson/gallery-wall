/**
 * Runs auto-distribute and commits what comes back (docs/PLAN.md section 2.3, M1.9).
 *
 * One run: build the request from the doc, hand it to the engine (in the app, the layout
 * worker), and when the answer arrives
 *   - drop it if a newer run replaced this one, or if the doc changed while it was out;
 *   - show the engine's error if it threw;
 *   - show the fit failure if the pieces don't fit, and move nothing;
 *   - otherwise re-check the placements here with `validatePlacements` and, only if they
 *     pass, commit them as ONE undo step together with the mode, seed and grid gaps.
 *
 * The engine is injected, so all of this is tested with a fake one. No React.
 */
import { sx } from '@salon/geometry';
import { validatePlacements, type Violation } from '@salon/layout';
import { describeEngineError, layoutCommitLabel, type LayoutGaps } from '../doc/layoutMessages';
import { buildLayoutRequest, type BuiltLayoutRequest, type LayoutScope, type RowAlign } from '../doc/toLayoutRequest';
import type { ItemId, LayoutMode, LayoutZone, Sx } from '../doc/types';
import { isSuperseded, type LayoutJob, type LayoutOutcome } from '../worker/protocol';
import type { DocStore } from './docStore';
import type { UiStore } from './uiStore';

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
export const INVALID_LAYOUT = 'The layout engine returned an invalid layout, so nothing was moved. Please report this.';

/**
 * The seed a run uses (A-16). A plain run of the mode last used repeats its stored seed, so
 * it reproduces the layout; a run of another mode starts from seed 0, the best-ranked
 * layout. Shuffle is the stored seed plus one, in the same mode; asked for in another mode,
 * there is nothing to follow on from, so it is a plain run.
 */
export function seedFor(zone: Pick<LayoutZone, 'lastMode' | 'seed'>, mode: LayoutMode, shuffle: boolean): number {
  if (zone.lastMode !== mode) return 0;
  return shuffle ? zone.seed + 1 : zone.seed;
}

export function createLayoutSession(deps: LayoutSessionDeps): LayoutSession {
  const { doc, ui, runLayout } = deps;
  const now = deps.now ?? (() => Date.now());
  const reportInvalid = deps.reportInvalid ?? ((message, details) => console.error(message, details));
  /** Counts runs, so a run that is no longer the newest leaves the panel's state alone. */
  let current = 0;

  const fail = (mode: LayoutMode, message: string): void => {
    ui.getState().setLayout({ status: 'error', mode, message, revision: doc.getState().revision });
  };

  function commit(request: BuiltLayoutRequest, mode: LayoutMode, placements: ReadonlyArray<{ id: string; x: Sx; y: Sx }>): void {
    const { opts } = request;
    const gridGap = mode === 'grid' && opts.gapX !== undefined && opts.gapY !== undefined ? { x: opts.gapX, y: opts.gapY } : null;
    doc.getState().commit(layoutCommitLabel(request.movable.length, mode), (draft) => {
      for (const p of placements) {
        const item = draft.items[p.id as ItemId];
        if (item === undefined) continue;
        item.rect.x = sx(p.x);
        item.rect.y = sx(p.y);
      }
      draft.zone.lastMode = mode;
      draft.zone.seed = opts.seed;
      draft.zone.gridGap = gridGap;
    });
  }

  return {
    async run(scope, mode, options = {}) {
      const mine = ++current;
      const before = doc.getState();
      const seed = seedFor(before.doc.zone, mode, options.shuffle === true);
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
          request.reason === 'no-layout-area' ? NO_LAYOUT_AREA : scope.kind === 'selection' ? NOTHING_SELECTED_TO_ARRANGE : NOTHING_TO_ARRANGE;
        fail(mode, message);
        return 'nothing';
      }

      ui.getState().setLayout({ status: 'running', mode, since: now() });
      const { items, obstacles, zone, opts } = request;
      const outcome = await runLayout({ items, obstacles, zone, opts });

      // A newer run owns the panel now; this one says nothing.
      if (isSuperseded(outcome) || mine !== current) return 'superseded';
      // The doc changed while the engine was working: the answer is for a wall that is gone.
      if (doc.getState().revision !== before.revision) {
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
        ui.getState().setLayout({
          status: 'failed',
          revision: before.revision,
          failure: {
            mode,
            scope,
            gaps,
            pieces: items.length,
            reason: result.reason,
            overflowW: result.overflowW,
            overflowH: result.overflowH,
            gapThatFits: result.suggestion.gapThatFits,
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

      commit(request, mode, result.placements);
      const after = doc.getState();
      ui.getState().setSelection(request.movable);
      ui.getState().setLayout({
        status: 'done',
        revision: after.revision,
        summary: {
          mode,
          seed,
          pieces: items.length,
          lockedLeft: request.lockedInScope,
          gap: request.minItemGap,
          minGap: after.doc.constraints.minGap,
          centerlineHeight: after.doc.constraints.centerlineHeight,
          warnings: result.warnings,
          ...(result.variants === undefined ? {} : { variants: result.variants }),
        },
      });
      return 'committed';
    },
  };
}
