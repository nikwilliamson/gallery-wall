/**
 * The pool: every variant packed, scored, de-duplicated and ranked.
 *
 * 1. Make the banded layouts (banded.ts), then pack each greedy variant
 *    (pack.ts). A variant that leaves a frame out is dropped; the smallest
 *    left-out set is remembered for the failure report.
 * 2. Drop exact repeats: layouts with the same canonical key (canonical.ts).
 * 3. Score the rest (score.ts) and sort by rank, best first: the score, with a
 *    greedy layout's multiplied by `GREEDY_HANDICAP`; equal ranks are ordered by
 *    canonical key.
 *    Beside or around a staying piece, layouts with a frame under the piece are
 *    then dropped, unless every layout has one (`clearOfPiece`), and so are
 *    layouts with a frame standing apart from the rest (`heldTogether`).
 *    A thin pool (fewer than `POOL_MIN_DISTINCT` looks, up to `EXTEND_UNTIL`
 *    frames) packs as many variants again (`extensionCount`); their layouts are
 *    ranked the same way but behind the first ones. `clearOfPiece` and
 *    `heldTogether` then run over both batches, so when the first batch has no
 *    layout clear of the piece, or none held together, an extension layout can
 *    lead the pool; otherwise an extension only adds to the end.
 * 4. Walk down the list and keep a layout only if it does not look like one
 *    already kept (70% of its frame area in the same place), until 16 are kept.
 * 5. After the first layout, a centred one with a frame at knee height moves
 *    behind the last centred one without (`cleanFirst`).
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
import { boundsOf, grow, underPiece } from './box';
import { canonicalKey, similarity } from './canonical';
import { pack, packOnce, type Packed } from './pack';
import { compositionCentreY } from './centre';
import type { Env, Plan } from './plan';
import { scoreLayout, together, type Score } from './score';
import {
  BAND_EVALUATIONS,
  CALL_EVALUATIONS,
  CENTRE_WARN,
  FALLBACK_EVALUATIONS,
  FIT_VARIANTS,
  GREEDY_HANDICAP,
  HELD_SLACK,
  LOW_REACH,
  POOL_KEEP,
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
  /** Made by a thin pool's extension (`extensionCount`), not by the first batch of variants. */
  readonly extension?: boolean;
  /**
   * What the pool is sorted by: the score's total, times `GREEDY_HANDICAP` for a greedy layout; lowered to just under
   * another layout's when a pool rule moves it behind that one (`centredFirst`, the extension in `rankAll`).
   */
  readonly rank: number;
  /** Set when a pool rule lowered `rank` to move the layout behind another (`behind`, `centredFirst`, `cleanFirst`). */
  readonly moved?: boolean;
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
  return { ...all, layouts: cleanFirst(distinct(all.layouts, lookTolerance(env)), env) };
}

/** Every distinct layout the call found, best first, before look-alikes are dropped. `items` must not be empty. */
export function rankAll(env: Env, plan: Plan, items: readonly LayoutItem[]): Pool {
  const layouts: Ranked[] = [];
  let banded = true;
  let extension = false;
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
      // `pack` has scored a region plan's greedy layout already (its re-pack compares scores): that score is carried.
      const score = packed.score ?? scoreLayout(packed.frames, env, plan);
      const rank = score.total * (banded ? 1 : GREEDY_HANDICAP);
      layouts.push(extension ? { frames: packed.frames, score, key, banded, rank, extension } : { frames: packed.frames, score, key, banded, rank });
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
  let ranked = rankRules(layouts, made, env, plan);
  const more = extensionCount(items.length);
  if (more > 0 && distinct(ranked, lookTolerance(env)).length < POOL_MIN_DISTINCT) {
    // A thin pool: pack the next variants of the same fixed sequence. Their layouts rank behind the first ones (but see `rankRules`).
    extension = true;
    packEach(env, plan, makeVariants(env, plan, items, k + more).slice(k), budget, collect);
    ranked = rankRules(layouts, made, env, plan);
  }
  return { layouts: ranked, unplaced: [], exhausted: false };
}

/** How far apart two frames' centres may be and still count as the same spot when look-alikes are judged. */
function lookTolerance(env: Env): number {
  return SAME_LOOK_GAPS * env.gap + env.q;
}

/** The final tie-break of the pool's sorts: the canonical key, unique within a call. */
const byKey = (a: Ranked, b: Ranked): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const byRank = (layouts: readonly Ranked[]): Ranked[] => [...layouts].sort((a, b) => b.rank - a.rank || byKey(a, b));

/**
 * The pool's order: the layouts made first (`layouts[0..made)`), sorted by rank (ties by key), then the
 * extension's (`layouts[made..]`), sorted the same way, and the plan's rules applied over both. Because `clearOfPiece` and
 * `heldTogether` filter the two batches together, an extension layout leads when no first-batch layout passes them.
 */
