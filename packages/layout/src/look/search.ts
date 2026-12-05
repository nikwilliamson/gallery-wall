/**
 * The share search and the leftover pass: how a spread run (a whole wall or an area) shares its pieces among the zone's
 * clear panels so that each panel's layout holds them, and places what a panel's layout leaves over. A look supplies
 * its own per-panel layout (`PanelLayout`): Mixed its rows (look/mixed.ts), Organic its blocks.
 *
 * A full wall (a fill's pieces) packs its panels tight, and a share by area overflows them. Starting shares: strips
 * filled first (`stripsFirst`), with the largest piece tried in each of the first roomy panels; as `sharePieces` made
 * them; best fit (`bestFitShares`). Each is improved by a capped search (`searchShares`), and the first whose leftovers
 * all find room is used. All the work is bounded by counts (look/tuning.ts), never the clock.
 */
import { sx, type Rect } from '@salon/geometry';
import { isValid } from '../salon/arrange';
import { pieceOf, type PlacedItem } from '../salon/blocks';
import { createBoard, place } from '../salon/board';
import { ceilQ, floorQ, right, top, type Box } from '../salon/box';
import { canonicalOrder } from '../salon/layout';
import { bestPosition } from '../salon/place';
import { makeEnv, type Env, type Plan } from '../salon/plan';
import type { Variant } from '../salon/variants';
import type { LayoutItem, LayoutOptions, Obstacle } from '../types';
import { moved } from './pool';
import { sharePieces } from './share';
import type { Layout } from './stacks';
import { LEFTOVER_EVALUATIONS, LOOK_LARGEST_TRIES, LOOK_POOL_SIZE, SHARE_SEARCH_EVALUATIONS, SHARE_SEARCH_SIDEWAYS } from './tuning';

/** A look's layout of one panel, as the search asks it. */
export interface PanelLayout {
  /** Whether `pieces` lay out in `region` at all. The search asks each set once per run, within the run's budget. */
  readonly fits: (pieces: readonly LayoutItem[], region: Box, env: Env) => boolean;
  /** The layouts of `pieces` in `region`, in Shuffle's walk order; empty when none fits. */
  readonly pool: (pieces: readonly LayoutItem[], region: Box, env: Env) => Layout[];
  /** 'row' or 'column' when `region` holds one line of pieces whose smallest short side is `short`; null when roomy. */
  readonly line: (region: Box, short: number, env: Env) => 'row' | 'column' | null;
}

/** What a spread run may spend, by count: new fit questions and leftover passes. */
export interface SpreadBudget {
  readonly fits: number;
  readonly passes: number;
}

/** A spread run's layouts in walk order, each with how many of its pieces the leftover pass placed; or the pieces stuck. */
export type Spread = { readonly layouts: readonly { readonly layout: Layout; readonly leftovers: number }[] } | { readonly stuck: readonly LayoutItem[] };

const sum = (vs: readonly number[]): number => vs.reduce((s, v) => s + v, 0);
const sameRect = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The pieces tallest first (then widest), ties by the canonical order. */
export const tallestFirst = (pieces: readonly LayoutItem[]): LayoutItem[] => canonicalOrder(pieces).sort((a, b) => b.h - a.h || b.w - a.w);

/** Answers of `fitsRegion` per run (its environment), keyed on the region and the pieces: the share search asks the same often. */
const FITS = new WeakMap<Env, Map<string, boolean>>();

/** Whether `pieces` lay out in `region` by `panel` at all, asked once per set and run, within the run's budget. More area than the region's never does. */
function fitsRegion(panel: PanelLayout, pieces: readonly LayoutItem[], region: Box, env: Env): boolean {
  if (sum(pieces.map((i) => i.w * i.h)) > region.w * region.h) return false;
  let memo = FITS.get(env);
  if (memo === undefined) FITS.set(env, (memo = new Map()));
  const key = `${region.x},${region.y},${region.w},${region.h}:${pieces.map((i) => i.id).sort().join(',')}`;
  let fits = memo.get(key);
  if (fits === undefined) {
    // Past the run's budget every new question is answered no: the run then leaves pieces over and ends.
    const budget = BUDGETS.get(env);
    if (budget !== undefined && budget.fits-- <= 0) return false;
    memo.set(key, (fits = panel.fits(pieces, region, env)));
  }
  return fits;
}

