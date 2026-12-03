/**
 * Runs Fill the wall and puts what comes back on the wall (docs/superpowers/specs/
 * 2026-12-02-inventory-fill-design.md, sections 5 to 7).
 *
 * One run: read the wall's answers (none: ask for them, and run nothing), load the catalogue,
 * build the request from the wall, the answers and the picker's filter, hand it to the engine
 * (in the app, the layout worker), and when the answer arrives
 *   - drop it if a newer run replaced this one, or an arrange took the worker (they share one
 *     latest-wins slot);
 *   - drop it, saying so (`FILL_CHANGED`), if the wall changed while it was out (an edit, an
 *     undo, another wall opened) or a pointer gesture is in flight when it lands;
 *   - say why if the engine threw or the fill could not be made, and change nothing;
 *   - otherwise re-check it here (`validateFill`), match every added size to a product,
 *     and give some of its places to generic pieces when asked (`matchFill`,
 *     `chooseOtherPieces`), land it as ONE undo step (`applyFill`), select what was added
 *     and show the summary.
 *
 * Shuffle. The fill on show is the last one this session landed, for as long as the wall is
 * as that fill left it (the doc's `revision` is the one the fill committed at). Shuffle with a
 * fill on show for the same scope asks for the next fill in the engine's pool for the same
 * request: the same wall as before that fill (`baseDoc`), the seed one on, wrapping on the
 * pool's size. When it lands, the fill on show is undone and the new one committed in its
 * place, so the history holds one fill step however many times Shuffle is pressed, and one
 * Undo returns to the wall as it was before the first fill (spec section 5: "The result lands
 * as one undo step"; "Shuffle gives another fill with the same answers"). The engine works the
 * whole pool out again for each seed: it keeps nothing between calls.
 * Shuffle with no fill on show (the person has moved a piece since, or nothing was filled)
 * fills the wall as it is now, the seed one on from the stored one, and undoes nothing.
 * A plain run fills the wall as it is now with the stored seed, so it repeats the last fill.
 *
 * The seed kept (in the wall's fill prefs) is where the landed fill sits in the pool.
 * The products' cost in the summary is what the matched products cost, which is what the
 * shopping list will total, not the menu's cheapest prices the engine costed.
 *
 * Everything is injected (stores, worker, catalogue, storage), so this is tested without a
 * Worker. No React.
 */
import { validateFill } from '@salon/layout';
import { areaOf } from '../doc/areas';
import { describeFilter, filteredProducts, type Catalog } from '../doc/catalog';
import { matchFill } from '../doc/fillMatch';
import { chooseOtherPieces, PHOTO_SHARE } from '../doc/fillMix';
import {
  describeFillFailure,
  describeFillProblem,
  FILL_CATALOG_FAILED,
  FILL_CHANGED,
  FILL_ERROR,
  FILL_IDLE,
  FILL_INVALID,
  fillOverBudgetMessage,
  fillScopeKey,
  type FillSummary,
} from '../doc/fillMessages';
import { itemName } from '../doc/items';
import { buildFillRequest, type FillAnswers, type FillScope } from '../doc/toFillRequest';
import type { ItemId, WallDoc } from '../doc/types';
import { isFillDone, isSuperseded, type FillJob, type FillOutcome } from '../worker/protocol';
import { applyFill, fillApplication, fillCommitLabel, fillGrowthProblem } from './actions/fill';
import type { DocStore } from './docStore';
import { readFillPrefs, writeFillPrefs } from './fillPrefs';
import type { PrefsStorage } from './scaleCuePrefs';
import type { UiStore } from './uiStore';

/** How one call to `run` ended. The same story is in the UI store's `fill`, for the panel. */
export type FillRunOutcome = 'committed' | 'failed' | 'invalid' | 'stale' | 'superseded' | 'unanswered';

export interface FillSessionDeps {
  readonly doc: DocStore;
  readonly ui: UiStore;
  /** Runs one fill, latest wins (shared with arrange runs). Never rejects. */
  readonly runFill: (job: FillJob) => Promise<FillOutcome>;
  /** The catalogue; may reject (the chunk did not load), and is asked again on the next run. */
  readonly loadCatalog: () => Promise<Catalog>;
  /** Where the wall's answers and seed are kept (`fillPrefs.ts`). */
  readonly storage: PrefsStorage | null;
  /** Called instead of filling when the wall has no answers yet: opens the fill wizard. */
  readonly askAnswers: (scope: FillScope) => void;
  /** Whether a pointer gesture is in flight: a fill landing then is dropped. Left out: never. */
  readonly gestureInFlight?: () => boolean;
  /** Clock for "running since", in milliseconds. */
  readonly now?: () => number;
  /** Where an invalid engine result is reported. It must never happen, so it is loud. */
  readonly reportInvalid?: (message: string, details: unknown) => void;
}

