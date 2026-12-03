/**
 * Salon mode: mixed sizes packed into one cluster with a uniform gap, the
 * largest frame near the middle and an even outer edge. Unlike Grid and Row
 * there is no formula for this; Salon is a search.
 *
 * All positions are whole sixteenths on the quantum grid (multiples of
 * `opts.quantum`, default 2). Nothing here reads a clock or `Math.random`:
 * the result depends only on the arguments.
 *
 *  1. Plan (plan.ts). Decide where the cluster goes: around a large obstacle
 *     that sits on the wall's natural center (a TV, a door in mid-wall), or in
 *     the largest clear rectangle near `anchorY`, centered over a sofa if one
 *     is underneath.
 *  2. Variants (variants.ts). Make K different recipes: a piece order, a way of
 *     blocking small frames together (blocks.ts) and a target box to fill
 *     (targets.ts). K depends only on the number of frames.
 *  3. Pack each variant (pack.ts): a greedy pass that puts each piece at its
 *     cheapest valid candidate position (place.ts, candidates.ts, cost.ts,
 *     board.ts), then three clean-up passes (cleanup.ts).
 *  3b. Banded layouts (banded.ts, for 2 to 120 frames): the frames sorted into
 *     a few columns, or rows, that each stack at exactly the gap (bands.ts),
 *     set side by side on the plan's axis or around its centerpiece
 *     (arrange.ts). These are the layouts that read as rows and columns.
 *  4. Pool (pool.ts). Score every finished layout (score.ts, shape.ts), drop
 *     repeats and look-alikes (canonical.ts) and keep the best 16, ranked. A
 *     greedy layout's score counts a little less than a banded one's.
 *  5. `opts.seed` picks from the pool: seed 0 is the best layout, seed 1 the
 *     next best that looks different, and so on, wrapping around at the pool's
 *     size. `variants` in the result says which one this is and how many there
 *     are, so Shuffle can count through them.
 *  6. If no variant places every frame, fall back to the whole zone as the
 *     target and then to plain bottom-left packing. If that fails too, return
 *     a failure with a reason and suggestions (fit.ts).
 *  7. In a region plan, a layout whose visual centre (centre.ts) is more than
 *     `CENTRE_WARN` off the centerline carries an `off-centerline` warning with
 *     the distance. Around or beside a focal piece (centre.ts `focalObject`) the
 *     layout may relate to the piece instead, so it warns only when no layout in
 *     the pool is within `CENTRE_WARN`: the frames could not be centred there.
 *
 * A success always satisfies `validatePlacements`: every position any step
 * accepts has passed the same separation tests the validator uses.
 *
 * The pool is a function of the set of pieces, not of the order they arrive in: `layoutSalon` first puts
 * them in `canonicalOrder`. The app re-orders the pieces (reading order of where they hang) between runs,
 * so without this each Shuffle would build a different pool and the seed would not walk one.
 *
 * `pairKey`, `gapX`, `gapY` and `rowAlign` are not used by Salon.
 */
import { sx } from '@salon/geometry';
import { inchesText } from '../regions';
import type { LayoutFn, LayoutItem, LayoutOptions, LayoutWarning, Obstacle, Placement } from '../types';
import type { PlacedItem } from './blocks';
import type { Box } from './box';
import { compositionCentreY, focalObject } from './centre';
import { explainFailure } from './fit';
import { choosePlan, makeEnv } from './plan';
import { buildPool, type Pool } from './pool';
import { CENTRE_WARN } from './tuning';

/** Maps any seed onto 0..count-1. Whole seeds count up through the pool; anything else is treated as 0. */
export function variantIndex(seed: number, count: number): number {
  if (!Number.isFinite(seed)) return 0;
  const n = Math.floor(seed) % count;
  // `+ 0` turns the -0 that a negative multiple of `count` leaves into 0.
  return n < 0 ? n + count : n + 0;
}