/**
 * What a run may still spend, by count: new fit questions (`fitsRegion`) and leftover passes (`placeLeftovers`). Keyed
 * on the run's environment. A full wall that does not fit would otherwise search every starting share to its end.
 */
const BUDGETS = new WeakMap<Env, { fits: number; passes: number }>();

/**
 * What of a share `panel` lays out: its pieces less those left out one at a time until the rest do (each time the
 * smallest whose leaving out is enough, else the smallest). The pieces left out are the leftovers.
 */
function rowsKept(panel: PanelLayout, pieces: readonly LayoutItem[], region: Box, env: Env): { kept: LayoutItem[]; leftovers: LayoutItem[] } {
  let kept = canonicalOrder(pieces);
  const leftovers: LayoutItem[] = [];
  while (kept.length > 0 && !fitsRegion(panel, kept, region, env)) {
    let out = kept.length - 1;
    for (let i = kept.length - 1; i >= 0; i--) {
      if (fitsRegion(panel, kept.filter((_, j) => j !== i), region, env)) {
        out = i;
        break;
      }
    }
    leftovers.push(kept[out]!);
    kept = kept.filter((_, j) => j !== out);
  }
  return { kept, leftovers };
}

/** The layouts for a share: `panel`'s pool of what it lays out, and the leftovers. All of it left out, the pool is one empty layout. */
function rowsFor(panel: PanelLayout, pieces: readonly LayoutItem[], region: Box, env: Env): { readonly pool: Layout[]; readonly leftovers: LayoutItem[] } {
  const { kept, leftovers } = rowsKept(panel, pieces, region, env);
  return { pool: kept.length === 0 ? [[]] : panel.pool(kept, region, env), leftovers };
}

/** Pieces as obstacles kept the gap away: what a later region must stay clear of. */
const asObstacles = (lay: Layout, gap: number): Obstacle[] =>
  lay.map((f) => ({ id: f.item.id, rect: { x: sx(f.x), y: sx(f.y), w: sx(f.w), h: sx(f.h) }, clearance: sx(gap), role: 'piece' as const }));

const meets = (a: Box, b: Box): boolean => a.x < right(b) && b.x < right(a) && a.y < top(b) && b.y < top(a);

export interface Leftover {
  readonly item: LayoutItem;
  /** The index of the region whose share it was. */
  readonly home: number;
}

/**
 * The leftovers placed by Salon's greedy placer (salon/place.ts `bestPosition`), largest first: each in its own region
 * first, then in the others in turn, on a board of the region holding what is already placed there, at the same gap.
 * What lies outside the region is kept the gap away. The layout with them; or the first leftover no region takes, and
 * how many of them were placed (the rest still tried after it).
 */
