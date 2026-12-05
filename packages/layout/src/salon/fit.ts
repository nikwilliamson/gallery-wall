/**
 * The failure report: why the frames did not fit and what would make them fit.
 *
 * Salon has no formula for "does it fit", only the packer itself, so each
 * question below is answered by running a few variants (`firstFit`) on a
 * changed wall. Each of the three questions has its own budget of candidate
 * evaluations; a question that runs out answers "unknown" (null) or "no". A
 * true answer is never a guess: the same variants run in a real call. When the
 * failed call itself ran out of budget (hundreds of frames), the questions are
 * skipped: reason 'overflow', no suggestions.
 *
 *  - reason. 'blocked' when every frame is smaller than the zone and the frames
 *    fit the same zone with the obstacles taken away; otherwise 'overflow'.
 *  - gapThatFits: the largest gap below the requested one, on the quantum
 *    grid, found to fit by bisection. Packing is not monotonic in the gap (a
 *    smaller gap can pack worse), so a larger fitting gap may exist that the
 *    bisection stepped over; the one reported does fit.
 *  - zoneGrowth: the zone is scaled about its center, keeping its proportions,
 *    by 1.25, 1.5, 2, 3 and 4 until the frames fit, then four bisection steps
 *    close in on the smallest factor. Obstacles stay where they are. Null when
 *    even four times the zone does not fit.
 *  - overflowW / overflowH: how much the largest frame exceeds the zone, if
 *    any frame does; otherwise the zone growth, when the cause is the zone's
 *    size and a growth was found; otherwise zero.
 *  - unplaced: the frames larger than the zone, if any; otherwise the frames
 *    left out by the variant that came closest.
 */
import { sx, type Rect } from '@salon/geometry';
import type { LayoutFailure, LayoutItem, LayoutOptions, Obstacle } from '../types';
import { choosePlan, makeEnv, type Env } from './plan';
import { firstFit } from './pool';
import {
  FIT_BLOCKED_EVALUATIONS,
  FIT_GAP_EVALUATIONS,
  FIT_GROWTH_EVALUATIONS,
  ZONE_GROWTH_REFINE,
  ZONE_GROWTH_STEPS,
} from './tuning';

/** The zone scaled by `f` about its center, sides rounded up to an even number of sixteenths. */
export function grownZone(zone: Rect, f: number): Rect {
  const w = Math.ceil((zone.w * f) / 2) * 2;
  const h = Math.ceil((zone.h * f) / 2) * 2;
  return {
    x: sx(zone.x - Math.floor((w - zone.w) / 2)),
    y: sx(zone.y - Math.floor((h - zone.h) / 2)),
    w: sx(w),
    h: sx(h),
  };
}

/**
 * `env` is the failed call's, so the gap and quantum here are already normalized. `closest` are
 * the frames its best attempt left out. `exhausted` says the call ran out of budget: then none of
 * the questions can be answered either, and they are not asked. `fitsWith`, for the other modes
 * that search (look/mixed.ts), answers "do the frames fit here?" by that mode's own layout instead
 * of Salon's `firstFit`; each answer costs one evaluation of the question's budget.
 */
export function explainFailure(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
  env: Env,
  closest: readonly LayoutItem[],
  exhausted = false,
  fitsWith?: (obstacles: readonly Obstacle[], zone: Rect, gap: number) => boolean,
): LayoutFailure {
  const { gap, q } = env;
  const scale = exhausted ? 0 : 1;
  const fits = (obs: readonly Obstacle[], z: Rect, g: number, budget: { left: number }): boolean => {
    if (fitsWith !== undefined) {
      if (budget.left <= 0) return false;
      budget.left--;
      return fitsWith(obs, z, g);
    }
    const e = makeEnv(obs, z, { ...opts, gap: sx(g), quantum: sx(q) });
    return firstFit(e, choosePlan(e, items), items, budget);
  };

  const tooBig = items.filter((it) => it.w > zone.w || it.h > zone.h);
  let overflowW = items.reduce((m, it) => Math.max(m, it.w - zone.w), 0);
  let overflowH = items.reduce((m, it) => Math.max(m, it.h - zone.h), 0);
  const fitsAlone = tooBig.length === 0;

  const blocked = fitsAlone && obstacles.length > 0 && fits([], zone, gap, { left: scale * FIT_BLOCKED_EVALUATIONS });

  // Largest k with k * q below the requested gap that fits, by bisection; fits(lo * q) holds throughout.
  let gapThatFits: number | null = null;
  const gapBudget = { left: scale * FIT_GAP_EVALUATIONS };
  let hi = Math.ceil(gap / q) - 1;
  if (fitsAlone && hi >= 0 && fits(obstacles, zone, 0, gapBudget)) {
    let lo = 0;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(obstacles, zone, mid * q, gapBudget)) lo = mid;
      else hi = mid - 1;
    }
    gapThatFits = lo * q;
  }

  let zoneGrowth: { w: number; h: number } | null = null;
  const growthBudget = { left: scale * FIT_GROWTH_EVALUATIONS };
  const grows = (f: number): boolean => fits(obstacles, grownZone(zone, f), gap, growthBudget);
  let below = 1;
  const reached = ZONE_GROWTH_STEPS.find((f) => {
    if (grows(f)) return true;
    below = f;
    return false;
  });
  if (reached !== undefined) {
    let above = reached;
    for (let i = 0; i < ZONE_GROWTH_REFINE; i++) {
      const mid = (below + above) / 2;
      if (grows(mid)) above = mid;
      else below = mid;
    }
    const g = grownZone(zone, above);
    zoneGrowth = { w: g.w - zone.w, h: g.h - zone.h };
    if (fitsAlone && !blocked) {
      overflowW = zoneGrowth.w;
      overflowH = zoneGrowth.h;
    }
  }

  return {
    ok: false,
    reason: blocked ? 'blocked' : 'overflow',
    overflowW: sx(overflowW),
    overflowH: sx(overflowH),
    unplaced: (fitsAlone ? closest : tooBig).map((it) => it.id),
    suggestion: {
      gapThatFits: gapThatFits === null ? null : sx(gapThatFits),
      zoneGrowth: zoneGrowth === null ? null : { w: sx(zoneGrowth.w), h: sx(zoneGrowth.h) },
    },
  };
}
