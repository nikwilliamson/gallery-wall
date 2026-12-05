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
 *     and give some of its places to canvases, mirrors and objects when asked, the latter two
 *     from the wall-objects catalogue where it has a piece to fit (`matchFill`,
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
 * A Look change (Style, Layout, Size, Density, Gap) with a fill on show (`refill`) does the same
 * with the new look, from the first fill of its pool. The Look edits sit on the fill step, so they
 * are taken back with it, the new fill lands, and the look is put on again in the same step: one
 * Undo still returns to the wall, and the look, as they were before the first fill. Only Look
 * edits may sit between: any other change since means no fill is on show.
 * Shuffle with no fill on show (the person has moved a piece since, or nothing was filled)
 * fills the wall as it is now, the seed one on from the stored one, and undoes nothing.
 * A plain run fills the wall as it is now with the stored seed, so it repeats the last fill.
 *
 * Frames from My frames. The request asks the engine to hang each one (`buildFillRequest`). When it
 * answers that one has no room, that frame is left out and the fill asked for again, up to
 * FILL_RETRIES times, then once more with all of them left out; no room for a frame on the wall
 * while any are in the request also leaves them all out for one more ask, before that failure
 * stands. Each ask is subject to the same
 * checks as the first (a newer run, an arrange taking the worker, a changed wall). Those left out
 * stay in My frames, the summary counts them, and the fill on show remembers them, so Shuffle and a
 * new look start without them.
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
import { presetOf } from '../doc/lookPresets';
import { buildFillRequest, type BuiltFillRequest, type FillAnswers, type FillScope } from '../doc/toFillRequest';
import type { ItemId, WallDoc } from '../doc/types';
import type { WallObjectCatalog } from '../doc/wallObjects';
import { isFillDone, isSuperseded, type FillJob, type FillOutcome } from '../worker/protocol';
import { applyFill, fillApplication, fillCommitLabel, fillGrowthProblem } from './actions/fill';
import { adoptFillLook } from './actions/look';
import type { DocStore, HistoryEntry } from './docStore';
import { readFillPrefs, writeFillPrefs } from './fillPrefs';
import { lookEditsOn } from './lookEdits';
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
  /**
   * The wall-objects catalogue, for real mirrors and objects (`chooseOtherPieces`). Asked only when
   * the answers want mirrors or objects; a load that fails, or none given, means generic pieces.
   */
  readonly loadWallObjects?: () => Promise<WallObjectCatalog>;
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
  /**
   * `shuffle`: the next fill in the pool. `refill`: the wall's look changed (the Look section's), so the first fill of
   * the new pool, in place of the fill on show when there is one, as Shuffle replaces it.
   */
  run(scope: FillScope, options?: { readonly shuffle?: boolean; readonly refill?: boolean }): Promise<FillRunOutcome>;
}

/** The fill on show: see the module comment. */
interface Shown {
  readonly revision: number;
  readonly wallId: string;
  readonly scopeKey: string;
  /** The wall before this fill landed. */
  readonly baseDoc: WallDoc;
  /** The wall as this fill left it, and its undo step. */
  readonly doc: WallDoc;
  readonly step: HistoryEntry;
  readonly seed: number;
  readonly count: number;
  /** What the panel says about it, to show again when a Shuffle is refused and the fill comes back. */
  readonly summary: FillSummary;
  /** The frames in My frames this fill left out, so Shuffle and a new look start without them (and without asking again). */
  readonly leftOut: readonly ItemId[];
}

/** How many times one run asks again, one frame from My frames fewer each time, before it leaves them all out. */
const FILL_RETRIES = 6;