export function placeLeftovers(
  leftovers: readonly Leftover[],
  regions: readonly Box[],
  layout: Layout,
  obstacles: readonly Obstacle[],
  opts: LayoutOptions,
): { readonly layout: Layout } | { readonly stuck: LayoutItem; readonly placed: number } {
  const placed = [...layout];
  let stuck: LayoutItem | null = null;
  const home = new Map(leftovers.map((l) => [l.item, l.home]));
  for (const item of canonicalOrder(leftovers.map((l) => l.item))) {
    const own = home.get(item)!;
    const tries = [own, ...regions.map((_, r) => r).filter((r) => r !== own)];
    let at: PlacedItem | null = null;
    for (const r of tries) {
      const region = regions[r]!;
      if (item.w > region.w || item.h > region.h) continue;
      const within = placed.filter((f) => meets(f, region));
      const beyond = placed.filter((f) => !meets(f, region));
      const env = makeEnv([...obstacles, ...asObstacles(beyond, opts.gap)], region, opts);
      const plan: Plan = { mode: 'region', region, axisX: region.x + region.w / 2, anchorY: env.anchorY, center: null };
      const piece = pieceOf(item);
      const variant: Variant = { order: [piece], targets: [region], norm: 2, bottomLeft: false, edge: -1, lift: 0, swing: 0 };
      const board = createBoard(env, plan, variant, LEFTOVER_EVALUATIONS);
      for (const f of within) place(board, pieceOf(f.item), f.x, f.y);
      const pos = bestPosition(board, piece);
      if (pos !== null) {
        at = { item, x: pos.x, y: pos.y, w: item.w, h: item.h };
        break;
      }
    }
    if (at === null) stuck ??= item;
    else placed.push(at);
  }
  return stuck === null ? { layout: placed } : { stuck, placed: placed.length - layout.length };
}

/**
 * The layout's rows pushed to the region's sides: each row flush left or right, the block flush to the bottom or top.
 * Centred rows leave their slack in thin strips either side; pushed together it is one strip a leftover may fit.
 * Only the valid ones.
 */
function flushVariants(lay: Layout, region: Box, env: Env): Layout[] {
  if (lay.length === 0) return [];
  const { q } = env;
  const rows: PlacedItem[][] = [];
  for (const f of [...lay].sort((a, b) => 2 * a.y + a.h - (2 * b.y + b.h))) {
    const row = rows.find((r) => Math.abs(2 * r[0]!.y + r[0]!.h - (2 * f.y + f.h)) <= 4 * q);
    if (row === undefined) rows.push([f]);
    else row.push(f);
  }
  const low = Math.min(...lay.map((f) => f.y));
  const high = Math.max(...lay.map((f) => top(f)));
  const regionEnv: Env = { ...env, zone: region };
  const out: Layout[] = [];
  for (const side of [-1, 1])
    for (const dy of [ceilQ(region.y - low, q), floorQ(top(region) - high, q)]) {
      const v = rows.flatMap((row) => {
        const l = Math.min(...row.map((f) => f.x));
        const r = Math.max(...row.map((f) => right(f)));
        const dx = side < 0 ? ceilQ(region.x - l, q) : floorQ(right(region) - r, q);
        return row.map((f) => ({ ...f, x: f.x + dx, y: f.y + dy }));
      });
      if (isValid(v, regionEnv)) out.push(v);
    }
  return out;
}

interface Group {
  readonly region: Box;
  readonly pieces: readonly LayoutItem[];
}

/**
 * Every layout of a spread run, in walk order, or the pieces that found no room. The pieces are shared among the zone's
 * clear panels (share.ts `sharePieces`); each panel is laid out by `panel`; a share whose panel is the whole zone goes
 * last, clear of the others. What a panel's layout cannot hold is left over (`rowsKept`) and placed afterwards by Salon's
 * greedy placer (`placeLeftovers`). The work is bounded by `budget`, counts of new fit questions and leftover passes.
 * `quick` (a failure's questions): the first starting share only, unsearched, and one layout.
 */
