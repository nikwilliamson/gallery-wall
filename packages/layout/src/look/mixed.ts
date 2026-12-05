/**
 * Mixed mode: a fixed set of pieces hung as the fill's Mixed look hangs them, rows of differing heights whose joints do
 * not line up. Every piece is placed exactly once and nothing is added. This file holds the rows, the pool and the
 * entry point; the share search and the leftover pass are in search.ts, the stacks in stacks.ts.
 *
 *  0. Swaps. A wall too full to lay out afresh (look/swap.ts `withSwaps`: pieces that all have a place, padded density
 *     over LOOK_SWAP_DENSITY) is rearranged by swapping its pieces among their places; rows that cannot place every
 *     piece fall back to the same. The steps below are the rows.
 *  1. Regions. With `spread`, search.ts `arrangeSpread` shares the pieces among the zone's clear panels, lays each out
 *     with Mixed's rows (`MIXED_PANEL`) and places what the rows leave over. Without it, the pieces stay one group: in
 *     the zone, or else in its largest clear panel that holds them.
 *  2. Candidates, per region. For a few orders of the pieces (the canonical order, then seeded shuffles of it), the
 *     linear-partition DP cuts the order into k rows for each k from 2 to ceil(sqrt(n)) + 2, and first fit cuts it into
 *     the densest rows. A panel too narrow for two pieces side by side takes one column; a strip too short for two rows
 *     takes one row. Pieces may be stacked two or three high, as one unit in a row (stacks.ts `stackSets`): a seeded
 *     share of the orders (about LOOSE_STACK_SHARE.mixed) has one stack, and more are made only when the rows do not
 *     fit. The rows stack in a few orders (as cut, reversed, tallest in the middle).
 *  3. Rows. Each row is interleaved large and small, so neighbours differ in size, and of its interleavings and their
 *     rotations takes the first whose joints miss the row below's by at least the gap (else the one that misses most).
 *     A row closes to the region's width by stretching its gaps up to `LOOSE_STRETCH.mixed`; past that it is centred
 *     and left short. Rows stack at the gap, each piece centred in its row's height (a stack's members centred in its
 *     width); the block sits centred across the region and on `anchorY` as far as the region allows.
 *  4. Pool. Invalid candidates are dropped (salon/arrange.ts `isValid`); the rest are scored (score.ts `scoreLook`), and
 *     the best `LOOK_POOL_SIZE` that do not look alike (salon/canonical.ts `similarity`) are walked as Fill's pool is
 *     (pool.ts `lookPool`). `seed mod count` picks the layout. Runs are remembered (`arrangeMixed`), so Shuffle is
 *     instant.
 *  5. Failure. If the pieces find no room, the run fails as Salon's does (salon/fit.ts), its questions answered by
 *     quick runs of this layout (LOOK_FIT_CALLS of them). Nothing is placed partly. All the work is bounded by counts
 *     (look/tuning.ts), never the clock.
 *
 * Pure and deterministic, and a function of the set of pieces, not the order they arrive in (`canonicalOrder`).
 */
import { sx, type Rect } from '@salon/geometry';
import { choosePanels } from '../fill/panels';
import { LOOSE_STACK_SHARE, LOOSE_STRETCH } from '../fill/tuning';
import { createRng } from '../rng';
import { isValid } from '../salon/arrange';
import type { PlacedItem } from '../salon/blocks';
import { ceilQ, floorQ, right, top, type Box } from '../salon/box';
import { explainFailure } from '../salon/fit';
import { canonicalOrder, variantIndex } from '../salon/layout';
import { makeEnv, type Env } from '../salon/plan';
import type { LayoutFn, LayoutItem, LayoutOptions, Obstacle, Placement } from '../types';
import { closedCandidates } from './closed';
import { lookPool } from './pool';
import { arrangeSpread, tallestFirst, type PanelLayout, type Spread } from './search';
import { expand, stackSets, type Layout } from './stacks';
import { withSwaps } from './swap';
import {
  CLOSED_NODES,
  CLOSED_TRIES,
  LOOK_FIT_BUDGET,
  LOOK_FIT_CALLS,
  LOOK_LEFTOVER_PASSES,
  LOOK_QUICK_FIT_BUDGET,
  LOOK_QUICK_LEFTOVER_PASSES,
  MIXED_FIT_ORDERS,
  MIXED_ORDER_SEED,
  MIXED_ORDERS,
  MIXED_ROW_ROTATIONS,
} from './tuning';

const sum = (vs: readonly number[]): number => vs.reduce((s, v) => s + v, 0);

