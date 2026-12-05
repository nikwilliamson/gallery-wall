/**
 * Grid's and Row's pools, and Grid spread over a wall's panels. The layouts themselves are grid.ts's and row.ts's
 * formulas (`once`), unchanged; this file only gives them other orders of the pieces and walks what comes back.
 *
 *  1. Pool. Today's layout (the pieces in the order given) is first. Then the same formula runs on other orders of the
 *     pieces: Grid's into the same cells (`gridOrders`: height bands, area, width, seeded shuffles), Row's along the
 *     same line (`rowOrders`: seeded orders that alternate larger and smaller pieces). A result is kept when it is
 *     valid (`validatePlacements`) and puts different sizes in different places from every one kept before it. The
 *     kept ones after today's are scored (score.ts `scoreLook`, ties by their places), the best `LOOK_POOL_SIZE` taken
 *     and walked as Fill's pool is (pool.ts `walkPool`), today's staying first. `seed mod count` picks the layout, so
 *     seed 0 is always today's.
 *  2. Spread (Grid with `spread`). search.ts `arrangeSpread` shares the pieces among the zone's clear panels
 *     (share.ts `sharePieces`), lays each panel out with today's grid and its pool (`gridPanel`), and places what a
 *     panel's grid cannot hold with Salon's greedy placer. It is wrapped in look/swap.ts `withSwaps`, so a full wall
 *     whose pieces carry their places (`LayoutItem.at`) still places every piece. Runs are remembered, so Shuffle is
 *     instant, failures included. A spread that finds no room for every piece falls back to Grid without `spread`,
 *     failure and all.
 *
 * Pure and deterministic. The seeded orders are of the canonical order (`canonicalOrder`), so only today's layout
 * depends on the order the pieces arrive in, as it always has.
 */
import { sx, type Rect } from '@salon/geometry';
import { createRng } from '../rng';
import { canonicalOrder, variantIndex } from '../salon/layout';
import type { Env } from '../salon/plan';
import type { LayoutFn, LayoutItem, LayoutOptions, LayoutResult, LayoutSuccess, LayoutWarning, Obstacle, Placement } from '../types';
import { validatePlacements } from '../validate';
import { moved, walkPool } from './pool';
import { scoreLook } from './score';
import { arrangeSpread, type PanelLayout, type Spread } from './search';
import type { Layout } from './stacks';
import { withSwaps } from './swap';
import { GRID_ORDER_SEED, GRID_ORDERS, LOOK_FIT_BUDGET, LOOK_LEFTOVER_PASSES, LOOK_POOL_SIZE, ROW_ORDER_SEED, ROW_ORDERS } from './tuning';

/** One layout of a pool: the pieces where they hang, and the warnings the formula gave with it. */
interface Arranged {
  readonly layout: Layout;
  readonly warnings: LayoutWarning[];
}

