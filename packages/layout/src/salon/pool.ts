/**
 * The pool: every variant packed, scored, de-duplicated and ranked.
 *
 * 1. Make the banded layouts (banded.ts), then pack each greedy variant
 *    (pack.ts). A variant that leaves a frame out is dropped; the smallest
 *    left-out set is remembered for the failure report.
 * 2. Drop exact repeats: layouts with the same canonical key (canonical.ts).
 * 3. Score the rest (score.ts) and sort by rank, best first: the score, with a
 *    greedy layout's multiplied by `GREEDY_HANDICAP`. The sort is stable, so
 *    equal ranks keep the order the layouts were made in.
 *    Beside or around a staying piece, layouts with a frame under the piece are
 *    then dropped, unless every layout has one (`clearOfPiece`).
 *    A thin pool (fewer than `POOL_MIN_DISTINCT` looks, up to `EXTEND_UNTIL`
 *    frames) packs as many variants again (`extensionCount`); their layouts are
 *    ranked the same way but behind the first ones, so an extension never
 *    changes what the first shuffles show, only adds to the end.
 * 4. Walk down the list and keep a layout only if it does not look like one
 *    already kept (70% of its frame area in the same place), until 16 are kept.
 *
 * The caller's seed then picks `pool[seed mod size]`: seed 0 is the best
 * layout and each next seed is the next best one that looks different.
 *
 * `firstFit` is the cheap question the failure report asks many times: does
 * any of the first few variants, or a fallback, place every frame?
 *
 * Both draw on budgets of candidate evaluations (tuning.ts); the banded layouts have their own, in trial moves. Variants run in
 * order until the budget is spent, so a call's cost is bounded for any input
 * and never depends on how fast the machine is.
 */
import type { LayoutItem } from '../types';
import { bandedLayouts } from './banded';
import type { PlacedItem } from './blocks';
import { boundsOf, right, top, type Box } from './box';
import { canonicalKey, similarity } from './canonical';
import { pack, packOnce, type Packed } from './pack';
import type { Env, Plan } from './plan';
import { scoreLayout, type Score } from './score';
import {
  BAND_EVALUATIONS,
  CALL_EVALUATIONS,
  CENTRE_WARN,
  FALLBACK_EVALUATIONS,
  FIT_VARIANTS,
  GREEDY_HANDICAP,
  POOL_MIN_DISTINCT,
  POOL_SIZE,
  RANK_STEP,
  SAME_LOOK,
  SAME_LOOK_GAPS,
} from './tuning';
import { extensionCount, fallbackVariants, makeVariants, variantCount, type Variant } from './variants';

export interface Ranked {
  readonly frames: readonly PlacedItem[];
  readonly score: Score;
  readonly key: string;
  /** Made by the banded generator (banded.ts) rather than the greedy packer. */
  readonly banded: boolean;
  /**
   * What the pool is sorted by: the score's total, times `GREEDY_HANDICAP` for a greedy layout; lowered to just under
   * another layout's when a pool rule moves it behind that one (`centredFirst`, the extension in `rankAll`).
   */
  readonly rank: number;
}

export interface Pool {
  /** Distinct layouts, best first. Empty when no variant placed every frame. */
  readonly layouts: Ranked[];
  /** The frames left out by the variant that came closest; empty when a layout was found. */
  readonly unplaced: readonly LayoutItem[];
  /**
   * True when no layout was found and a budget ran out first: the frames may well fit, there were
   * just too many of them to find out.
   */
  readonly exhausted: boolean;
}

/** Best first, skipping any layout that looks like one already kept. `layouts` must be sorted. */
export function distinct(layouts: readonly Ranked[], tolerance: number): Ranked[] {
  const kept: Ranked[] = [];
  for (const cand of layouts) {
    if (kept.length >= POOL_SIZE) break;
    if (kept.every((k) => similarity(cand.frames, k.frames, tolerance) < SAME_LOOK)) kept.push(cand);
  }
  return kept;
}

