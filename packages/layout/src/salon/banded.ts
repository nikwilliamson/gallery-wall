/**
 * The banded layouts of one call: every way of sorting the frames into columns
 * or rows that this call tries (bands.ts, arrange.ts).
 *
 *  - Region plan: the frames go into k columns, and again into k rows, for
 *    each k from 2 up to about the square root of the frame count plus two,
 *    each with a few frame orders, each laid out twice (bands flat toward the
 *    middle, and bands centered).
 *    A cluster that lands on a small obstacle (a switch) slides the shortest
 *    way clear of it, so the low, wide clusters end up wholly above a switch.
 *  - Centerpiece plan: one or two columns on each side, plus a row above when
 *    the obstacle is short and the wall has room over it (a TV); nothing goes
 *    above a door.
 *
 * A layout that breaks the engine contract (does not fit the region, sits on a
 * switch it cannot slide off) is dropped here, so everything returned is valid.
 * The pool scores these next to the greedy variants' layouts and ranks them
 * together.
 */
import { createRng } from '../rng';
import type { LayoutItem } from '../types';
import { arrangeAround, arrangeCluster, isValid, seat, toFrames } from './arrange';
import { partition, shelve, type Band, type BinRole, type Problem, type Size } from './bands';
import type { PlacedItem } from './blocks';
import { grow, top } from './box';
import { isShortCenter, type Env, type Plan } from './plan';
import {
  BAND_ASPECT,
  BAND_ORDER_WORK,
  BAND_ORDERS_MAX,
  BAND_ORDERS_MIN,
  BAND_SHAPES_UNTIL,
  BANDED_UNTIL,
  BANDS_EXTRA,
  TWIN_SHARE,
  ORDER_JITTER, SIDE_COLUMNS, VARIANT_SEED } from './tuning';

/** Frame indices largest first; `jitter` scales each area by 1 ± that much first. */
function orderOf(sizes: readonly Size[], jitter: number, next: () => number): number[] {
  const keys = sizes.map((s) => s.w * s.h * (1 + jitter * (next() * 2 - 1)));
  return sizes.map((_, i) => i).sort((a, b) => keys[b]! - keys[a]! || a - b);
}

/** Frame orders tried per band count: more for few frames, where each is cheap. Depends on nothing else. */
export function bandOrders(n: number): number {
  return Math.min(BAND_ORDERS_MAX, Math.max(BAND_ORDERS_MIN, Math.floor(BAND_ORDER_WORK / n)));
}

/**
 * Band counts worth trying for `n` frames in a region plan, as [count, flipped]. Up to
 * `BAND_SHAPES_UNTIL` frames every count from 2 to about the square root plus two, as columns and
 * as rows. Above that only counts whose cluster would come out between the `BAND_ASPECT` limits.
 */
export function bandShapes(sizes: readonly Size[], gap: number): Array<readonly [k: number, flip: boolean]> {
  const n = sizes.length;
  const most = Math.min(n, Math.ceil(Math.sqrt(n)) + BANDS_EXTRA);
  let w = 0;
  let h = 0;
  for (const s of sizes) {
    w += s.w + gap;
    h += s.h + gap;
  }
  const [lo, hi] = BAND_ASPECT;
  const out: Array<readonly [number, boolean]> = [];
  for (let k = n <= 3 ? 1 : 2; k <= most; k++) {
    for (const flip of [false, true]) {
      // k columns of n/k frames each, or k rows: width over height of the cluster that makes.
      const ratio = flip ? (n * w) / (k * k * h) : (k * k * w) / (n * h);
      if (n <= BAND_SHAPES_UNTIL || (ratio >= lo && ratio <= hi)) out.push([k, flip]);
    }
  }
  return out;
}

/** One partition to run and what to do with its bands. */
interface Job {
  readonly problem: Problem;
  readonly order: readonly number[];
  readonly build: (bands: Band[]) => void;
}