function rankRules(layouts: readonly Ranked[], made: number, env: Env, plan: Plan): Ranked[] {
  const head = byRank(layouts.slice(0, made));
  const first = plan.mode === 'region' ? centredFirst(head, plan) : head;
  const all = behind(first, byRank(layouts.slice(made)));
  return plan.mode === 'region' ? all : heldTogether(clearOfPiece(all, plan), env, plan);
}

/**
 * `head` then `tail`, each layout of `tail` with its rank held just under the last of `head` (`RANK_STEP` apart, in
 * their own order) when it is higher, so the pool stays sorted by rank. Both must be sorted; `head` must not be empty.
 */
function behind(head: readonly Ranked[], tail: readonly Ranked[]): Ranked[] {
  const floor = head[head.length - 1]!.rank;
  return [
    ...head,
    ...tail.map((l, j) => {
      const cap = floor * (1 - RANK_STEP * (j + 1));
      return l.rank <= cap ? l : { ...l, rank: cap, moved: true };
    }),
  ];
}

/**
 * Whether a layout's frames make one group: every frame within the gap plus `HELD_SLACK` gaps of another in its group
 * (`together`). Around a centerpiece the piece's keep-out joins the groups it reaches, as the blocks either side are one
 * composition through it; beside a piece it does not, since frames above the piece and frames beside it that do not meet
 * read as two groups.
 */
function inOneGroup(frames: readonly PlacedItem[], env: Env, plan: Plan): boolean {
  const reach = env.gap + HELD_SLACK * env.gap + env.q;
  const c = plan.mode === 'centerpiece' ? plan.center : null;
  return together(frames, reach, c === null ? undefined : grow(c.box, c.clearance)) === 1;
}

/**
 * Beside or around a staying object (Task 11), a layout with a frame, or a small group of frames, standing apart from the
 * rest is offered only when there is no other: when at least `POOL_KEEP` distinct layouts are one group, those that are
 * not are dropped, the rest keeping their order. With fewer, the others are kept behind them (a crowded wall: a pool of
 * one or two would make Shuffle useless); with none, all are kept as they were. Region plans are left alone: on the
 * example room dropping them there cost the centring floors between the doors (within 1" 0.59 to 0.54 at 12 frames).
 */
export function heldTogether(layouts: readonly Ranked[], env: Env, plan: Plan): Ranked[] {
  const whole = layouts.filter((l) => inOneGroup(l.frames, env, plan));
  if (whole.length === 0) return [...layouts];
  if (distinct(whole, lookTolerance(env)).length >= POOL_KEEP) return whole;
  return behind(whole, layouts.filter((l) => !whole.includes(l)));
}

/** Whether a frame's centre is under the low line (`LOW_REACH` below the anchor height): at knee height. */
function hasLow(frames: readonly PlacedItem[], env: Env): boolean {
  return frames.some((f) => f.y + f.h / 2 < env.anchorY - LOW_REACH);
}

/** Whether the frames' visual centre is within `CENTRE_WARN` of the anchor height (the off-centerline warning's test). */
function onLine(frames: readonly PlacedItem[], env: Env): boolean {
  return Math.abs(compositionCentreY(frames) - env.anchorY) <= CENTRE_WARN;
}

/**
 * Low frames (Task 11, from the Task 8 review): after the first layout, a centred layout with a frame centred under the
 * low line may not outrank a centred one with none. Each such layout ahead of the last centred clean one that no pool
 * rule moved and the extension did not make moves just behind it (`RANK_STEP` apart, in their own order); nothing is dropped, so the pool's count and every seed's meaning
 * stay. The first layout is left where it is: moving it promoted, on the door-at-left wall, a less compact layout (fill
 * 0.8788 against S1b-8's 0.88). Run after look-alikes are cut, so it changes the order, never which layouts are kept.
 * `layouts` must be sorted by rank, and comes back sorted.
 */
export function cleanFirst(layouts: readonly Ranked[], env: Env): Ranked[] {
  const clean = (l: Ranked): boolean => onLine(l.frames, env) && !hasLow(l.frames, env);
  const lowCentred = (l: Ranked): boolean => onLine(l.frames, env) && hasLow(l.frames, env);
  // An anchor is a first-batch layout no pool rule moved, so this cannot undo `centredFirst` or promote the extension.
  const unmoved = (l: Ranked): boolean => l.extension !== true && l.moved !== true;
  let last = -1;
  for (let i = 1; i < layouts.length; i++) if (clean(layouts[i]!) && unmoved(layouts[i]!)) last = i;
  if (last < 0) return [...layouts];
  const anchor = layouts[last]!;
  let k = 0;
  const out = layouts.map((l, i) => {
    if (i === 0 || i >= last || !lowCentred(l)) return l;
    k++;
    return { ...l, rank: anchor.rank * (1 - RANK_STEP * k), moved: true };
  });
  return out.sort((a, b) => b.rank - a.rank || byKey(a, b));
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
  const clear = layouts.filter((l) => !l.frames.some((f) => underPiece(f, c.box)));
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
    return { ...l, rank: greedy.rank * (1 - RANK_STEP * k), moved: true };
  });
  return out.sort((a, b) => b.rank - a.rank || byKey(a, b));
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