/** Packs the variants in order with `packer` until the budget is spent or `each` returns true. Returns whether it did. */
function packEach(
  env: Env,
  plan: Plan,
  variants: readonly Variant[],
  budget: { left: number },
  each: (packed: Packed) => boolean,
  packer: typeof pack = pack,
): boolean {
  for (const variant of variants) {
    if (budget.left <= 0) return false;
    const packed = packer(env, plan, variant, budget.left);
    budget.left -= packed.evaluations;
    if (each(packed)) return true;
  }
  return false;
}

/** `items` must not be empty. */
export function buildPool(env: Env, plan: Plan, items: readonly LayoutItem[]): Pool {
  const all = rankAll(env, plan, items);
  return { ...all, layouts: distinct(all.layouts, lookTolerance(env)) };
}

/** Every distinct layout the call found, best first, before look-alikes are dropped. `items` must not be empty. */
export function rankAll(env: Env, plan: Plan, items: readonly LayoutItem[]): Pool {
  const layouts: Ranked[] = [];
  let banded = true;
  const seen = new Set<string>();
  let unplaced: readonly LayoutItem[] = items;
  const collect = (packed: Packed): boolean => {
    if (packed.unplaced.length > 0) {
      if (packed.unplaced.length < unplaced.length) unplaced = packed.unplaced;
      return false;
    }
    const key = canonicalKey(packed.frames);
    if (!seen.has(key)) {
      seen.add(key);
      const score = scoreLayout(packed.frames, env, plan);
      layouts.push({ frames: packed.frames, score, key, banded, rank: score.total * (banded ? 1 : GREEDY_HANDICAP) });
    }
    return false;
  };
  for (const frames of bandedLayouts(env, plan, items, { left: BAND_EVALUATIONS })) {
    collect({ frames, unplaced: [], evaluations: 0 });
  }
  banded = false;
  const budget = { left: CALL_EVALUATIONS };
  const k = variantCount(items.length);
  packEach(env, plan, makeVariants(env, plan, items, k), budget, collect);
  if (layouts.length === 0) {
    const reserve = { left: FALLBACK_EVALUATIONS };
    packEach(env, plan, fallbackVariants(env, items), reserve, collect);
    if (layouts.length === 0) return { layouts, unplaced, exhausted: budget.left <= 0 || reserve.left <= 0 };
  }
  const made = layouts.length;
  let ranked = rankRules(layouts, made, plan);
  const more = extensionCount(items.length);
  if (more > 0 && distinct(ranked, lookTolerance(env)).length < POOL_MIN_DISTINCT) {
    // A thin pool: pack the next variants of the same fixed sequence. Their layouts rank behind the first ones.
    packEach(env, plan, makeVariants(env, plan, items, k + more).slice(k), budget, collect);
    ranked = rankRules(layouts, made, plan);
  }
  return { layouts: ranked, unplaced: [], exhausted: false };
}

/** How far apart two frames' centres may be and still count as the same spot when look-alikes are judged. */
function lookTolerance(env: Env): number {
  return SAME_LOOK_GAPS * env.gap + env.q;
}

const byRank = (layouts: readonly Ranked[]): Ranked[] => [...layouts].sort((a, b) => b.rank - a.rank);

/**
 * The pool's order: the layouts made first (`layouts[0..made)`), sorted by rank (stable: equal ranks keep the order
 * made), then the extension's (`layouts[made..]`), sorted the same way, and the plan's rules applied over both.
 */
function rankRules(layouts: readonly Ranked[], made: number, plan: Plan): Ranked[] {
  const head = byRank(layouts.slice(0, made));
  const first = plan.mode === 'region' ? centredFirst(head, plan) : head;
  // An extension layout's rank is held under the last first layout's, so the pool stays sorted by rank.
  const floor = first[first.length - 1]!.rank;
  const tail = byRank(layouts.slice(made)).map((l, j) => {
    const cap = floor * (1 - RANK_STEP * (j + 1));
    return l.rank <= cap ? l : { ...l, rank: cap };
  });
  return plan.mode === 'region' ? [...first, ...tail] : clearOfPiece([...first, ...tail], plan);
}