export function bandedLayouts(env: Env, plan: Plan, items: readonly LayoutItem[], budget: { left: number }): PlacedItem[][] {
  const n = items.length;
  if (n < 2 || n > BANDED_UNTIL) return [];
  const { gap, q } = env;
  const rng = createRng(VARIANT_SEED + 2);
  const sizes: Size[] = items.map((it) => ({ w: it.w, h: it.h }));
  const flipped: Size[] = items.map((it) => ({ w: it.h, h: it.w }));
  const orders = Array.from({ length: bandOrders(n) }, (_, i) => orderOf(sizes, i === 0 ? 0 : ORDER_JITTER, rng.next));
  const anchor = orders[0]![0]!;
  const out: PlacedItem[][] = [];
  const keep = (frames: PlacedItem[] | null): void => {
    if (frames !== null && isValid(frames, env)) out.push(frames);
  };
  // The large frames of exactly the same size, two by two.
  const large = TWIN_SHARE * sizes[anchor]!.w * sizes[anchor]!.h;
  const twin = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (twin[i] !== -1 || sizes[i]!.w * sizes[i]!.h < large) continue;
    for (let j = i + 1; j < n; j++) {
      if (twin[j] === -1 && sizes[j]!.w === sizes[i]!.w && sizes[j]!.h === sizes[i]!.h) {
        twin[i] = j;
        twin[j] = i;
        break;
      }
    }
  }
  const rowH = gap + sizes.reduce((sum, s) => sum + s.h, 0) / n;
  const base = { gap, q, centerW: 0, centerH: 0, roomAbove: 0, rowH, twin };
  const jobs: Job[] = [];

  const center = plan.center;
  if (center !== null) {
    const keepOut = grow(center.box, center.clearance);
    const roomAbove = top(env.zone) - top(keepOut);
    // The same test the greedy targets use: a row goes above a TV, never above a door.
    const short = isShortCenter(env, center, items);
    const midY = short ? center.box.y + center.box.h / 2 : plan.anchorY;
    for (const [l, r] of SIDE_COLUMNS) {
      const bins: BinRole[] = [...new Array<BinRole>(l).fill(-1), ...new Array<BinRole>(r).fill(1), ...(short ? (['top'] as const) : [])];
      if (bins.length > n) continue;
      const problem: Problem = {
        ...base,
        sizes,
        flipped,
        bins,
        centerW: keepOut.w - gap,
        centerH: short ? center.box.h : 0,
        maxW: env.zone.w,
        maxH: env.zone.h,
        roomAbove: short ? roomAbove : 0,
      };
      const build = (bands: Band[]): void => {
        const parts = { left: bands.slice(0, l), right: bands.slice(l, l + r), above: short ? bands[l + r]! : null };
        keep(toFrames(arrangeAround(env, center, midY, parts, sizes, flipped), items, false));
      };
      for (const order of orders) jobs.push({ problem, order, build });
    }
  } else {
    const r = plan.region;
    for (const [k, flip] of bandShapes(sizes, gap)) {
      const space = flip ? flipped : sizes;
      const problem: Problem = { ...base, sizes: space, flipped: space, bins: new Array<BinRole>(k).fill(0), maxW: flip ? r.h : r.w, maxH: flip ? r.w : r.h };
      orders.forEach((order, o) => {
        const build = (bands: Band[]): void => {
          for (const inward of [true, false]) {
            keep(seat(toFrames(arrangeCluster(bands, space, gap, q, anchor, o % 2 === 1, inward), items, flip), env, plan));
          }
        };
        jobs.push({ problem, order, build });
      });
    }
  }

  // Each partition may spend an equal share of what is left, so a large call thins every search instead of dropping the last ones.
  jobs.forEach((job, i) => {
    const share = { left: Math.ceil(budget.left / (jobs.length - i)) };
    budget.left -= share.left;
    const { problem } = job;
    const members = partition(problem, job.order, share);
    budget.left += Math.max(0, share.left);
    job.build(members.map((ids, b) => shelve(problem.bins[b] === 'top' ? problem.flipped : problem.sizes, ids, gap, q)));
  });
  return out;
}