export function arrangeSpread(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
  panel: PanelLayout,
  budget: SpreadBudget,
  quick: boolean,
): Spread {
  const env = makeEnv(obstacles, zone, opts);
  BUDGETS.set(env, { fits: budget.fits, passes: budget.passes });
  const share = sharePieces(items, obstacles, zone, opts.gap);
  const groups: Group[] = (share.kind === 'one' ? [{ region: share.region as Box, pieces: items }] : share.panels.map((region, k) => ({ region: region as Box, pieces: share.shares[k]! }))).filter((g) => g.pieces.length > 0);
  const regions = groups.map((g) => g.region);
  // A share whose panel is the whole zone overlaps the panels: its rows are laid out after theirs, clear of them.
  const isWhole = groups.map((g) => share.kind === 'spread' && sameRect(g.region, zone));
  const panelIdx = groups.map((_, k) => k).filter((k) => !isWhole[k]);
  const panelRegions = panelIdx.map((k) => regions[k]!);

  // Starting shares: strips filled first (`stripsFirst`), the largest piece in each of the first roomy panels and then
  // wherever best fit puts it; as `sharePieces` made them; best fit tallest first and largest first (`bestFitShares`).
  // Each is improved by the budgeted search (`searchShares`), and the first whose leftovers all find room is used. The
  // run's budget (`BUDGETS`) bounds them all together.
  const pieces = panelIdx.flatMap((k) => groups[k]!.pieces);
  const starts: (() => LayoutItem[][])[] = [
    ...panelRegions.slice(0, LOOK_LARGEST_TRIES).map((_, k) => () => stripsFirst(panel, pieces, panelRegions, env, k)),
    () => panelIdx.map((k) => [...groups[k]!.pieces]),
    () => stripsFirst(panel, pieces, panelRegions, env),
    () => joined(bestFitShares(panel, tallestFirst(pieces), panelRegions, env)),
    () => joined(bestFitShares(panel, canonicalOrder(pieces), panelRegions, env)),
  ];
  const attempts = starts.slice(0, quick ? 1 : starts.length).map((start) => (): Split => {
    const shares = quick ? start() : searchShares(panel, start(), panelRegions, env, SHARE_SEARCH_EVALUATIONS);
    const split = shares.map((share, t) => rowsKept(panel, share, panelRegions[t]!, env));
    return { kept: split.map((r) => r.kept), left: split.map((r) => r.leftovers) };
  });
  let stuck: readonly LayoutItem[] = items;
  for (const attempt of attempts) {
    const { kept, left } = attempt();
    const run = spreadLayouts(panel, groups, isWhole, panelIdx, kept, left, obstacles, zone, opts, env, quick);
    if ('stuck' in run) {
      if (stuck === items) stuck = run.stuck;
      continue;
    }
    return { layouts: walkHalf(quick ? run : withMirrors(run, panelRegions, env)) };
  }
  return { stuck };
}

/**
 * Each layout followed by its mirror image, every panel's pieces mirrored left to right within the panel, where that is
 * valid and moves something; then the first LOOK_POOL_SIZE (or as many as there were, if more). A panel whose pool
 * holds few layouts varies little from one Shuffle to the next; mirrored, all its pieces change places, in the same look.
 * A layout that looks exactly like one already kept (the same boxes; a mirror that lands on another layout) is left
 * out, so the count Shuffle shows is of layouts that differ. Not by `canonicalKey`: that counts a mirror image as the
 * same layout, and the mirrors are the point here.
 */
function withMirrors<T extends { readonly layout: Layout }>(run: readonly T[], panels: readonly Box[], env: Env): T[] {
  const inside = (f: Box, r: Box): boolean => f.x >= r.x && f.y >= r.y && right(f) <= right(r) && top(f) <= top(r);
  const out: T[] = [];
  const seen = new Set<string>();
  const keep = (entry: T): void => {
    const key = boxesKey(entry.layout);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(entry);
  };
  for (const entry of run) {
    keep(entry);
    const flipped = entry.layout.map((f) => {
      const panel = panels.find((r) => inside(f, r));
      return panel === undefined ? f : { ...f, x: panel.x + right(panel) - right(f) };
    });
    if (moved(entry.layout, flipped) > 0 && isValid(flipped, env)) keep({ ...entry, layout: flipped });
  }
  return out.slice(0, Math.max(run.length, LOOK_POOL_SIZE));
}

/** A layout's boxes, in a fixed order: two layouts that look exactly alike have the same key. */
function boxesKey(layout: readonly Box[]): string {
  return layout
    .map((f) => `${f.x},${f.y},${f.w},${f.h}`)
    .sort()
    .join(';');
}