export function createFillSession(deps: FillSessionDeps): FillSession {
  const { doc, ui, storage } = deps;
  const now = deps.now ?? (() => Date.now());
  const reportInvalid = deps.reportInvalid ?? ((message, details) => console.error(message, details));
  /** Counts runs, so a run that is no longer the newest leaves the state alone. */
  let current = 0;
  let shown: Shown | null = null;

  return {
    async run(scope, options = {}) {
      const wallId = doc.getState().doc.id;
      const prefs = readFillPrefs(storage, wallId);
      if (prefs === null) {
        deps.askAnswers(scope);
        return 'unanswered';
      }
      // Answers kept before the look moved onto the wall give it theirs, once, while it is still the migration's look:
      // a step of its own, before the fill. They are then kept as v4, which has nothing left to adopt.
      if (prefs.adopt !== undefined) {
        adoptFillLook(doc, prefs.adopt);
        writeFillPrefs(storage, wallId, { answers: prefs.answers, seed: prefs.seed });
      }
      const before = doc.getState();
      const mine = ++current;
      const key = fillScopeKey(scope);
      const shuffle = options.shuffle === true;
      const refill = options.refill === true;
      const lookEdits = (shuffle || refill) && shown !== null && shown.wallId === wallId && shown.scopeKey === key ? lookEditsOn(shown, before) : null;
      const replacing = lookEdits === null ? null : shown;
      // The wall before the fill on show, in the look it has now.
      const base = replacing === null ? before.doc : { ...replacing.baseDoc, look: before.doc.look };
      const seed = refill ? 0 : replacing !== null ? (replacing.seed + 1) % replacing.count : shuffle ? prefs.seed + 1 : prefs.seed;
      const answers: FillAnswers = prefs.answers;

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
      // Real mirrors and objects when asked for; a catalogue that will not load only means generic ones.
      const wantsObjects = answers.mirrors !== 'none' || answers.objects !== 'none';
      let objects: WallObjectCatalog | null = null;
      if (wantsObjects && deps.loadWallObjects !== undefined) {
        objects = await deps.loadWallObjects().catch(() => null);
        if (mine !== current) return 'superseded';
        if (moved()) return drop();
      }

      const filter = ui.getState().catalogFilter;
      // The frames from My frames already found to have no room, when Shuffle or a new look replaces the fill on show.
      const leaveOut = new Set<ItemId>(replacing?.leftOut ?? []);
      const first = buildFillRequest(base, scope, answers, catalog, filter, seed, leaveOut);
      if (!first.ok) {
        fail(describeFillProblem(first.reason));
        return 'failed';
      }
      let built: BuiltFillRequest = first;

      let outcome = await deps.runFill({ fill: built.request });
      // No room for a frame from My frames: it stays there, and the fill is asked for again without it. The engine
      // names one frame each time; after FILL_RETRIES of those, every frame from My frames is left out at once.
      // No room for a frame on the wall while the request holds frames from My frames: they may have taken its
      // place, so the fill is asked once more with all of them left out (a wall that filled before still fills);
      // only if that is refused too does the failure stand. Once all are out the loop ends, so one run asks the
      // engine at most FILL_RETRIES + 2 times (8): the first ask, six one frame fewer, and one with none.
      for (let tries = 0; tries <= FILL_RETRIES; tries++) {
        if (mine !== current || isSuperseded(outcome) || moved() || !outcome.ok || !isFillDone(outcome)) break;
        const answer = outcome.fill;
        const frameId = answer.ok || answer.reason !== 'no-room-for-frame' ? undefined : (answer.frameId as ItemId | undefined);
        if (frameId === undefined || built.fromMyFrames.length === 0) break;
        const justThisOne = tries < FILL_RETRIES && built.fromMyFrames.includes(frameId);
        for (const id of justThisOne ? [frameId] : built.fromMyFrames) leaveOut.add(id);
        const again = buildFillRequest(base, scope, answers, catalog, filter, seed, leaveOut);
        if (!again.ok) break;
        built = again;
        outcome = await deps.runFill({ fill: built.request });
      }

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
        // The frame may be on the wall or in My frames.
        const id = result.frameId as ItemId | undefined;
        const frame = id === undefined ? undefined : (base.items[id] ?? (Object.hasOwn(base.unplaced, id) ? base.unplaced[id] : undefined));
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
      // Some of the places go to canvases, mirrors and objects (catalogue pieces where they fit); every other one is a frame to match.
      const asked = built.request.options;
      const source = objects === null ? undefined : { entries: objects.entries, look: presetOf(base.look.styleId)?.id ?? null, families: built.families };
      const others = chooseOtherPieces(result.additions, answers, index, asked.anchorY, asked.quantum ?? 2, source);
      const given = new Set(others.map((o) => o.additionId));
      const matches = matchFill(
        result.additions.filter((a) => !given.has(a.id)),
        built.entries,
        built.families,
        PHOTO_SHARE[answers.contents],
        index,
        answers.budgetCents,
        presetOf(base.look.styleId)?.tag ?? null,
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

      // Shuffle, or a new look: the fill on show goes (with the Look edits on it), and the new one lands in its place as the one fill step.
      const undone = replacing === null ? 0 : (lookEdits ?? 0) + 1;
      for (let i = 0; i < undone; i++) doc.getState().undo();
      const target = doc.getState();
      const application = fillApplication(target.doc, built, result, matches, others, target.revision);
      const area = scope.kind === 'area' ? areaOf(base, scope.id) : undefined;
      // A whole-wall fill is the wall's arrangement in its look: Arrange's Shuffle follows on from it.
      const arrangedIn = scope.kind === 'wall' ? base.look.layout : undefined;
      const applied = applyFill(doc, application, fillCommitLabel(application.additions.length, area?.name, others.length === 0), arrangedIn);
      if (!applied.ok) {
        const limit = applied.reason === 'limit' ? fillGrowthProblem(target.doc, application) : null;
        if (replacing !== null) {
          // Nothing landed: the fill that was on show goes back (with the Look edits on it), is on show
          // again, and the panel says so as it did, with the refusal as a notice.
          for (let i = 0; i < undone; i++) doc.getState().redo();
          const { revision, doc: restored } = doc.getState();
          shown = { ...replacing, revision, doc: restored };
          ui.getState().setFill({ status: 'done', revision, summary: replacing.summary });
          ui.getState().setNotice(limit ?? FILL_CHANGED);
          return limit === null ? 'stale' : 'failed';
        }
        if (limit === null) return drop();
        fail(limit);
        return 'failed';
      }

      // The look the fill was made in is put on again, in the fill's step.
      if (replacing !== null && (lookEdits ?? 0) > 0) {
        const label = doc.getState().undoStack.at(-1)?.label ?? '';
        doc.getState().commit(label, (draft) => {
          draft.look = base.look;
        });
        doc.getState().mergeLast(2, label);
      }
      // The person's answers are kept as given, not as coerced above.
      writeFillPrefs(storage, wallId, { answers: prefs.answers, seed: index });
      const after = doc.getState();
      const step = after.undoStack.at(-1);
      if (step === undefined) throw new Error('Fill the wall: the fill landed with no undo step');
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
        leftOut: built.leftOut.length,
        variants: result.variants,
        limitedBy: result.limitedBy,
        budgetCents: answers.budgetCents,
        scopeKey: key,
        addedIds: applied.added,
      };
      shown = { revision: after.revision, wallId, scopeKey: key, baseDoc: base, doc: after.doc, step, seed: index, count: result.variants.count, summary, leftOut: built.leftOut };
      // What arrived: the frames hung from My frames and the new pieces.
      ui.getState().setSelection([...application.fromMyFrames.map((m) => m.id), ...applied.added]);
      ui.getState().setFill({ status: 'done', revision: after.revision, summary });
      return 'committed';
    },
  };
}