export interface FillSession {
  run(scope: FillScope, options?: { readonly shuffle?: boolean }): Promise<FillRunOutcome>;
}

/** The fill on show: see the module comment. */
interface Shown {
  readonly revision: number;
  readonly wallId: string;
  readonly scopeKey: string;
  /** The wall before this fill landed. */
  readonly baseDoc: WallDoc;
  readonly seed: number;
  readonly count: number;
  /** What the panel says about it, to show again when a Shuffle is refused and the fill comes back. */
  readonly summary: FillSummary;
}

export function createFillSession(deps: FillSessionDeps): FillSession {
  const { doc, ui, storage } = deps;
  const now = deps.now ?? (() => Date.now());
  const reportInvalid = deps.reportInvalid ?? ((message, details) => console.error(message, details));
  /** Counts runs, so a run that is no longer the newest leaves the state alone. */
  let current = 0;
  let shown: Shown | null = null;

  return {
    async run(scope, options = {}) {
      const before = doc.getState();
      const wallId = before.doc.id;
      const prefs = readFillPrefs(storage, wallId);
      if (prefs === null) {
        deps.askAnswers(scope);
        return 'unanswered';
      }
      const mine = ++current;
      const key = fillScopeKey(scope);
      const shuffle = options.shuffle === true;
      const replacing = shuffle && shown !== null && shown.revision === before.revision && shown.wallId === wallId && shown.scopeKey === key ? shown : null;
      const base = replacing?.baseDoc ?? before.doc;
      const seed = replacing !== null ? (replacing.seed + 1) % replacing.count : shuffle ? prefs.seed + 1 : prefs.seed;
      // 'Mostly smaller' is not offered (its fills read as rows of tiny frames), so a stored
      // 'smaller' fills as 'medium'. Remove this when 'smaller' is offered again.
      const answers: FillAnswers = {
        ...prefs.answers,
        sizePreference: prefs.answers.sizePreference === 'smaller' ? 'medium' : prefs.answers.sizePreference,
      };

      const fail = (message: string, detail?: string): void =>
        ui.getState().setFill({ status: 'failed', revision: doc.getState().revision, scopeKey: key, message, ...(detail === undefined ? {} : { detail }) });
      /**
       * The wall moved on while this run was out: nothing lands. An edit of the same wall is
       * worth a word; a result for a wall that is no longer open is dropped quietly.
       */
      const drop = (): 'stale' => {
        ui.getState().setFill(FILL_IDLE);
        if (doc.getState().doc.id === wallId) ui.getState().setNotice(FILL_CHANGED);
        return 'stale';
      };
      const moved = (): boolean => doc.getState().revision !== before.revision || deps.gestureInFlight?.() === true;

      ui.getState().setFill({ status: 'running', since: now(), scopeKey: key });
      let catalog: Catalog;
      try {
        catalog = await deps.loadCatalog();
      } catch {
        if (mine !== current) return 'superseded';
        if (moved()) return drop();
        fail(FILL_CATALOG_FAILED);
        return 'failed';
      }
      if (mine !== current) return 'superseded';
      if (moved()) return drop();

      const filter = ui.getState().catalogFilter;
      const built = buildFillRequest(base, scope, answers, catalog, filter, seed, ui.getState().layoutGap ?? base.constraints.minGap);
      if (!built.ok) {
        fail(describeFillProblem(built.reason));
        return 'failed';
      }

      const outcome = await deps.runFill({ fill: built.request });

      // A newer fill owns the state now; an arrange that took the worker leaves it idle.
      if (mine !== current) return 'superseded';
      if (isSuperseded(outcome)) {
        ui.getState().setFill(FILL_IDLE);
        return 'superseded';
      }
      if (moved()) return drop();
      if (!outcome.ok) {
        fail(FILL_ERROR, outcome.error);
        return 'failed';
      }
      if (!isFillDone(outcome)) {
        fail(FILL_ERROR, 'the layout worker answered a different kind of job');
        return 'failed';
      }
      const result = outcome.fill;
      if (!result.ok) {
        const frame = result.frameId === undefined ? undefined : base.items[result.frameId as ItemId];
        fail(
          describeFillFailure(result, {
            filterText: result.reason === 'no-menu' ? describeFilter(filter, filteredProducts(catalog, filter).length) : '',
            unit: base.displayUnit,
            ...(frame === undefined ? {} : { frameName: itemName(frame) }),
            budgetCents: answers.budgetCents,
          }),
        );
        return 'failed';
      }

      // The engine's contract, checked again on this side of the worker before anything changes.
      const violations = validateFill(built.request, result);
      if (violations.length > 0) {
        reportInvalid('Fill the wall: the engine returned an invalid fill; nothing was committed.', { violations, request: built.request, result });
        fail(FILL_INVALID);
        return 'invalid';
      }
      const index = result.variants.index;
      // Some of the places go to generic canvases, mirrors and objects; every other one is a frame to match.
      const asked = built.request.options;
      const others = chooseOtherPieces(result.additions, answers, index, asked.anchorY, asked.quantum ?? 2);
      const given = new Set(others.map((o) => o.additionId));
      const matches = matchFill(
        result.additions.filter((a) => !given.has(a.id)),
        built.entries,
        built.families,
        PHOTO_SHARE[answers.contents],
        index,
        answers.budgetCents,
      );
      if (!Array.isArray(matches)) {
        if ('overBudget' in matches) {
          fail(fillOverBudgetMessage(matches.overBudget, answers.budgetCents ?? 0));
          return 'failed';
        }
        // The menu was built from the same entries, so every size has a product: this is a bug.
        reportInvalid('Fill the wall: an added size has no product; nothing was committed.', { missing: matches.missing, request: built.request, result });
        fail(FILL_INVALID);
        return 'invalid';
      }

      // Shuffle: the fill on show goes, and the new one lands in its place as the one fill step.
      if (replacing !== null) doc.getState().undo();
      const target = doc.getState();
      const application = fillApplication(target.doc, built, result, matches, others, target.revision);
      const area = scope.kind === 'area' ? areaOf(base, scope.id) : undefined;
      const applied = applyFill(doc, application, fillCommitLabel(application.additions.length, area?.name, others.length === 0));
      if (!applied.ok) {
        const limit = applied.reason === 'limit' ? fillGrowthProblem(target.doc, application) : null;
        if (replacing !== null) {
          // Nothing landed: the fill that was on show goes back, is on show again, and the panel
          // says so as it did, with the refusal as a notice.
          doc.getState().redo();
          const revision = doc.getState().revision;
          shown = { ...replacing, revision };
          ui.getState().setFill({ status: 'done', revision, summary: replacing.summary });
          ui.getState().setNotice(limit ?? FILL_CHANGED);
          return limit === null ? 'stale' : 'failed';
        }
        if (limit === null) return drop();
        fail(limit);
        return 'failed';
      }

      // The person's answers are kept as given (a 'salon' included), not as coerced above.
      writeFillPrefs(storage, wallId, { answers: prefs.answers, seed: index });
      const after = doc.getState();
      const summary: FillSummary = {
        added: matches.length,
        canvases: others.filter((o) => o.kind === 'canvas').length,
        mirrors: others.filter((o) => o.kind === 'mirror').length,
        objects: others.filter((o) => o.kind === 'object').length,
        costCents: matches.reduce((sum, m) => sum + (m.entry.priceCents ?? 0), 0),
        unpriced: matches.filter((m) => m.entry.priceCents === null).length,
        shared: matches.filter((m) => m.entry.sharedListing).length,
        moved: application.moves.length,
        removed: application.removals.length,
        variants: result.variants,
        limitedBy: result.limitedBy,
        budgetCents: answers.budgetCents,
        scopeKey: key,
        addedIds: applied.added,
      };
      shown = { revision: after.revision, wallId, scopeKey: key, baseDoc: base, seed: index, count: result.variants.count, summary };
      ui.getState().setSelection(applied.added);
      ui.getState().setFill({ status: 'done', revision: after.revision, summary });
      return 'committed';
    },
  };
}