/**
 * A spread run's layouts re-walked so that each Shuffle moves at least half the pieces when it can. Layout `j` takes
 * each panel's `j`th, so a panel with a short pool repeats and one with a single layout never moves; walked panel by
 * panel, the whole can move little from one step to the next. After the first: of those left, the first (in walk
 * order) that moves at least half the pieces from the one before (pool.ts `moved`), else the one that moves most.
 */
function walkHalf<T extends { readonly layout: Layout }>(run: readonly T[]): T[] {
  if (run.length < 3) return [...run];
  const out: T[] = [run[0]!];
  const rest = run.slice(1);
  while (rest.length > 0) {
    const last = out[out.length - 1]!.layout;
    let pick = rest.findIndex((r) => 2 * moved(last, r.layout) >= r.layout.length);
    if (pick < 0) {
      pick = 0;
      for (let i = 1; i < rest.length; i++) if (moved(last, rest[i]!.layout) > moved(last, rest[pick]!.layout)) pick = i;
    }
    out.push(...rest.splice(pick, 1));
  }
  return out;
}

interface Split {
  readonly kept: LayoutItem[][];
  readonly left: LayoutItem[][];
}

/**
 * Shares that fill the panels of one row or one column first (`PanelLayout.line`), the smallest first, each with the pieces
 * that use most of its length (a knapsack over widths, or heights, at the gap), then share the rest among the roomy
 * panels best fit. A fill packs its strips tight; shared by area they overflow, and a roomy panel has slack to spare.
 */
function stripsFirst(panel: PanelLayout, pieces: readonly LayoutItem[], regions: readonly Box[], env: Env, largestAt = -1): LayoutItem[][] {
  const short = Math.min(...pieces.map((i) => Math.min(i.w, i.h)));
  const shares: LayoutItem[][] = regions.map(() => []);
  let rest = canonicalOrder(pieces);
  const lineOf = (t: number): 'row' | 'column' | null => panel.line(regions[t]!, short, env);
  const strips = regions.map((_, t) => t).filter((t) => lineOf(t) !== null).sort((a, b) => regions[a]!.w * regions[a]!.h - regions[b]!.w * regions[b]!.h || a - b);
  for (const t of strips) {
    const r = regions[t]!;
    const row = lineOf(t) === 'row';
    const fit = rest.filter((i) => i.w <= r.w && i.h <= r.h);
    const len = (i: LayoutItem): number => (row ? i.w : i.h) + env.gap;
    const cap = (row ? r.w : r.h) + env.gap;
    // best[c]: the most length a subset of the first pieces reaches within c, and the subset.
    let best: { len: number; set: LayoutItem[] }[] = Array.from({ length: cap + 1 }, () => ({ len: 0, set: [] }));
    for (const i of fit) {
      const l = len(i);
      const next = best.slice();
      for (let c = l; c <= cap; c++) if (best[c - l]!.len + l > next[c]!.len) next[c] = { len: best[c - l]!.len + l, set: [...best[c - l]!.set, i] };
      best = next;
    }
    let take = best[cap]!.set;
    while (take.length > 0 && !fitsRegion(panel, take, r, env)) take = take.slice(0, -1);
    shares[t] = take;
    rest = rest.filter((i) => !take.includes(i));
  }
  const roomy = regions.map((_, t) => t).filter((t) => !strips.includes(t));
  if (roomy.length === 0) {
    if (rest.length > 0) shares[strips[strips.length - 1] ?? 0]!.push(...rest);
    return shares;
  }
  const big = rest[0];
  const first = big !== undefined && largestAt >= 0 && largestAt < roomy.length ? { item: big, at: largestAt } : null;
  const split = bestFitShares(panel, tallestFirst(rest), roomy.map((t) => regions[t]!), env, first);
  roomy.forEach((t, k) => shares[t]!.push(...split.kept[k]!, ...split.left[k]!));
  return shares;
}

/** How far apart in area a piece and the two it swaps for may be, as a share of the piece's. */
const SWAP_AREA_SLACK = 0.35;