/** Frames lying under the box: within its width and below its top. */
function underCount(frames: readonly PlacedItem[], p: Box): number {
  let n = 0;
  for (const f of frames) if (f.x < right(p) && right(f) > p.x && f.y < top(p)) n++;
  return n;
}

/**
 * Beside or around a staying piece (role 'piece': a locked frame, a TV outside the run), a layout with a frame under the
 * piece is offered only when there is no other: when at least one layout has nothing under it, those that do are
 * dropped, the rest keeping their order. When every layout has one, all are kept (an over-full area: the frames do not
 * fit above and beside the piece). Region plans have no piece and are left alone.
 */
export function clearOfPiece(layouts: readonly Ranked[], plan: Plan): Ranked[] {
  const c = plan.center;
  if (plan.mode === 'region' || c === null || c.piece !== true) return [...layouts];
  const clear = layouts.filter((l) => underCount(l.frames, c.box) === 0);
  return clear.length > 0 ? clear : [...layouts];
}

/** How far a layout's bounding box sits off the plan's axis. */
function axisOff(frames: readonly PlacedItem[], plan: Plan): number {
  const bb = boundsOf(frames)!;
  return Math.abs(bb.x + bb.w / 2 - plan.axisX);
}

/**
 * Region plans (Task 8 review): a banded layout pushed off the axis (a cluster slid sideways past a switch) may not
 * rank ahead of the best greedy layout when it sits more than `CENTRE_WARN` further off the axis than that one: the
 * owner's first rule is equal edge gaps, so a centred layout leads a lined one. Each such banded layout's rank is set
 * just under the greedy layout's, the banded layouts keeping their order among themselves; `layouts` must be sorted, and
 * comes back sorted by rank.
 */
export function centredFirst(layouts: readonly Ranked[], plan: Plan): Ranked[] {
  const lead = layouts.findIndex((l) => !l.banded);
  if (lead <= 0) return [...layouts];
  const greedy = layouts[lead]!;
  const limit = axisOff(greedy.frames, plan) + CENTRE_WARN;
  let k = 0;
  const out = layouts.map((l, i) => {
    if (i >= lead || axisOff(l.frames, plan) <= limit) return l;
    k++;
    // Just under the greedy layout, in their own order: the first capped one highest.
    return { ...l, rank: greedy.rank * (1 - RANK_STEP * k) };
  });
  return out.sort((a, b) => b.rank - a.rank);
}

/**
 * True when one of the first `FIT_VARIANTS` variants or a fallback places every
 * frame within the budget. `buildPool` runs the same variants with at least as
 * much budget, so true here means a real call finds a layout. A variant cut
 * short by the budget counts as not fitting: this errs on the side of
 * promising nothing.
 *
 * Each variant is packed once (`packOnce`), never re-packed: whether the frames
 * fit does not depend on where the cluster's centre ends, and `pack` starts
 * with this same packing, so a fit here is a fit there. A re-pack would only
 * spend the failure report's budgets on a layout it throws away. In the real
 * call a variant may cost up to `REPACKS` + 1 packings (three, with two
 * re-packs), but a re-pack follows only a packing that placed every frame, and
 * that packing is already a layout: so a variant that fits here fits there on
 * its first packing, and one that does not fit is packed once there as here.
 * The promise therefore needs only `CALL_EVALUATIONS` at least the largest fit
 * budget (tuning.ts), not a multiple of it.
 */
export function firstFit(env: Env, plan: Plan, items: readonly LayoutItem[], budget: { left: number }): boolean {
  const placedAll = (packed: Packed): boolean => packed.unplaced.length === 0;
  const first = makeVariants(env, plan, items, Math.min(FIT_VARIANTS, variantCount(items.length)));
  return (
    packEach(env, plan, first, budget, placedAll, packOnce) ||
    packEach(env, plan, fallbackVariants(env, items), budget, placedAll, packOnce)
  );
}
