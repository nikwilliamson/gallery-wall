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
 * Areas. An area run (`scope.kind === 'area'`) arranges the pieces whose center is in one
 * layout area, inside it. Like a group run it reads its mode and seed from the area
 * (`layoutMode`, `layoutSeed`) and saves them back to it at the commit, leaving the wall's
 * `zone` alone, and it reports under the area's id, for the area's inspector. Its undo
 * label names the area. It is not offered the whole-wall retry: the pieces belong to it.
 * Its "Use a N gap" retry (`areaGap`) runs at that gap and saves it as the area's own gap
 * in the same commit, since the area's own gap would otherwise win over the panel's.
 *
 * A whole-wall run over layout areas (`doc/toAreasRequest.ts`) is one job, one validation
 * and one undo step, like any other whole-wall run. Each area keeps its own `layoutSeed`:
 *  - a plain run repeats it while the area's mode is the one it was last arranged in. An
 *    area with its own mode (`layoutMode`, which the user chose, or an area run set) is
 *    always arranged in that mode, so its seed is always repeated; an area that follows the
 *    run's mode was last arranged in the wall's `zone.lastMode` (the only whole-wall run that
 *    writes such an area's seed), so its seed is repeated when that is the mode now, else 0;
 *  - Shuffle steps to the next combination of the areas' layouts (`doc/shuffleCombos.ts`) when no two areas come
 *    close enough for one's pieces to be obstacles in the other (`areasCanCombine`); otherwise it advances every area's
 *    seed by one, wrapping on that area's own pool size from the result on show (`seedFor`);
 *  - the commit writes each area's seed back (the `variants.index` the engine used, as for a
 *    group), and the wall's `zone.lastMode` and `gridGap` as for any whole-wall run. The wall's own `zone.seed` is
 *    written as 0 and never advanced: the areas use their own, and a large one left behind by Shuffle would be what
 *    the first plain run repeats once the areas are removed.
 *    An area that got no pieces keeps its own mode's seed, and an area that follows the run's
 *    mode goes back to 0 so a stale seed is not mistaken for this mode's later.
 *  What the engine returns is told apart by the job: an areas job's answer is `AreasResult`.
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
import { validatePlacements, type AreasFailure, type AreasResult, type LayoutFailure, type LayoutResult, type Violation } from '@salon/layout';
import { areaOf } from '../doc/areas';
import { groupOf } from '../doc/groups';
import { AREA_ABOVE_CEILING_MARGIN, describeEngineError, layoutCommitLabel, NO_LAYOUT_AREA, type LayoutFitFailure, type LayoutGaps } from '../doc/layoutMessages';
import { itemName } from '../doc/items';
import { densityOf, lookGap, runMode } from '../doc/look';
import { areaCombo, comboCount, comboIndex, comboSeeds, type AreaShown } from '../doc/shuffleCombos';
import { selectLayoutArea } from '../doc/selectors';
import { shelfOf } from '../doc/shelves';
import { buildLayoutRequest, memberPlacements, movablePieces, recenterOnBox, wallRunAreas, type BuiltLayoutRequest, type LayoutRequestResult, type LayoutScope, type RowAlign } from '../doc/toLayoutRequest';
import { areaOutcomes, areasCanCombine, usableAreas, validateAreasResult, type AreaOutcome, type AreaRun } from '../doc/toAreasRequest';
import type { AreaId, ItemId, LayoutMode, LayoutZone, Sx, WallDoc } from '../doc/types';
import { isAreasDone, isSuperseded, type LayoutJob, type LayoutOutcome } from '../worker/protocol';
import type { DocStore, HistoryEntry } from './docStore';
import { settleDraft } from './actions/commitDoc';
import type { LayoutRunOwner, SelectableId, UiStore } from './uiStore';