/** A split's shares: each panel's kept pieces and its leftovers together. */
const joined = (split: Split): LayoutItem[][] => split.kept.map((k, t) => [...k, ...split.left[t]!]);

/**
 * The shares improved by a budgeted search, so fewer pieces are left over from the rows. A share's leftovers are what
 * `rowsKept` leaves out; the cost is their area. Each round takes the leftovers largest first and tries, panel by panel
 * (most slack first): moving the leftover there, then swapping it for one of that panel's pieces, or two smaller ones,
 * which go to its own; failing those, swapping a piece of a panel with leftovers for one or two of another panel's. The
 * first change that lowers the cost is kept and the round starts again; when none does, a change that keeps it, to
 * shares not seen before, up to SHARE_SEARCH_SIDEWAYS times. The best shares seen are returned. `budget` counts the
 * shares weighed (each a `rowsKept`), so the work is bounded by a count, not the clock.
 */
function searchShares(panel: PanelLayout, start: readonly (readonly LayoutItem[])[], regions: readonly Box[], env: Env, budget: number): LayoutItem[][] {
  let shares = start.map((s) => canonicalOrder(s));
  const memo = new Map<string, LayoutItem[]>();
  let left = budget;
  const leftoversOf = (share: readonly LayoutItem[], t: number): LayoutItem[] | null => {
    const key = `${t}:${share.map((i) => i.id).sort().join(',')}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    if (left <= 0) return null;
    left--;
    const out = rowsKept(panel, share, regions[t]!, env).leftovers;
    memo.set(key, out);
    return out;
  };
  const area = (ps: readonly LayoutItem[]): number => sum(ps.map((i) => i.w * i.h));
  const fitsDims = (i: LayoutItem, t: number): boolean => i.w <= regions[t]!.w && i.h <= regions[t]!.h;
  let lefts = shares.map((s, t) => leftoversOf(s, t) ?? []);
  const stateKey = (ss: readonly (readonly LayoutItem[])[]): string => ss.map((x) => x.map((i) => i.id).sort().join(',')).join('|');
  const visited = new Set([stateKey(shares)]);
  let best = { shares, lefts };
  let sidewaysLeft = SHARE_SEARCH_SIDEWAYS;
  for (;;) {
    if (lefts.every((l) => l.length === 0)) return shares;
    const slack = (t: number): number => regions[t]!.w * regions[t]!.h - area(shares[t]!);
    const panels = regions.map((_, t) => t).sort((a, b) => slack(b) - slack(a) || a - b);
    const leftovers = canonicalOrder(lefts.flat());
    type Step = { shares: LayoutItem[][]; lefts: LayoutItem[][]; key: string };
    let chosen: Step | null = null;
    let sideways: Step | null = null;
    search: for (const piece of leftovers) {
      const a = lefts.findIndex((l) => l.includes(piece));
      for (const b of panels) {
        if (b === a || !fitsDims(piece, b)) continue;
        const without = shares[a]!.filter((i) => i !== piece);
        // The leftover moved to b, then swapped for one or two smaller pieces of b, which go to a.
        const swaps: LayoutItem[][] = [[]];
        for (const x of shares[b]!) if (fitsDims(x, a)) swaps.push([x]);
        const smaller = shares[b]!.filter((i) => i.w * i.h < piece.w * piece.h && fitsDims(i, a));
        for (let i = 0; i < smaller.length; i++) for (let j = i + 1; j < smaller.length; j++) if (area([smaller[i]!, smaller[j]!]) < piece.w * piece.h * 2) swaps.push([smaller[i]!, smaller[j]!]);
        for (const swap of swaps) {
          const nextA = canonicalOrder([...without, ...swap]);
          const nextB = canonicalOrder([...shares[b]!.filter((i) => !swap.includes(i)), piece]);
          const la = leftoversOf(nextA, a);
          const lb = leftoversOf(nextB, b);
          if (la === null || lb === null) return best.shares;
          const before = area(lefts[a]!) + area(lefts[b]!);
          const after = area(la) + area(lb);
          const next = shares.map((s, t) => (t === a ? nextA : t === b ? nextB : s));
          const key = stateKey(next);
          if (after < before || (after === before && sideways === null && !visited.has(key))) {
            const step = { shares: next, lefts: lefts.map((l, t) => (t === a ? la : t === b ? lb : l)), key };
            if (after < before) {
              chosen = step;
              break search;
            }
            sideways = step;
          }
        }
      }
    }
    // Nothing involving a leftover helps: swap two pieces between panels, from the panels with leftovers outwards.
    if (chosen === null) {
      const owners = panels.filter((t) => lefts[t]!.length > 0);
      swap: for (const a of owners)
        for (const b of panels) {
          if (b === a) continue;
          // One for one, and one for two of about its area.
          const groupsB: LayoutItem[][] = shares[b]!.map((y) => [y]);
          const sb = shares[b]!;
          for (let i = 0; i < sb.length; i++) for (let j = i + 1; j < sb.length; j++) groupsB.push([sb[i]!, sb[j]!]);
          for (const x of shares[a]!)
            for (const ys of groupsB) {
              if (ys.length === 1 && x.w === ys[0]!.w && x.h === ys[0]!.h) continue;
              if (ys.length === 2 && Math.abs(area(ys) - x.w * x.h) > SWAP_AREA_SLACK * x.w * x.h) continue;
              if (!fitsDims(x, b) || ys.some((y) => !fitsDims(y, a))) continue;
              const nextA = canonicalOrder([...shares[a]!.filter((i) => i !== x), ...ys]);
              const nextB = canonicalOrder([...shares[b]!.filter((i) => !ys.includes(i)), x]);
              const next = shares.map((s, t) => (t === a ? nextA : t === b ? nextB : s));
              const key = stateKey(next);
              if (visited.has(key)) continue;
              const la = leftoversOf(nextA, a);
              const lb = leftoversOf(nextB, b);
              if (la === null || lb === null) return best.shares;
              const before = area(lefts[a]!) + area(lefts[b]!);
              const after = area(la) + area(lb);
              if (after > before) continue;
              const step = { shares: next, lefts: lefts.map((l, t) => (t === a ? la : t === b ? lb : l)), key };
              if (after < before) {
                chosen = step;
                break swap;
              }
              sideways ??= step;
            }
        }
    }
    // No change lowers the cost: take a change that keeps it, to a share not seen before, a few times.
    if (chosen === null && sideways !== null && sidewaysLeft-- > 0) chosen = sideways;
    if (chosen === null) return best.shares;
    shares = chosen.shares;
    lefts = chosen.lefts;
    visited.add(chosen.key);
    if (area(lefts.flat()) < area(best.lefts.flat())) best = { shares, lefts };
  }
}

/**
 * The panels' pieces shared again, best fit: in `order`, each goes to the panel whose rows still lay out with it and
 * which it leaves the least spare area; one no panel's rows take is a leftover of the largest panel it fits.
 */
function bestFitShares(panel: PanelLayout, order: readonly LayoutItem[], regions: readonly Box[], env: Env, first: { readonly item: LayoutItem; readonly at: number } | null = null): Split {
  const kept: LayoutItem[][] = regions.map(() => []);
  const left: LayoutItem[][] = regions.map(() => []);
  if (first !== null) {
    kept[first.at]!.push(first.item);
    order = order.filter((i) => i !== first.item);
  }
  const need = (ps: readonly LayoutItem[]): number => sum(ps.map((i) => (i.w + env.gap) * (i.h + env.gap)));
  for (const item of order) {
    const fitsIn = regions.map((_, t) => t).filter((t) => item.w <= regions[t]!.w && item.h <= regions[t]!.h);
    const spare = (t: number): number => regions[t]!.w * regions[t]!.h - need([...kept[t]!, item]);
    const takers = fitsIn.filter((t) => fitsRegion(panel, [...kept[t]!, item], regions[t]!, env));
    if (takers.length > 0) kept[takers.reduce((a, b) => (spare(b) < spare(a) ? b : a))]!.push(item);
    else left[fitsIn[0] ?? 0]!.push(item);
  }
  return { kept, left };
}

/**
 * The layouts of a spread, given what each panel (`panelIdx`) lays out as rows and its leftovers. Layout j takes each
 * panel's j-th rows, wrapping, then the rows of a whole-zone share clear of them, then places the leftovers; a j whose
 * leftovers do not fit is skipped. The first stuck leftover when none fits.
 */
function spreadLayouts(
  panel: PanelLayout,
  groups: readonly Group[],
  isWhole: readonly boolean[],
  panelIdx: readonly number[],
  kept: readonly LayoutItem[][],
  left: readonly LayoutItem[][],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
  env: Env,
  quick = false,
): { layout: Layout; leftovers: number }[] | { readonly stuck: readonly LayoutItem[] } {
  const regions = groups.map((g) => g.region);
  const rows = groups.map((g, k) => {
    const at = panelIdx.indexOf(k);
    if (at < 0) return null;
    return { pool: kept[at]!.length === 0 ? [[]] : panel.pool(canonicalOrder(kept[at]!), g.region, env), leftovers: left[at]! };
  });
  const budget = BUDGETS.get(env);
  const count0 = quick ? 1 : Math.max(1, ...rows.map((r) => (r === null ? 0 : r.pool.length)));
  const made: { layout: Layout; leftovers: number }[] = [];
  let stuck: readonly LayoutItem[] | null = null;
  for (let j = 0; j < count0; j++) {
    let layout: PlacedItem[] = rows.flatMap((r) => (r === null ? [] : r.pool[j % r.pool.length]!));
    const leftovers: Leftover[] = rows.flatMap((r, k) => (r === null ? [] : r.leftovers.map((item) => ({ item, home: k }))));
    groups.forEach((g, k) => {
      if (!isWhole[k]) return;
      const whole = rowsFor(panel, g.pieces, g.region, makeEnv([...obstacles, ...asObstacles(layout, env.gap)], zone, opts));
      layout = [...layout, ...whole.pool[j % whole.pool.length]!];
      leftovers.push(...whole.leftovers.map((item) => ({ item, home: k })));
    });
    // Leftover passes come out of the run's budget; with none left, the layout counts as not fitting.
    const pass = (lay: Layout): ReturnType<typeof placeLeftovers> => {
      if (leftovers.length === 0) return { layout: lay };
      if (budget !== undefined && budget.passes-- <= 0) return { stuck: leftovers[0]!.item, placed: 0 };
      return placeLeftovers(leftovers, regions, lay, obstacles, opts);
    };
    let done = pass(layout);
    if ('stuck' in done && !isWhole.includes(true)) {
      // Push one panel's rows aside at a time, keeping a push that lets more leftovers in, until they all fit.
      const lays = rows.map((r) => (r === null ? [] : r.pool[j % r.pool.length]!));
      const homes = new Set(leftovers.map((l) => l.home));
      const order = lays.map((_, k) => k).sort((a, b) => Number(homes.has(b)) - Number(homes.has(a)) || a - b);
      for (const k of order) {
        if (!('stuck' in done)) break;
        for (const v of flushVariants(lays[k]!, regions[k]!, env)) {
          const tried = lays.map((l, i) => (i === k ? v : l));
          const again = pass(tried.flat());
          if (!('stuck' in again) || again.placed > done.placed) {
            lays[k] = v;
            done = again;
            break;
          }
        }
      }
    }
    if ('stuck' in done) {
      stuck ??= [done.stuck];
      continue;
    }
    made.push({ layout: done.layout, leftovers: leftovers.length });
  }
  return made.length > 0 ? made : { stuck: stuck ?? [] };
}