/** The pieces largest first (area, then width, then height), ties by id: the same set always in the same order. */
export function canonicalOrder(items: readonly LayoutItem[]): LayoutItem[] {
  return [...items].sort((a, b) => b.w * b.h - a.w * a.h || b.w - a.w || b.h - a.h || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** How many pools `layoutSalon` remembers. Shuffle walks one pool; a few more cover the areas of a room and an undo. */
const POOL_MEMO_SIZE = 8;

/**
 * Pools of recent calls, least recently used first. A pool depends on the request minus the seed (the seed only picks
 * from it), so a Shuffle, which repeats the request with the next seed, need not build it again. Keyed on the pieces in
 * canonical order (id, width, height: all Salon reads of them), the obstacles, the zone and the options other than the
 * seed (`lineWeight` among them: it changes the scores, so the pool). Only pools with a layout are kept: the failure path matches pieces by identity.
 */
const poolMemo = new Map<string, Pool>();

/** Forgets every remembered pool. Timing tests call it so each timed call builds its pool. */
export function clearSalonPoolCache(): void {
  poolMemo.clear();
}

function memoKey(ordered: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Box, opts: LayoutOptions): string {
  return JSON.stringify([ordered.map((it) => [it.id, it.w, it.h]), obstacles, zone, { ...opts, seed: 0 }]);
}

export const layoutSalon: LayoutFn = (items, obstacles, zone, opts) => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [], variants: { index: 0, count: 1 } };
  const ordered = canonicalOrder(items);
  const env = makeEnv(obstacles, zone, opts);
  const plan = choosePlan(env, ordered);
  const key = memoKey(ordered, obstacles, zone, opts);
  let pool = poolMemo.get(key);
  if (pool === undefined) {
    pool = buildPool(env, plan, ordered);
  } else {
    poolMemo.delete(key); // re-inserted below, as the most recently used
  }
  const count = pool.layouts.length;
  if (count === 0) {
    // The failure lists the pieces in the order the caller gave them, as it always has.
    const stuck = new Set(pool.unplaced);
    return explainFailure(items, obstacles, zone, opts, env, items.filter((it) => stuck.has(it)), pool.exhausted);
  }
  poolMemo.set(key, pool);
  if (poolMemo.size > POOL_MEMO_SIZE) poolMemo.delete(poolMemo.keys().next().value!);

  const index = variantIndex(opts.seed, count);
  const { frames } = pool.layouts[index]!;
  // By id: a remembered pool's frames hold the items of the call that built it, not this call's objects.
  const at = new Map(frames.map((f) => [f.item.id, f]));
  const placements: Placement[] = items.map((item) => {
    const f = at.get(item.id)!;
    return { id: item.id, x: sx(f.x), y: sx(f.y) };
  });
  const focal = focalObject(env, plan, ordered);
  const offset = (fs: readonly PlacedItem[]): number => compositionCentreY(fs) - env.anchorY;
  // With a focal piece the piece is the base: the chosen layout may relate to it instead of the line, and only a pool
  // in which no layout is centred (none of the levels a block is tried at brings it there) warns. A door is no focal piece.
  const warn = plan.mode === 'region' || (focal !== null && pool.layouts.every((l) => Math.abs(offset(l.frames)) > CENTRE_WARN));
  const off = warn ? offCenterline(offset(frames)) : null;
  return { ok: true, placements, warnings: off === null ? [] : [off], variants: { index, count } };
};

/**
 * The warning for a layout whose visual centre is `offset` off the centerline (positive above), or null
 * within `CENTRE_WARN`. Measured against the centerline the caller asked for, not the region-clamped
 * target, so a cluster that had to go above a window says so.
 */
export function offCenterline(offset: number): LayoutWarning | null {
  if (Math.abs(offset) <= CENTRE_WARN) return null;
  const distance = Math.trunc(offset);
  return {
    code: 'off-centerline',
    detail: `The arrangement's centre is ${inchesText(distance)} ${distance > 0 ? 'above' : 'below'} the centerline: it could not be centered on it here.`,
    distance: sx(distance),
  };
}