export interface RunOptions {
  /** Show the next layout in the mode's pool, not the one last shown. */
  readonly shuffle?: boolean;
  /**
   * Left out: the wall's look gap (`lookGap`, never under the wall's minimum gap); a shelf run, the shelf's own.
   * A layout area's own gap still wins in that area.
   */
  readonly gap?: Sx;
  /** Grid only. */
  readonly gapX?: Sx;
  readonly gapY?: Sx;
  /** Row only. */
  readonly rowAlign?: RowAlign;
  /** Salon: the engine's `lineWeight` ("Straight lines"). Left out: the engine's own. */
  readonly lineWeight?: number;
  /** An area run: arrange at this gap and keep it as the area's own, in the same undo step (the fit failure's retry). */
  readonly areaGap?: Sx;
  /**
   * A whole-wall, selection or group run: arrange at this gap and keep it as the wall's look gap (`look.gap`, with the
   * density it stands for), in the same undo step (the fit failure's retry). The run is at this gap; what is kept is
   * raised to the wall's minimum gap.
   * Ignored by area and shelf runs, and when `gap` is given.
   */
  readonly lookGap?: Sx;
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

/** The last result this session committed: what it was a run on, at which revision, and the undo step it committed. */
export interface ShownRun {
  readonly revision: number;
  readonly kind: LayoutScope['kind'];
  readonly key: string;
  /** The undo step the run committed. A step folded into another since (onboarding's "add and arrange") is not it. */
  readonly step: HistoryEntry | undefined;
  /** The wall as the run left it. */
  readonly doc: WallDoc;
}

export interface LayoutSession {
  run(scope: LayoutScope, mode: LayoutMode, options?: RunOptions): Promise<RunOutcome>;
  /** The last result this session committed, or null before the first. */
  shownRun(): ShownRun | null;
}

export const NOTHING_TO_ARRANGE = 'There are no unlocked pieces to arrange.';
export const NOTHING_SELECTED_TO_ARRANGE = 'None of the selected pieces can move: they are locked.';
/** The same three, when a TV in scope is why nothing can move: arranging never moves a TV, locked or not. */
export const NOTHING_TO_ARRANGE_TV = 'There are no pieces to move: arranging leaves TVs and locked pieces where they are.';
export const NOTHING_SELECTED_TO_ARRANGE_TV = 'None of the selected pieces can move: they are locked, or TVs, which arranging leaves where they are.';
export const NOTHING_IN_AREA_TO_ARRANGE_TV = 'There are no pieces in this area to move: arranging leaves TVs and locked pieces where they are.';
/** Kept here for the existing importers; they live in `doc/layoutMessages.ts`, which Fill the wall shares. */
export { AREA_ABOVE_CEILING_MARGIN, NO_LAYOUT_AREA };
export const GROUP_LOCKED = 'This group is locked, so its pieces stay where they are. Unlock it to arrange them.';
export const NOTHING_IN_GROUP_TO_ARRANGE = 'None of this group’s pieces can move: they are locked.';
export const SHELF_LOCKED = 'This shelf is locked, so its pieces stay where they are. Unlock it to arrange them.';
export const NOTHING_ON_SHELF_TO_ARRANGE = 'There are no unlocked pieces on this shelf to arrange.';
export const NOTHING_IN_AREA_TO_ARRANGE = 'There are no unlocked pieces in this area to arrange.';
export const INVALID_LAYOUT = 'The layout engine returned an invalid layout, so nothing was moved. Please report this.';
/** A climbing run with no band above the stairs to arrange in, or none of whose layouts survived the lift onto them. */
export const STAIRS_NO_ROOM = "There isn't enough room above the stairs for these pieces. Turn off Follow the stairs to hang them level.";

/**
 * The seed a run uses (A-16). A plain run of the mode last used repeats its stored seed, so
 * it reproduces the layout; a run of another mode starts from seed 0, the best-ranked
 * layout, and so does the first run of all. Shuffle is the stored seed plus one, in the
 * same mode; asked for in another mode, there is nothing to follow on from, so it is a
 * plain run.
 *
 * `poolSize` is how many different layouts the last result said there are (its
 * `variants.count`, which every mode reports). With it, Shuffle wraps: after the last layout comes the first again,
 * so the seed never runs past the pool and "Layout N of M" never shows N above M.
 */
export function seedFor(zone: Pick<LayoutZone, 'lastMode' | 'seed'>, mode: LayoutMode, shuffle: boolean, poolSize?: number): number {
  // A mode stored as Salon (an older doc) is Organic.
  if (runMode(zone.lastMode) !== runMode(mode)) return 0;
  if (!shuffle) return zone.seed;
  return poolSize !== undefined && poolSize > 0 ? (((zone.seed + 1) % poolSize) + poolSize) % poolSize : zone.seed + 1;
}

/**
 * What a run is on, within its kind: the pieces a selection run would move, a group's,
 * shelf's or area's id, nothing for the wall. Two runs with the same kind and key are runs on the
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
    // A keep-clear area is neither: `keepClearOf` names it.
    if (!reaches || o.role === 'void') continue;
    if (Object.hasOwn(doc.items, o.id)) pieces = true;
    else features = true;
  }
  return features && pieces ? 'both' : pieces ? 'pieces' : features ? 'features' : undefined;
}

/**
 * Whether a keep-clear area reaches into the zone of a blocked run: the message names it beside
 * the other blockers. The voids a climbing run steps the ceiling down with
 * (`stairs-ceiling:*`, see `flattenRequest`) are not keep-clear areas.
 */
export function keepClearOf(request: Pick<BuiltLayoutRequest, 'obstacles' | 'zone'>): boolean {
  const { zone } = request;
  return request.obstacles.some(
    (o) => o.role === 'void' && !o.id.startsWith('stairs-ceiling:') && o.rect.x < zone.x + zone.w && o.rect.x + o.rect.w > zone.x && o.rect.y < zone.y + zone.h && o.rect.y + o.rect.h > zone.y,
  );
}

/** What a blocked run was really up against: a climbing run's real obstacles and zone (its `tilt`), not the flattened ones. */
function realFrameOf(request: Pick<BuiltLayoutRequest, 'obstacles' | 'zone' | 'tilt'>): Pick<BuiltLayoutRequest, 'obstacles' | 'zone'> {
  return request.tilt === undefined ? request : { obstacles: [...request.tilt.obstacles], zone: request.tilt.zone };
}

/**
 * The seed each usable layout area starts from in a whole-wall run (see the header). `pools` is
 * how many layouts each area's last result said it has, by area id, for Shuffle to wrap on.
 */
export function areaSeedsFor(
  doc: WallDoc,
  mode: LayoutMode,
  shuffle: boolean,
  pools: Readonly<Record<string, number>>,
  shown?: ReadonlyArray<AreaShown & { readonly id: AreaId }>,
  runGap: Sx = doc.constraints.minGap,
): Record<string, number> {
  const usable = wallRunAreas(doc, mode, runGap);
  // Shuffle steps to the next combination of the areas' layouts when the result on show says every usable
  // area's pool and place (and each is following the mode Shuffle runs), and no two areas come close enough for one's
  // pieces to be obstacles in the other (`areasCanCombine`: then an area's pool depends on its neighbour's layout, and
  // "Layout k of N" would not be true); otherwise each area steps by one.
  if (shuffle && shown !== undefined && areasCanCombine(doc, runGap)) {
    const entries = usable.map(({ area }) => shown.find((entry) => entry.id === area.id));
    const known = entries.every((entry) => entry !== undefined);
    const following = usable.every(({ area }) => runMode(area.layoutMode ?? doc.zone.lastMode) === runMode(area.layoutMode ?? mode));
    const combo = known && following && entries.length > 0 ? areaCombo(entries as AreaShown[], mode) : null;
    if (combo !== null) {
      const seeds = comboSeeds((comboIndex(combo.indices, combo.pools) + 1) % comboCount(combo.pools), combo.pools);
      return Object.fromEntries(usable.map(({ area }, i) => [area.id, seeds[i] ?? 0]));
    }
  }
  return Object.fromEntries(
    usable.map(({ area }) => {
      const own = area.layoutMode;
      return [area.id, seedFor({ lastMode: own ?? doc.zone.lastMode, seed: area.layoutSeed }, own ?? mode, shuffle, pools[area.id])];
    }),
  );
}

/** The seeds to save on the areas after a whole-wall run (see the header): those an area's result is at, and the reset ones. */
function areaSeedsToWrite(runs: readonly AreaRun[], outcomes: readonly AreaOutcome[], fallback: number): Array<{ id: string; seed: number }> {
  return runs.flatMap((run, i) => {
    const outcome = outcomes[i];
    if (outcome !== undefined && outcome.pieces > 0) return [{ id: run.id, seed: outcome.variants?.index ?? run.spec.seed ?? fallback }];
    return run.ownMode ? [] : [{ id: run.id, seed: 0 }];
  });
}

/** The smallest gap among the areas that got pieces; `fallback` when none did. */
function smallestGapUsed(runs: readonly AreaRun[], outcomes: readonly AreaOutcome[], fallback: Sx): Sx {
  const used = runs.flatMap((run, i) => ((outcomes[i]?.pieces ?? 0) > 0 ? [run.minGap] : []));
  return used.length === 0 ? fallback : sx(Math.min(...used));
}

const isAreasFailure = (result: LayoutFailure): result is AreasFailure => 'areaId' in result;

/**
 * What a failed areas run adds to the fit failure: the area that could not be arranged, or the
 * pieces that fit no area at all. A "gap that fits" the area's own gap overrules is not offered.
 */
function areasFailure(request: BuiltLayoutRequest, result: AreasFailure): Partial<LayoutFitFailure> {
  const blocks = request.blocks.filter((block) => result.unplaced.includes(block.id));
  const pieces = blocks.reduce((n, block) => n + block.members.length, 0);
  if (result.areaId === null) return { tooBigForAnyArea: pieces > 0 ? pieces : request.items.length };
  const run = request.areas?.find((candidate) => candidate.id === result.areaId);
  return {
    areaName: run?.name ?? 'this area',
    ...(pieces > 0 ? { pieces } : {}),
    ...(run?.spec.gap === undefined ? {} : { gapThatFits: null }),
  };
}

export function createLayoutSession(deps: LayoutSessionDeps): LayoutSession {
  const { doc, ui, runLayout } = deps;
  const now = deps.now ?? (() => Date.now());
  const reportInvalid = deps.reportInvalid ?? ((message, details) => console.error(message, details));
  /** Counts runs, so a run that is no longer the newest leaves the panel's state alone. */
  let current = 0;

  /**
   * The run whose result the UI is showing: what kind of scope it had, on what, and the
   * mode and seed it ended on. `revision` ties it to that result (`layout.revision`). `base` is the wall the series
   * of runs started from: a plain run's own starting wall, kept through the Shuffles that follow it, so each Shuffle
   * hands the engine the same starting positions and reading order and so walks one pool (as Fill's `baseDoc`).
   */
  let shown: {
    readonly revision: number;
    readonly kind: LayoutScope['kind'];
    readonly key: string;
    readonly mode: LayoutMode;
    readonly seed: number;
    readonly step: HistoryEntry | undefined;
    readonly doc: WallDoc;
    readonly base: WallDoc;
    /** The run would have climbed the stairs but hung level (`LayoutRequestOptions.level`): its Shuffles do too. */
    readonly level: boolean;
  } | null = null;

  const keyOf = (scope: LayoutScope): string => layoutScopeKey(doc.getState().doc, scope);

  /** Whose inspector the run reports in: the group's, the shelf's or the area's. Undefined for a run on the wall. */
  const ownerOf = (scope: LayoutScope): LayoutRunOwner | undefined => (scope.kind === 'group' || scope.kind === 'shelf' || scope.kind === 'area' ? scope.id : undefined);

  function commit(
    request: BuiltLayoutRequest,
    mode: LayoutMode,
    seed: number,
    placements: ReadonlyArray<{ id: string; x: Sx; y: Sx }>,
    areaGap: Sx | undefined,
    areaSeeds: ReadonlyArray<{ readonly id: string; readonly seed: number }> = [],
    modes?: readonly LayoutMode[],
    keptLookGap?: Sx,
    from?: WallDoc['items'],
  ): void {
    const { opts, scope } = request;
    const gridGap = mode === 'grid' && opts.gapX !== undefined && opts.gapY !== undefined ? { x: opts.gapX, y: opts.gapY } : null;
    const moves = memberPlacements(request, placements);
    const group = scope.kind === 'group' ? groupOf(doc.getState().doc, scope.id) : undefined;
    const shelf = scope.kind === 'shelf' ? shelfOf(doc.getState().doc, scope.id) : undefined;
    const area = scope.kind === 'area' ? areaOf(doc.getState().doc, scope.id) : undefined;
    const label = shelf !== undefined ? `Arrange pieces along ${itemName(shelf)}` : layoutCommitLabel(request.movable.length, mode, group?.name, area?.name, modes);
    doc.getState().commit(label, (draft) => {
      // A block's move goes to each of its members: a group's pieces keep their places in it.
      // A Shuffle's moves are from where the series started (`from`), not from the arrangement on show.
      for (const move of moves) {
        const item = draft.items[move.id];
        if (item === undefined) continue;
        const start = from?.[move.id]?.rect ?? item.rect;
        item.rect.x = sx(start.x + move.dx);
        item.rect.y = sx(start.y + move.dy);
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
      // A gap asked for as the wall's look gap (the retry) is kept with the result.
      if (keptLookGap !== undefined) draft.look = { ...draft.look, gap: keptLookGap, density: densityOf(keptLookGap) };
      if (scope.kind === 'group') {
        // GROUP-3: the group carries its own mode and seed; the wall's are left alone.
        const target = draft.groups[scope.id];
        if (target !== undefined) {
          target.layoutMode = mode;
          target.layoutSeed = seed;
        }
        return;
      }
      if (scope.kind === 'area') {
        // The area carries its own mode and seed too; the wall's are left alone.
        const target = draft.areas[scope.id];
        if (target !== undefined) {
          target.layoutMode = mode;
          target.layoutSeed = seed;
          // A gap asked for as the area's own (the retry) is kept with the result.
          if (areaGap !== undefined) target.gap = areaGap;
        }
        return;
      }
      // A run on a selection is a one-off: only a whole-wall run is what the wall remembers.
      if (scope.kind !== 'wall') return;
      draft.zone.lastMode = mode;
      draft.zone.seed = seed;
      draft.zone.gridGap = gridGap;
      // A run over layout areas: each area carries its own seed.
      for (const { id, seed: areaSeed } of areaSeeds) {
        const target = draft.areas[id as AreaId];
        if (target !== undefined) target.layoutSeed = areaSeed;
      }
    });
  }

  return {
    shownRun() {
      return shown === null ? null : { revision: shown.revision, kind: shown.kind, key: shown.key, step: shown.step, doc: shown.doc };
    },
    async run(scope, asked, options = {}) {
      const mine = ++current;
      const before = doc.getState();
      // A stored Salon (an older doc's area or group, say) runs as Organic.
      const mode = runMode(asked);
      // The look's gap, unless the run asks for one; a shelf run spaces at the shelf's own gap.
      // The retry's gap: the run is at it, as the fit failure offered, and it is kept as the look's gap, raised to the
      // wall's minimum gap, as the look's gap always is.
      const retryGap = options.gap === undefined && scope.kind !== 'shelf' && scope.kind !== 'area' ? options.lookGap : undefined;
      const keptLookGap = retryGap === undefined ? undefined : lookGap({ ...before.doc.look, gap: retryGap }, before.doc.constraints.minGap);
      const runGap = options.gap ?? retryGap ?? (scope.kind === 'shelf' ? undefined : lookGap(before.doc.look, before.doc.constraints.minGap));
      const atLeastMinGap = (gap: Sx): Sx => (gap < before.doc.constraints.minGap ? before.doc.constraints.minGap : gap);
      const groupId = ownerOf(scope);
      const tag = groupId === undefined ? {} : { groupId };
      const group = scope.kind !== 'group' ? undefined : groupOf(before.doc, scope.id);
      const area = scope.kind !== 'area' ? undefined : areaOf(before.doc, scope.id);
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
              : scope.kind === 'area'
                ? { lastMode: area?.layoutMode ?? null, seed: area?.layoutSeed ?? 0 }
                : { lastMode: group?.layoutMode ?? null, seed: group?.layoutSeed ?? 0 };
      // The pool size is that result's: never one from another kind of run, whose pool is not this one.
      const poolSize = same !== null && last.status === 'done' && runMode(last.summary.mode) === mode ? last.summary.variants?.count : undefined;
      const seed = seedFor(stored, mode, options.shuffle === true, poolSize);
      // A Shuffle of the arrangement on show starts from where that series started, so its starting positions and reading
      // order, and so its pool, are the first run's (and the engine's memo hits). A plain run starts from the wall as it is.
      const base = same !== null && options.shuffle === true ? same.base : before.doc;
      const startDoc = base === before.doc ? before.doc : { ...before.doc, items: base.items };
      // A whole-wall run over layout areas: each area's own seed, and the pool its last result had. Worked out from the wall
      // the request is built from (`startDoc`), so the two agree on whether the areas count (`wallRunAreas`).
      const pools: Record<string, number> = {};
      if (same !== null && last.status === 'done') for (const entry of last.summary.areas ?? []) if (entry.variants !== undefined) pools[entry.id] = entry.variants.count;
      const areaSeeds = scope.kind === 'wall' ? areaSeedsFor(startDoc, mode, options.shuffle === true, pools, same !== null && last.status === 'done' ? last.summary.areas : undefined, runGap ?? before.doc.constraints.minGap) : undefined;
      const fail = (failMode: LayoutMode, message: string): void => {
        ui.getState().setLayout({ status: 'error', mode: failMode, message, revision: doc.getState().revision, ...tag });
      };
      // A run that would climb the stairs but cannot place the pieces climbing hangs them level instead (`level`), and
      // says so. A Shuffle of a series that hung level stays level, without trying to climb first each time.
      let level = same !== null && options.shuffle === true && same.level === true;
      const buildRequest = (): LayoutRequestResult => buildLayoutRequest(startDoc, scope, {
        mode,
        seed,
        ...(runGap === undefined ? {} : { gap: runGap }),
        // Grid's own horizontal and vertical gaps (the panel's) are never under the wall's minimum gap.
        ...(options.gapX === undefined ? {} : { gapX: atLeastMinGap(options.gapX) }),
        ...(options.gapY === undefined ? {} : { gapY: atLeastMinGap(options.gapY) }),
        ...(options.rowAlign === undefined ? {} : { rowAlign: options.rowAlign }),
        ...(options.lineWeight === undefined ? {} : { lineWeight: options.lineWeight }),
        ...(options.areaGap === undefined || scope.kind !== 'area' ? {} : { areaGap: options.areaGap }),
        ...(areaSeeds === undefined ? {} : { areaSeeds }),
        ...(level ? { level: true } : {}),
      });
      let built = buildRequest();
      // Stairs that leave no room to climb above them: the pieces can still hang level, with the stairs kept clear.
      if (!built.ok && built.reason === 'stairs-no-room') {
        level = true;
        built = buildRequest();
      }
      if (!built.ok) {
        const request = built;
        const tv = request.reason === 'nothing-to-arrange' && request.tvsInScope > 0;
        const message =
          request.reason === 'stairs-no-room'
            ? STAIRS_NO_ROOM
            : request.reason === 'no-layout-area'
              ? NO_LAYOUT_AREA
              : request.reason === 'area-above-ceiling'
                ? AREA_ABOVE_CEILING_MARGIN
                : request.reason === 'group-locked'
                  ? GROUP_LOCKED
                  : request.reason === 'shelf-locked'
                    ? SHELF_LOCKED
                    : scope.kind === 'shelf'
                      ? NOTHING_ON_SHELF_TO_ARRANGE
                      : scope.kind === 'selection'
                        ? tv
                          ? NOTHING_SELECTED_TO_ARRANGE_TV
                          : NOTHING_SELECTED_TO_ARRANGE
                        : scope.kind === 'group'
                          ? NOTHING_IN_GROUP_TO_ARRANGE
                          : scope.kind === 'area'
                            ? tv
                              ? NOTHING_IN_AREA_TO_ARRANGE_TV
                              : NOTHING_IN_AREA_TO_ARRANGE
                            : tv
                              ? NOTHING_TO_ARRANGE_TV
                              : NOTHING_TO_ARRANGE;
        fail(mode, message);
        return 'nothing';
      }

      ui.getState().setLayout({ status: 'running', mode, since: now(), ...tag });
      let request: BuiltLayoutRequest = built;
      let outcome: LayoutOutcome;
      for (;;) {
        const job: LayoutJob =
          request.areas !== undefined
            ? { items: request.items, obstacles: request.obstacles, areas: request.areas.map((run) => run.spec), opts: request.opts }
            : request.tilt === undefined
              ? { items: request.items, obstacles: request.obstacles, zone: request.zone, opts: request.opts }
              : { items: request.items, obstacles: request.obstacles, zone: request.zone, opts: request.opts, tilt: request.tilt };
        outcome = await runLayout(job);
        // A climbing run that could not place the pieces (as one group they do not fit, at any gap, or no layout survived
        // the lift): the same run once more, level. Anything else, including a newer run or an edit meanwhile, goes on below.
        const climbFailed = request.tilt !== undefined && mine === current && !isSuperseded(outcome) && outcome.ok && !isAreasDone(outcome) && !outcome.result.ok;
        if (!climbFailed || doc.getState().revision !== before.revision) break;
        level = true;
        const again = buildRequest();
        if (!again.ok) break;
        request = again;
      }

      // A newer run owns the panel now; this one says nothing.
      if (mine !== current) return 'superseded';
      // A job this session did not start (a fill) took the worker: nothing else will clear "running".
      if (isSuperseded(outcome)) {
        ui.getState().setLayout({ status: 'idle' });
        return 'superseded';
      }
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

      // An areas job is answered with an `AreasResult`, a zone job with a `LayoutResult`.
      if (isAreasDone(outcome) !== (request.areas !== undefined)) {
        fail(mode, describeEngineError(mode, 'the layout worker answered a different kind of job.'));
        return 'error';
      }
      const result: LayoutResult | AreasResult = isAreasDone(outcome) ? outcome.areas : outcome.result;
      const { items, obstacles, zone, opts, tilt } = request;
      const gaps: LayoutGaps = {
        gap: opts.gap,
        ...(opts.gapX !== undefined && opts.gapY !== undefined ? { gapX: opts.gapX, gapY: opts.gapY } : {}),
        ...(opts.rowAlign === undefined ? {} : { rowAlign: opts.rowAlign }),
      };
      if (!result.ok) {
        // A climbing run none of whose layouts survived the lift onto the stairs: there is no gap or size to suggest.
        if (result.reason === 'stairs') {
          fail(mode, STAIRS_NO_ROOM);
          return 'failed';
        }
        const only = request.blocks.length === 1 ? request.blocks[0] : undefined;
        const onlyItem = only === undefined ? undefined : before.doc.items[only.id as keyof typeof before.doc.items];
        const pieceLabel = only === undefined ? undefined : onlyItem !== undefined ? itemName(onlyItem) : groupOf(before.doc, only.id)?.name;
        const blockers = result.reason === 'blocked' ? blockersOf(before.doc, realFrameOf(request)) : undefined;
        const keepClear = result.reason === 'blocked' && keepClearOf(realFrameOf(request));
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
            ...(area === undefined ? {} : { areaName: area.name }),
            ...(request.areas === undefined || !isAreasFailure(result) ? {} : areasFailure(request, result)),
            ...(pieceLabel === undefined ? {} : { pieceLabel }),
            ...(blockers === undefined ? {} : { blockers }),
            ...(keepClear ? { keepClear } : {}),
          },
        });
        return 'failed';
      }

      // The engine's contract, checked again on this side of the worker before anything moves.
      // A climbing run's placements were lifted onto the stairs: they answer to the real frame the tilt carries.
      const violations: Violation[] =
        request.areas !== undefined && 'assignment' in result
          ? validateAreasResult(items, obstacles, request.areas, result)
          : tilt !== undefined
            ? validatePlacements(items, result.placements, tilt.obstacles, tilt.zone, tilt.gap)
            : validatePlacements(items, result.placements, obstacles, zone, request.minItemGap);
      if (violations.length > 0) {
        reportInvalid('Auto-distribute: the engine returned an invalid layout; nothing was committed.', {
          violations,
          request: { items, obstacles, zone, opts, areas: request.areas?.map((run) => run.spec) },
          placements: result.placements,
        });
        fail(mode, INVALID_LAYOUT);
        return 'invalid';
      }

      // A group run goes back over the group's old center, if it can (A-15).
      const placements = recenterOnBox(request, result.placements, selectLayoutArea(before.doc));
      // Over layout areas, what each got; otherwise this is a plain result.
      const perArea = 'assignment' in result ? areaOutcomes(request.areas ?? [], result) : undefined;
      const single = 'assignment' in result ? undefined : result;
      // The seed kept is where this layout sits in the pool, so it never runs past the pool's size.
      // Over layout areas the wall's own seed is not used (each area keeps its own), so it is not advanced: Shuffle would
      // otherwise leave a large one behind for the first plain run once the areas are gone. It goes back to 0, the best layout.
      const kept = perArea !== undefined ? 0 : single?.variants === undefined ? seed : single.variants.index;
      // Every piece where it hung before the run: a person would see nothing happen, so the summary says why.
      const unchanged = placements.length > 1 && placements.every((p) => {
        const item = before.doc.items[p.id as ItemId];
        return item !== undefined && item.rect.x === p.x && item.rect.y === p.y;
      });
      const modes = perArea === undefined ? undefined : [...new Set(perArea.filter((outcome) => outcome.pieces > 0).map((outcome) => outcome.mode))];
      commit(request, mode, kept, placements, scope.kind === 'area' ? options.areaGap : undefined, perArea === undefined ? [] : areaSeedsToWrite(request.areas ?? [], perArea, seed), modes, keptLookGap, base === before.doc ? undefined : base.items);
      const after = doc.getState();
      // The gap really used: the one asked for, rounded up to the grid the pieces were placed on.
      // Over layout areas, the one asked for is the smallest own gap among the areas that got pieces.
      const sizes = new Map(items.map((item) => [item.id, item]));
      const used = gapUsed(
        perArea === undefined ? request.minItemGap : smallestGapUsed(request.areas ?? [], perArea, request.minItemGap),
        opts.quantum ?? 1,
        placements.flatMap((p) => {
          const size = sizes.get(p.id);
          return size === undefined ? [] : [{ x: p.x, y: p.y, w: size.w, h: size.h }];
        }),
      );
      // A result that moved nothing commits no step: the step on top is someone else's, not this run's.
      shown = { revision: after.revision, kind: scope.kind, key, mode, seed: kept, step: after.revision !== before.revision ? after.undoStack.at(-1) : undefined, doc: after.doc, base, level };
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
          ...(scope.kind === 'area' ? { areaId: scope.id } : {}),
          pieces: items.length,
          lockedLeft: request.lockedInScope,
          ...(request.tvsInScope > 0 ? { tvsLeft: request.tvsInScope } : {}),
          ...used,
          // Pieces on one shelf go by the shelf's gap, which is the one they were just spaced at.
          minGap: scope.kind === 'shelf' ? request.minItemGap : after.doc.constraints.minGap,
          centerlineHeight: after.doc.constraints.centerlineHeight,
          // A row on a shelf is held to the shelf, not to the centerline: that is not news.
          warnings: single === undefined ? [] : scope.kind === 'shelf' ? single.warnings.filter((warning) => warning.code !== 'off-centerline') : single.warnings,
          ...(single?.variants === undefined ? {} : { variants: single.variants }),
          ...(perArea === undefined ? {} : { areas: perArea }),
          ...(request.skippedAreas === undefined ? {} : { skippedAreas: true }),
          // The full-wall rule left the areas out: the wall was arranged as one space, as the fill hung it.
          ...(scope.kind === 'wall' && request.areas === undefined && usableAreas(startDoc).length > 0 ? { acrossAreas: true } : {}),
          ...(request.areasAboveCeiling === undefined ? {} : { skippedAboveCeiling: request.areasAboveCeiling }),
          // Set only for a run that would have climbed the stairs.
          ...(level ? { leveled: true } : {}),
          ...(unchanged ? { unchanged: true } : {}),
          scope: { kind: scope.kind, key },
        },
      });
      return 'committed';
    },
  };
}