/** The canonical order, then `MIXED_ORDERS - 1` seeded shuffles of it. */
function orders(pieces: readonly LayoutItem[]): LayoutItem[][] {
  const canon = canonicalOrder(pieces);
  const out = [canon];
  const rng = createRng(MIXED_ORDER_SEED);
  for (let k = 1; k < MIXED_ORDERS && pieces.length > 1; k++) {
    const order = [...canon];
    for (let i = order.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    out.push(order);
  }
  return out;
}

/** `order` cut into `k` runs (k <= order.length) whose widths at `gap` have the least maximum: the linear-partition DP. */
export function partitionRows(order: readonly LayoutItem[], k: number, gap: number): LayoutItem[][] {
  const n = order.length;
  const prefix = [0];
  for (const it of order) prefix.push(prefix[prefix.length - 1]! + it.w);
  const width = (i: number, j: number): number => prefix[j]! - prefix[i]! + (j - i - 1) * gap; // pieces i..j-1
  // best[r][j]: the least maximum width cutting the first j pieces into r runs; cut[r][j]: where the last run starts.
  const best: number[][] = [Array.from({ length: n + 1 }, (_, j) => (j === 0 ? 0 : Infinity))];
  const cut: number[][] = [Array.from({ length: n + 1 }, () => 0)];
  for (let r = 1; r <= k; r++) {
    const b = Array.from({ length: n + 1 }, () => Infinity);
    const c = Array.from({ length: n + 1 }, () => 0);
    for (let j = r; j <= n; j++) {
      for (let i = r - 1; i < j; i++) {
        const v = Math.max(best[r - 1]![i]!, width(i, j));
        if (v < b[j]!) {
          b[j] = v;
          c[j] = i;
        }
      }
    }
    best.push(b);
    cut.push(c);
  }
  const rows: LayoutItem[][] = [];
  let j = n;
  for (let r = k; r >= 1; r--) {
    const i = cut[r]![j]!;
    rows.unshift(order.slice(i, j));
    j = i;
  }
  return rows;
}

/** The orders the rows stack in, bottom first: as cut, reversed, and tallest in the middle. Repeats left out. */
function stackings(rows: readonly LayoutItem[][]): LayoutItem[][][] {
  const height = (row: readonly LayoutItem[]): number => Math.max(...row.map((i) => i.h));
  const asCut = [...rows];
  const byHeight = [...rows].sort((a, b) => height(b) - height(a));
  const middle: LayoutItem[][] = [];
  byHeight.forEach((row, i) => (i % 2 === 0 ? middle.push(row) : middle.unshift(row)));
  const out: LayoutItem[][][] = [];
  for (const s of [asCut, [...rows].reverse(), middle]) if (!out.some((o) => o.every((r, i) => r === s[i]))) out.push(s);
  return out;
}

/** A row's pieces interleaved large and small (both ways round), and rotations of each: the orders a row tries. */
function rowOrders(row: readonly LayoutItem[]): LayoutItem[][] {
  const bySize = canonicalOrder(row);
  const weave = (bigFirst: boolean): LayoutItem[] => {
    const out: LayoutItem[] = [];
    let lo = 0;
    let hi = bySize.length - 1;
    let big = bigFirst;
    while (lo <= hi) {
      out.push(big ? bySize[lo++]! : bySize[hi--]!);
      big = !big;
    }
    return out;
  };
  const out: LayoutItem[][] = [];
  const turns = Math.min(row.length, MIXED_ROW_ROTATIONS);
  for (const base of [weave(true), weave(false)])
    for (let r = 0; r < turns; r++) out.push([...base.slice(r), ...base.slice(0, r)]);
  return out;
}

/**
 * The left edges of `row` in `region`: closed to the region's width by gaps stretched up to `LOOSE_STRETCH.mixed`
 * each, else packed at the gap and centred. Null when the packed row is wider than the region.
 */
function rowXs(row: readonly LayoutItem[], region: Box, gap: number, q: number): number[] | null {
  const lay = (extra: number): { xs: number[]; w: number } => {
    const xs = [0];
    let ideal = 0;
    for (let i = 1; i < row.length; i++) {
      ideal += row[i - 1]!.w + gap + extra;
      xs.push(ceilQ(Math.max(ideal, xs[i - 1]! + row[i - 1]!.w + gap), q));
    }
    return { xs, w: xs[xs.length - 1]! + row[row.length - 1]!.w };
  };
  const place = (rel: { xs: number[]; w: number }, x0: number): number[] | null => {
    let x = ceilQ(x0, q);
    if (x + rel.w > right(region)) x = floorQ(right(region) - rel.w, q);
    return x < region.x ? null : rel.xs.map((dx) => x + dx);
  };
  const packed = sum(row.map((i) => i.w)) + (row.length - 1) * gap;
  const slack = region.w - packed;
  if (slack < 0) return null;
  if (row.length > 1 && slack <= (row.length - 1) * LOOSE_STRETCH.mixed) {
    const closed = lay(slack / (row.length - 1));
    const at = closed.w <= region.w ? place(closed, region.x) : null;
    if (at !== null) return at;
  }
  const tight = lay(0);
  return place(tight, region.x + (region.w - tight.w) / 2);
}

/** The centres of the joints between neighbours. */
const jointsOf = (row: readonly LayoutItem[], xs: readonly number[]): number[] =>
  xs.slice(1).map((x, i) => (xs[i]! + row[i]!.w + x) / 2);

/** How near any joint of `a` comes to any of `b`; Infinity when either has none. */
function nearestJoint(a: readonly number[], b: readonly number[]): number {
  let d = Infinity;
  for (const u of a) for (const v of b) d = Math.min(d, Math.abs(u - v));
  return d;
}

/** One candidate: `stack`'s rows, bottom first, laid in `region`. Null when it does not fit the region. */
function layRows(stack: readonly LayoutItem[][], region: Box, env: Env): Layout | null {
  const { gap, q } = env;
  const heights = stack.map((row) => Math.max(...row.map((i) => i.h)));
  const offsets = [0];
  for (let r = 1; r < stack.length; r++) offsets.push(ceilQ(offsets[r - 1]! + heights[r - 1]! + gap, q));
  const blockH = offsets[offsets.length - 1]! + heights[heights.length - 1]!;
  if (blockH > region.h) return null;
  let y0 = ceilQ(Math.min(Math.max(env.anchorY - blockH / 2, region.y), top(region) - blockH), q);
  if (y0 + blockH > top(region)) y0 = floorQ(top(region) - blockH, q);
  if (y0 < region.y) return null;

  const placed: PlacedItem[] = [];
  let below: number[] = [];
  for (let r = 0; r < stack.length; r++) {
    let pick: { row: LayoutItem[]; xs: number[]; miss: number } | null = null;
    for (const row of rowOrders(stack[r]!)) {
      const xs = rowXs(row, region, gap, q);
      if (xs === null) return null;
      const miss = nearestJoint(jointsOf(row, xs), below);
      if (pick === null || miss > pick.miss) pick = { row, xs, miss };
      if (miss >= gap) break;
    }
    const { row, xs } = pick!;
    const rowY = y0 + offsets[r]!;
    row.forEach((item, i) => placed.push({ item, x: xs[i]!, y: rowY + floorQ((heights[r]! - item.h) / 2, q), w: item.w, h: item.h }));
    below = jointsOf(row, xs);
  }
  return placed;
}

/** The row counts to try for `n` pieces: 2 to ceil(sqrt(n)) + 2 (one row for a single piece). */
function rowCounts(n: number): number[] {
  if (n <= 1) return [1];
  const most = Math.min(n, Math.ceil(Math.sqrt(n)) + 2);
  return Array.from({ length: most - 1 }, (_, i) => i + 2);
}

/**
 * The row counts for `n` units in `region`, `short` the smallest piece's short side. A panel narrower than two such
 * sides and a gap holds one column, a unit a row; a strip too short for two such rows (above a door) holds one row.
 * Otherwise `rowCounts`, `more` meaning "and the rest when those give nothing".
 */
function rowCountsIn(n: number, region: Box, gap: number, short: number): { readonly ks: number[]; readonly more: boolean } {
  if (region.w < 2 * short + gap) return { ks: [n], more: false };
  if (region.h < 2 * short + gap) return { ks: [1], more: false };
  return { ks: rowCounts(n), more: true };
}

/**
 * `order` into rows no wider than `width`, first fit: each piece joins the first row it fits, else starts one. Taken
 * tallest first, rows of like heights waste least height: the densest rows, for regions the even cut overfills.
 */
export function firstFitRows(order: readonly LayoutItem[], width: number, gap: number): LayoutItem[][] {
  const rows: { items: LayoutItem[]; w: number }[] = [];
  for (const it of order) {
    const row = rows.find((r) => r.w + gap + it.w <= width);
    if (row === undefined) rows.push({ items: [it], w: it.w });
    else {
      row.items.push(it);
      row.w += gap + it.w;
    }
  }
  return rows.map((r) => r.items);
}

/**
 * The valid candidates for rows of `unitOrders` in `region` at the row counts `ks`, stopping at `limit`, turned back
 * into pieces. Each order is cut evenly into k rows for each k, and with `firstFit` also into first-fit rows (tallest
 * first among them).
 */
function candidates(unitOrders: readonly (readonly LayoutItem[])[], region: Box, env: Env, ks: readonly number[], limit: number, firstFit: boolean): Layout[] {
  const out: Layout[] = [];
  const all: LayoutItem[][][] = [];
  for (const order of unitOrders) for (const k of ks) if (k <= order.length) all.push(partitionRows(order, k, env.gap));
  if (firstFit) for (const order of [tallestFirst(unitOrders[0]!), ...unitOrders]) all.push(firstFitRows(order, region.w, env.gap));
  for (const rows of all) {
    if (rows.some((row) => row.length === 0 || sum(row.map((i) => i.w)) + (row.length - 1) * env.gap > region.w)) continue;
    for (const stack of stackings(rows)) {
      const units = layRows(stack, region, env);
      if (units === null) continue;
      const lay = expand(units, env.gap, env.q);
      if (isValid(lay, env)) out.push(lay);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * The valid candidates for `pieces` in `region`, avoiding `env`'s fixtures, up to `limit`.
 *  1. The pieces as they are, in each order; a seeded share of the orders (about LOOSE_STACK_SHARE.mixed) with one
 *     stack, so the look varies as a fill's does.
 *  2. If nothing fits: with 1, 2, ... stacks (`stackSets`), the first count that gives anything.
 *  3. In a roomy region, row counts past the usual range, without stacks.
 */
function regionCandidates(pieces: readonly LayoutItem[], region: Box, env: Env, limit: number): Layout[] {
  const regionEnv: Env = { ...env, zone: region };
  const short = Math.min(...pieces.map((i) => Math.min(i.w, i.h)));
  // Asked only whether anything fits, the first MIXED_FIT_ORDERS orders answer: a no costs every candidate it weighs.
  const take = (os: LayoutItem[][]): LayoutItem[][] => (limit === 1 ? os.slice(0, MIXED_FIT_ORDERS) : os);
  const plain = take(orders(pieces));
  const sets = stackSets(pieces, region, env.gap, env.q);
  const rng = createRng(MIXED_ORDER_SEED + pieces.length);
  const light = sets[0] === undefined ? null : take(orders(sets[0]));
  const varied = plain.map((o, i) => (light !== null && i > 0 && light[i] !== undefined && rng.next() < LOOSE_STACK_SHARE.mixed ? light[i] : o));
  const first = rowCountsIn(pieces.length, region, env.gap, short);
  // Fill's rules first, in a roomy region: rows of frames and stacks sharing their top and bottom, stacked to close one
  // width (closed.ts). The rows below only when the pieces do not close.
  // (Not for a yes-or-no fit question, `limit` 1: the rows answer it quickly, and the share search asks thousands.)
  if (first.more && limit > 1) {
    const closed = closedCandidates(pieces, region, env, 'mixed', MIXED_ORDER_SEED + pieces.length, limit, CLOSED_TRIES, CLOSED_NODES, (lay) => isValid(lay, regionEnv));
    if (closed.length > 0) return closed;
  }
  let found = candidates(varied, region, regionEnv, first.ks, limit, first.more);
  if (found.length > 0) return found;
  for (const set of sets) {
    const { ks, more } = rowCountsIn(set.length, region, env.gap, short);
    found = candidates(take(orders(set)), region, regionEnv, ks, limit, more);
    if (found.length > 0) return found;
  }
  if (!first.more) return found;
  const rest = Array.from({ length: pieces.length }, (_, i) => i + 1).filter((k) => !first.ks.includes(k));
  return candidates(plain, region, regionEnv, rest, limit, false);
}

/** The walked pool for `pieces` in `region`: up to `LOOK_POOL_SIZE` distinct layouts, best first. Empty when none fits. */
function regionPool(pieces: readonly LayoutItem[], region: Box, env: Env): Layout[] {
  return lookPool(regionCandidates(pieces, region, env, Infinity), region, env);
}

/** Mixed's rows as the share search's panel layout (search.ts `PanelLayout`). */
export const MIXED_PANEL: PanelLayout = {
  fits: (pieces, region, env) => regionCandidates(pieces, region, env, 1).length > 0,
  pool: regionPool,
  line: (region, short, env) => {
    const { ks, more } = rowCountsIn(2, region, env.gap, short);
    return more ? null : ks[0] === 1 ? 'row' : 'column';
  },
};

/** What a run came to. `leftovers` counts the pieces the greedy pass placed and `stacked` those hung in stacks; the rest hang singly in rows. */
export type MixedArrangement =
  | { readonly ok: true; readonly layout: Layout; readonly index: number; readonly count: number; readonly leftovers: number; readonly stacked: number }
  | { readonly ok: false; readonly stuck: readonly LayoutItem[] };

type Built = Spread;

/** How many runs' layouts `arrangeMixed` remembers: Shuffle repeats a request with the next seed, and a whole wall takes a second or more. */
const MEMO_SIZE = 8;

/** Recent runs' layouts, least recently used first, keyed on the request less its seed. Only successes are kept. */
const memo = new Map<string, Built>();

/** Forgets every remembered run. Timing tests call it so each timed call does the work. */
export function clearMixedCache(): void {
  memo.clear();
}

/**
 * The arrangement for a run: layout `seed mod count` of `buildMixed`'s. Exported for tests, which count what the rows,
 * the stacks and the greedy pass each placed.
 */
export function arrangeMixed(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick = false): MixedArrangement {
  const key = JSON.stringify([canonicalOrder(items).map((i) => [i.id, i.w, i.h, i.at]), obstacles, zone, { ...opts, seed: 0 }, quick]);
  let built = memo.get(key);
  if (built === undefined) built = buildMixed(items, obstacles, zone, opts, quick);
  else memo.delete(key);
  if ('stuck' in built) return { ok: false, stuck: built.stuck };
  memo.set(key, built);
  if (memo.size > MEMO_SIZE) memo.delete(memo.keys().next().value!);
  const index = variantIndex(opts.seed, built.layouts.length);
  // By id: a remembered run's layouts hold the items of the call that built it.
  const { layout, leftovers } = built.layouts[index]!;
  return { ok: true, layout, index, count: built.layouts.length, leftovers, stacked: layout.filter((f) => f.stacked).length };
}

/**
 * Every layout for a run, in walk order: the panels of a spread (search.ts `arrangeSpread`, with Mixed's rows as the
 * panel layout), or one group in the zone or else a panel. `quick` (the failure's questions): the first starting share
 * only, unsearched, and one layout.
 */
function buildMixed(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick: boolean): Built {
  return withSwaps(items, obstacles, zone, opts, quick, () => relayMixed(items, obstacles, zone, opts, quick));
}

/** The fresh layout of a run: `buildMixed` without the swaps. */
function relayMixed(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick: boolean): Built {
  const env = makeEnv(obstacles, zone, opts);
  if (!opts.spread) {
    const minSide = Math.min(...items.map((i) => Math.min(i.w, i.h)));
    for (const region of [zone, ...choosePanels(zone, obstacles, minSide, env.gap)]) {
      const pool = regionPool(items, region, env);
      if (pool.length > 0) return { layouts: pool.map((layout) => ({ layout, leftovers: 0 })) };
    }
    return { stuck: items };
  }

  return arrangeSpread(items, obstacles, zone, opts, MIXED_PANEL, quick ? { fits: LOOK_QUICK_FIT_BUDGET, passes: LOOK_QUICK_LEFTOVER_PASSES } : { fits: LOOK_FIT_BUDGET, passes: LOOK_LEFTOVER_PASSES }, quick);
}

export const layoutMixed: LayoutFn = (items, obstacles, zone, opts) => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [], variants: { index: 0, count: 1 } };
  const run = arrangeMixed(items, obstacles, zone, opts);
  if (!run.ok) {
    const env = makeEnv(obstacles, zone, opts);
    // The failure's questions each ask a quick arrangement (the first share only, unsearched, one layout), and only
    // LOOK_FIT_CALLS of them are asked: a full arrangement of a whole wall takes a second or more.
    let calls = LOOK_FIT_CALLS;
    const fits = (o: readonly Obstacle[], z: Rect, g: number): boolean => calls-- > 0 && arrangeMixed(items, o, z, { ...opts, gap: sx(g), seed: 0 }, true).ok;
    return explainFailure(items, obstacles, zone, opts, env, items.filter((it) => run.stuck.includes(it)), false, fits);
  }
  const at = new Map(run.layout.map((f) => [f.item.id, f]));
  const placements: Placement[] = items.map((item) => {
    const f = at.get(item.id)!;
    return { id: item.id, x: sx(f.x), y: sx(f.y) };
  });
  return { ok: true, placements, warnings: [], variants: { index: run.index, count: run.count } };
};