function shuffled<T>(xs: readonly T[], rng: { int: (n: number) => number }): T[] {
  const order = [...xs];
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * Grid's orders of the pieces into cells, besides today's: tallest first and shortest first (height bands, so pieces
 * of like heights share a row), largest first and smallest first, widest first, then `GRID_ORDERS` seeded shuffles.
 * Each is of the canonical order, ties kept in it.
 */
export function gridOrders(items: readonly LayoutItem[]): LayoutItem[][] {
  const canon = canonicalOrder(items);
  const tallest = [...canon].sort((a, b) => b.h - a.h || b.w - a.w);
  const out = [tallest, [...tallest].reverse(), canon, [...canon].reverse(), [...canon].sort((a, b) => b.w - a.w || b.h - a.h)];
  const rng = createRng(GRID_ORDER_SEED + items.length);
  for (let k = 0; k < GRID_ORDERS && items.length > 1; k++) out.push(shuffled(canon, rng));
  return out;
}

/**
 * Row's orders besides today's: the pieces largest first, split into the larger half and the smaller half, and
 * interleaved so that neighbours differ in size, the larger half leading on even turns and the smaller on odd. The first
 * two take each half as it is; the rest shuffle each half, seeded (`ROW_ORDERS` in all).
 */
export function rowOrders(items: readonly LayoutItem[]): LayoutItem[][] {
  const canon = canonicalOrder(items);
  const half = Math.ceil(canon.length / 2);
  const rng = createRng(ROW_ORDER_SEED + items.length);
  const out: LayoutItem[][] = [];
  for (let k = 0; k < ROW_ORDERS && items.length > 1; k++) {
    const big = k < 2 ? canon.slice(0, half) : shuffled(canon.slice(0, half), rng);
    const small = k < 2 ? canon.slice(half) : shuffled(canon.slice(half), rng);
    const [lead, follow] = k % 2 === 0 ? [big, small] : [small, big];
    const order: LayoutItem[] = [];
    for (let i = 0; i < Math.max(lead.length, follow.length); i++) {
      if (lead[i] !== undefined) order.push(lead[i]!);
      if (follow[i] !== undefined) order.push(follow[i]!);
    }
    out.push(order);
  }
  return out;
}

/** Exact places and sizes, in no order: two layouts with one key hang the same sizes in the same places. */
const keyOf = (lay: Layout): string =>
  lay
    .map((f) => `${f.x},${f.y},${f.w},${f.h}`)
    .sort()
    .join(';');

/**
 * The pool of `once` for `items` (section 1): today's layout first, then what `orders` give, kept, scored and walked.
 * Today's failure when today's layout fails: the other orders are not tried.
 */
function orderPool(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
  once: LayoutFn,
  orders: readonly (readonly LayoutItem[])[],
): Arranged[] | LayoutResult {
  const today = once(items, obstacles, zone, opts);
  if (!today.ok) return today;
  // The validator's gap: Grid's gapX and gapY may be under `gap` (grid.ts).
  const gap = sx(Math.min(opts.gap, opts.gapX ?? opts.gap, opts.gapY ?? opts.gap));
  const anchorY = opts.anchorY ?? zone.y + zone.h / 2;
  const size = new Map(items.map((i) => [i.id, i]));
  const toLayout = (ps: readonly Placement[]): Layout =>
    ps.map((p) => {
      const item = size.get(p.id)!;
      return { item, x: p.x, y: p.y, w: item.w, h: item.h };
    });
  const first: Arranged = { layout: toLayout(today.placements), warnings: today.warnings };
  const seen = new Set([keyOf(first.layout)]);
  const rest: { readonly arranged: Arranged; readonly key: string; readonly score: number }[] = [];
  for (const order of orders) {
    const r = once(order, obstacles, zone, opts);
    if (!r.ok) continue;
    const layout = toLayout(r.placements);
    const key = keyOf(layout);
    if (seen.has(key)) continue;
    seen.add(key);
    if (validatePlacements(items, r.placements, obstacles, zone, gap).length > 0) continue;
    rest.push({ arranged: { layout, warnings: r.warnings }, key, score: scoreLook(layout, gap, anchorY, zone) });
  }
  rest.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const ranked = [first, ...rest.slice(0, LOOK_POOL_SIZE - 1).map((r) => r.arranged)];
  return walkPool(ranked, (a, b) => moved(a.layout, b.layout));
}

/** Layout `seed mod count` of `pool`, its placements in the order of `items`. */
function pick(items: readonly LayoutItem[], pool: readonly Arranged[], seed: number): LayoutSuccess {
  const index = variantIndex(seed, pool.length);
  const { layout, warnings } = pool[index]!;
  const at = new Map(layout.map((f) => [f.item.id, f]));
  const placements: Placement[] = items.map((item) => {
    const f = at.get(item.id)!;
    return { id: item.id, x: sx(f.x), y: sx(f.y) };
  });
  return { ok: true, placements, warnings, variants: { index, count: pool.length } };
}

/** Grid's layout for a call, without `spread`: its pool (section 1), or today's failure. */
export function pooledGrid(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, once: LayoutFn): LayoutResult {
  const pool = orderPool(items, obstacles, zone, opts, once, gridOrders(items));
  return Array.isArray(pool) ? pick(items, pool, opts.seed) : pool;
}

/** Row's layout for a call: its pool (section 1), or today's failure. */
export function pooledRow(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, once: LayoutFn): LayoutResult {
  const pool = orderPool(items, obstacles, zone, opts, once, rowOrders(items));
  return Array.isArray(pool) ? pick(items, pool, opts.seed) : pool;
}

/** A run's fixtures as obstacles again, for the formula: the share search hands each panel the run's environment. */
const OBSTACLES = new WeakMap<Env, Obstacle[]>();
function obstaclesOf(env: Env): Obstacle[] {
  let obs = OBSTACLES.get(env);
  if (obs === undefined) {
    obs = env.fixtures.map((f) => ({
      id: f.id,
      rect: f.box as Rect,
      clearance: sx(f.clearance),
      ...(f.void ? { role: 'void' as const } : f.piece === true ? { role: 'piece' as const } : {}),
    }));
    OBSTACLES.set(env, obs);
  }
  return obs;
}

/** Today's grid, and its pool, as the share search's panel layout (search.ts `PanelLayout`), for a run's options. */
function gridPanel(opts: LayoutOptions, once: LayoutFn): PanelLayout {
  // Each panel's grid sits on the run's centerline as far as the panel allows.
  const within = (env: Env): LayoutOptions => ({ ...opts, spread: false, seed: 0, anchorY: opts.anchorY ?? sx(Math.round(env.anchorY)) });
  return {
    fits: (pieces, region, env) => once(pieces, obstaclesOf(env), region as Rect, within(env)).ok,
    pool: (pieces, region, env) => {
      const pool = orderPool(pieces, obstaclesOf(env), region as Rect, within(env), once, gridOrders(pieces));
      return Array.isArray(pool) ? pool.map((a) => a.layout) : [];
    },
    line: (region, short, env) => (region.w < 2 * short + env.gap ? 'column' : region.h < 2 * short + env.gap ? 'row' : null),
  };
}

/** How many spread runs `gridSpread` remembers: Shuffle repeats a request with the next seed. */
const MEMO_SIZE = 8;

/** Recent spread runs' layouts, or the pieces they left stuck, least recently used first, keyed on the request less its seed. */
const memo = new Map<string, Spread>();

/** Forgets every remembered spread run. Timing tests call it so each timed call does the work. */
export function clearGridCache(): void {
  memo.clear();
}

/**
 * Grid with `spread` (section 2): layout `seed mod count` of the run's, or null when the pieces find no room spread
 * over the panels.
 */
export function gridSpread(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, once: LayoutFn): LayoutSuccess | null {
  const key = JSON.stringify([canonicalOrder(items).map((i) => [i.id, i.w, i.h, i.at]), obstacles, zone, { ...opts, seed: 0 }]);
  let built = memo.get(key);
  if (built === undefined) {
    const panel = gridPanel(opts, once);
    built = withSwaps(items, obstacles, zone, opts, false, () =>
      arrangeSpread(items, obstacles, zone, opts, panel, { fits: LOOK_FIT_BUDGET, passes: LOOK_LEFTOVER_PASSES }, false),
    );
  } else memo.delete(key);
  // A failure is remembered too: a repeated press on a wall the pieces cannot spread over costs nothing.
  memo.set(key, built);
  if (memo.size > MEMO_SIZE) memo.delete(memo.keys().next().value!);
  if ('stuck' in built) return null;
  return pick(
    items,
    built.layouts.map(({ layout }) => ({ layout, warnings: [] })),
    opts.seed,
  );
}
