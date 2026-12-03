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
 *    the obstacle is short and the wall has room over it (a TV), laid twice:
 *    bottoms on the keep-out, and centred on one line; nothing goes above a door.
 *  - Beside a staying piece: the region plan's clusters, each set against the
 *    piece with its bottom, middle or top on the piece's line, or its visual
 *    centre on the centerline, whichever of those scores highest (`bestLevel`);
 *    and a few columns on its open side, with a row above a short one that
 *    hangs low (bottoms on the keep-out, and centred), the piece and the frames
 *    making one rectangle (`besideJobs`). A shape whose row floats above the
 *    piece, or whose columns fall short of the row, is dropped.
 *
 * A layout that breaks the engine contract (does not fit the region, sits on a
 * switch it cannot slide off) is dropped here, so everything returned is valid.
 * The pool scores these next to the greedy variants' layouts and ranks them
 * together.
 */
import { createRng } from '../rng';
import type { LayoutItem } from '../types';
import { arrangeAround, arrangeCluster, isValid, seat, seatBeside, toFrames } from './arrange';
import { partition, shelve, type Band, type BinRole, type Problem, type Size } from './bands';
import type { PlacedItem } from './blocks';
import { ceilQ, grow, right, top } from './box';
import { centreTarget, compositionCentreY } from './centre';
import { isShortCenter, rowAbove, type Env, type Fixture, type Plan } from './plan';
import { scoreLayout, together } from './score';
import {
  BAND_ASPECT,
  BAND_ORDER_WORK,
  BAND_ORDERS_MAX,
  BAND_ORDERS_MIN,
  BAND_SHAPES_UNTIL,
  BANDED_UNTIL,
  BANDS_EXTRA,
  BESIDE_COLUMN_LEVELS,
  BESIDE_COLUMNS,
  BESIDE_LEVELS,
  BESIDE_REACH,
  CENTRE_WARN,
  HELD_SLACK,
  LOW_REACH,
  ROW_ALIGNS,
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

/**
 * Beside a piece: one to five columns on its open side, and above a short piece that hangs low (`rowAbove`: a TV) a row
 * starting at its far edge, in the shapes of `Beside`: the row over the piece and the columns, or the row over the piece
 * alone with the columns rising beside it; and (Task 8) the capped shape, columns no taller than the piece's keep-out
 * under one or two rows that run over the piece and the columns alike. Each way the piece and the frames make one
 * rectangle. Without a row the columns are as long as the piece. The columns stand on the piece's bottom line, their
 * middle on its middle, or their top under the row (`BESIDE_COLUMN_LEVELS`); one layout is one partition laid out, and
 * the pool's key would keep only one level of it, so the score chooses the level here, as `bestLevel` does for blocks.
 */
function besideJobs(
  env: Env,
  plan: Plan,
  piece: Fixture,
  items: readonly LayoutItem[],
  sizes: readonly Size[],
  flipped: readonly Size[],
  orders: readonly (readonly number[])[],
  base: Omit<Problem, 'sizes' | 'flipped' | 'bins' | 'maxW' | 'maxH'>,
  keep: (frames: PlacedItem[] | null) => void,
): Job[] {
  const side = plan.side!;
  const p = piece.box;
  const keepOut = grow(p, piece.clearance);
  const short = rowAbove(env, plan, items);
  const room = side > 0 ? right(env.zone) - right(keepOut) : keepOut.x - env.zone.x;
  const { gap } = env;
  let narrowest = Infinity;
  let halo = 0;
  let across = 0;
  for (const s of sizes) {
    narrowest = Math.min(narrowest, s.w);
    halo += (s.w + gap) * (s.h + gap);
    across += s.w + gap;
  }
  // Past BAND_SHAPES_UNTIL frames, as for the region's bands, only counts whose columns would come out
  // near the piece's height: a column of half the frames beside a TV is a tower, never the shape.
  const near = (count: number): boolean => {
    if (sizes.length <= BAND_SHAPES_UNTIL) return true;
    const length = halo / (count * (across / sizes.length));
    return length >= BESIDE_REACH[0] * p.h && length <= BESIDE_REACH[1] * p.h;
  };
  // [over, capped, rows]: the two shapes of Task 7 with one row, then the capped shape with one row and with two.
  const capShapes: Array<readonly [boolean, boolean, number]> = sizes.length <= BAND_SHAPES_UNTIL ? [[true, true, 1], [true, true, 2]] : [];
  const shapes: Array<readonly [boolean, boolean, number]> = short ? [[true, false, 1], [false, false, 1], ...capShapes] : [[false, false, 0]];
  const jobs: Job[] = [];
  for (const [over, capped, rows] of shapes) {
    for (const count of BESIDE_COLUMNS) {
      const bins: BinRole[] = [...new Array<BinRole>(count).fill(side), ...new Array<BinRole>(rows).fill('top')];
      // No more columns than there are frames, or than the narrowest frame fills beside the piece.
      if (bins.length > items.length || count * (narrowest + gap) > room + gap || !near(count)) continue;
      const problem: Problem = {
        ...base,
        sizes,
        flipped,
        bins,
        centerW: p.w + piece.clearance,
        centerH: p.h,
        // From the piece's far edge to the end of the zone on the open side.
        maxW: side > 0 ? right(env.zone) - p.x : right(p) - env.zone.x,
        maxH: env.zone.h,
        roomAbove: short ? top(env.zone) - top(keepOut) : 0,
        beside: capped ? { over, clearance: piece.clearance, capped } : { over, clearance: piece.clearance },
      };
      const build = (bands: Band[]): void => {
        const columns = bands.slice(0, count);
        // Columns that end more than a row apart make a staircase, not the rectangle this shape is for.
        const lengths = columns.map((b) => b.h);
        if (Math.max(...lengths) - Math.min(...lengths) > base.rowH) return;
        const above = short ? bands[count]! : null;
        const parts = { left: side < 0 ? columns : [], right: side > 0 ? columns : [], above, above2: rows > 1 ? bands[count + 1]! : null };
        const firstRow = new Set<number>();
        for (const shelf of above?.shelves ?? []) for (const id of shelf.ids) firstRow.add(id);
        for (const rowNear of short && !capped ? [false, true] : [false]) {
          for (const rowAlign of short ? ROW_ALIGNS : [-1 as const]) {
            let best: PlacedItem[] | null = null;
            let most = -Infinity;
            for (const level of BESIDE_COLUMN_LEVELS) {
              const spots = arrangeAround(env, piece, p.y + p.h / 2, parts, sizes, flipped, side, rowNear, rowAlign, level);
              const frames = toFrames(spots, items, false);
              if (!isValid(frames, env)) continue;
              // A row pushed up by columns that ran long floats over a hole above the piece: the shape failed, so it is not
              // kept. Up to two gaps over the keep-out the hole is no more than a wider clearance. A centred row is judged by
              // where its frames would stand bottom-aligned: each lifted by half of what it is shorter than the row's
              // tallest. (Judging it on its lowest frame alone was tried in Task 7's fix round: it let through rows the
              // measure above refuses (one held a stack of two 8x10s), and on the example room at 18 frames they ranked
              // first with frames against the area's top and two at knee height, while the 12-frame row it was meant for
              // still floats 4.1": it stands on the 24x36's column, not the keep-out.) Only the first row is judged: a
              // second row stands on it.
              const row = frames.filter((f, i) => firstRow.has(spots[i]!.id) && f.x < right(p) && f.x + f.w > p.x);
              let tallest = 0;
              for (const f of row) tallest = Math.max(tallest, f.h);
              const lift = (h: number): number => (rowAlign === 0 ? (tallest - h) / 2 : 0);
              if (!row.every((f) => f.y - lift(f.h) <= top(keepOut) + 2 * env.gap)) continue;
              // A shape whose frames fall into two groups (columns short of the row, or anything else that splits it) is
              // not the one rectangle this shape is for: the score's `together` would mark it down, but a centred one
              // still ranked into the top five.
              if (together(frames, env.gap + HELD_SLACK * env.gap + env.q) < 1) continue;
              const total = scoreLayout(frames, env, plan).total;
              if (total > most) {
                best = frames;
                most = total;
              }
            }
            keep(best);
          }
        }
      };
      for (const order of orders) jobs.push({ problem, order, build });
    }
  }
  return jobs;
}

/**
 * Beside a piece: the cluster seated at each of `BESIDE_LEVELS`, the valid seat that scores highest (the first
 * on a tie), or null. The levels are one cluster slid up or down, which the pool counts as one layout (its
 * canonical key ignores where the cluster is), so the choice between them is made here, by the same score.
 */
export function bestLevel(frames: readonly PlacedItem[], env: Env, plan: Plan): PlacedItem[] | null {
  let best: PlacedItem[] | null = null;
  let most = -Infinity;
  for (const level of BESIDE_LEVELS) {
    const seated = seatBeside(frames, env, plan, level);
    if (seated === null || !isValid(seated, env)) continue;
    const total = scoreLayout(seated, env, plan).total;
    if (total > most) {
      best = seated;
      most = total;
    }
  }
  return best;
}

/**
 * A region plan's cluster seated (`seat`) with its visual centre on the line; failing that, lifted just far enough that
 * no frame's centre is under the low line, if that is no more than `CENTRE_WARN`. A cluster that only fits beside a
 * switch is narrow and tall: centred on the line its bottom row would hang at knee height, which a sideways slide may
 * not do (`slideClear`), and lifted an inch or two it hangs clear.
 */
export function bestSeat(frames: readonly PlacedItem[], env: Env, plan: Plan): PlacedItem[] | null {
  const centred = seat(frames, env, plan);
  if (centred !== null) return centred;
  // How far the lowest frame's centre sits under the low line with the visual centre on the line.
  let lowest = Infinity;
  for (const f of frames) lowest = Math.min(lowest, f.y + f.h / 2);
  const need = env.anchorY - LOW_REACH - (centreTarget(env, plan) - compositionCentreY(frames, null) + lowest);
  return need > 0 && need <= CENTRE_WARN ? seat(frames, env, plan, ceilQ(need, env.q)) : null;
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
  if (plan.mode === 'centerpiece' && center !== null) {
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
        for (const rowAlign of short ? ROW_ALIGNS : [-1 as const]) keep(toFrames(arrangeAround(env, center, midY, parts, sizes, flipped, 0, false, rowAlign), items, false));
      };
      for (const order of orders) jobs.push({ problem, order, build });
    }
  } else {
    // A region plan seats each cluster on the region's axis; beside a piece, against the piece at each level.
    const r = plan.region;
    const besideOf = plan.mode === 'beside' ? center : null;
    for (const [k, flip] of bandShapes(sizes, gap)) {
      const space = flip ? flipped : sizes;
      const problem: Problem = { ...base, sizes: space, flipped: space, bins: new Array<BinRole>(k).fill(0), maxW: flip ? r.h : r.w, maxH: flip ? r.w : r.h };
      orders.forEach((order, o) => {
        const build = (bands: Band[]): void => {
          for (const inward of [true, false]) {
            const frames = toFrames(arrangeCluster(bands, space, gap, q, anchor, o % 2 === 1, inward), items, flip);
            if (besideOf === null) keep(bestSeat(frames, env, plan));
            else keep(bestLevel(frames, env, plan));
          }
        };
        jobs.push({ problem, order, build });
      });
    }
    if (besideOf !== null) jobs.push(...besideJobs(env, plan, besideOf, items, sizes, flipped, orders, base, keep));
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
