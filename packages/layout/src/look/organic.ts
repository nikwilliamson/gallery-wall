/**
 * Organic mode: a fixed set of pieces hung as a salon hang. The largest pieces are anchors near the centre, the smaller
 * ones are gathered into blocks set beside and around them, and no row runs across the wall. Every piece is placed
 * exactly once and nothing is added. The share search and the leftover pass are search.ts's, as Mixed's are; this file
 * holds Organic's layout of one panel (`ORGANIC_PANEL`) and the entry point.
 *
 *  0. Swaps. A wall too full to lay out afresh (look/swap.ts `withSwaps`: pieces that all have a place, padded density
 *     over LOOK_SWAP_DENSITY) is rearranged by swapping its pieces among their places; a fresh layout that cannot place
 *     every piece falls back to the same. The steps below are the fresh layout.
 *  1. Regions. With `spread`, search.ts `arrangeSpread` shares the pieces among the zone's clear panels and lays each
 *     out with `ORGANIC_PANEL`. Without it, the pieces stay one group: in the zone, or else in its largest clear panel
 *     that holds them.
 *  2. A roomy panel. The largest piece is the anchor, its centre on the panel's centre on the centerline as far as the
 *     panel allows (or set to one side, when that is what makes room). From ORGANIC_TWO_ANCHORS_FROM pieces a second
 *     large piece may join it, above or beside, as one core. The rest go into blocks (salon/blocks.ts `toPieces`:
 *     small frames paired into stacks and short rows, or each on its own), and the blocks are shared, in a few orders,
 *     among four stacks around the core: left and right of it, above and below it. Two shapes: a pinwheel (the side
 *     stacks the panel's full height, those above and below as wide as the core) and a cross (the reverse). Each stack
 *     lays its blocks in tiers, short rows whose joints miss the tier below's; the side stacks sit against the core,
 *     set up and down from each other (ORGANIC_SHIFT_GAPS) so their tiers do not line up.
 *  3. A panel that holds one line (a strip above a door holds a row; a panel too narrow for two pieces side by side, a
 *     column): the largest piece in the middle, nearest the centre, the rest either side of it in a few orders.
 *  4. Kept only: valid layouts (salon/arrange.ts `isValid`) whose largest piece anchors them (`anchored`: in the middle
 *     third across, as near the centerline as the median piece) and whose longest horizontal line through the gaps runs
 *     across under ORGANIC_LINE_SHARE of its width (`rowLineShare`). A share that gives none hangs in Mixed's rows
 *     instead (`MIXED_PANEL`), so the search can still place every piece. The pool (pool.ts `lookPool`) scores them, keeps the distinct best and walks them as Fill's pool
 *     is; `seed mod count` picks the layout. Runs are remembered (`arrangeOrganic`), so Shuffle is instant.
 *  5. Failure. If the pieces find no room, the run fails as Salon's does (salon/fit.ts), its questions answered by quick
 *     runs of this layout (LOOK_FIT_CALLS of them). Nothing is placed partly. All the work is bounded by counts
 *     (look/tuning.ts), never the clock.
 *
 * Pure and deterministic, and a function of the set of pieces, not the order they arrive in (`canonicalOrder`).
 */
import { sx, type Rect } from '@salon/geometry';
import { choosePanels } from '../fill/panels';
import { createRng } from '../rng';
import { isValid } from '../salon/arrange';
import { framesOf, join, toPieces, type Pairing, type Piece, type PlacedItem } from '../salon/blocks';
import { ceilQ, floorQ, right, top, type Box } from '../salon/box';
import { explainFailure } from '../salon/fit';
import { canonicalOrder, variantIndex } from '../salon/layout';
import { makeEnv, type Env } from '../salon/plan';
import type { LayoutFn, LayoutItem, LayoutOptions, Obstacle, Placement } from '../types';
import { closedCandidates } from './closed';
import { MIXED_PANEL } from './mixed';
import { lookPool } from './pool';
import { arrangeSpread, type PanelLayout, type Spread } from './search';
import type { Layout, Spot } from './stacks';
import { withSwaps, type LookBuilt } from './swap';
import {
  CLOSED_NODES,
  CLOSED_TRIES,
  LOOK_FIT_BUDGET,
  LOOK_FIT_CALLS,
  LOOK_LEFTOVER_PASSES,
  LOOK_QUICK_FIT_BUDGET,
  LOOK_QUICK_LEFTOVER_PASSES,
  ORGANIC_FIT_ORDERS,
  ORGANIC_LINE_SHARE,
  ORGANIC_ORDER_SEED,
  ORGANIC_ORDERS,
  ORGANIC_POOL_CANDIDATES,
  ORGANIC_SHIFT_GAPS,
  ORGANIC_TIER_ROTATIONS,
  ORGANIC_TWO_ANCHORS_FROM,
} from './tuning';

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
const area = (b: { readonly w: number; readonly h: number }): number => b.w * b.h;

/** How small frames are grouped into blocks, in the order a region tries them: stacks, short rows, each on its own. */
const PAIRINGS: readonly Pairing[] = ['column', 'row', 'none'];

/** The panel's centre on the centerline: its middle across, and the centerline as far as the panel reaches it. */
function centreOf(region: Box, env: Env): { readonly cx: number; readonly cy: number } {
  return { cx: region.x + region.w / 2, cy: clamp(env.anchorY, region.y, top(region)) };
}

/** `xs` (the first as it is), then `ORGANIC_ORDERS - 1` seeded shuffles of it. */
function orders<T>(xs: readonly T[], seed: number): T[][] {
  const out = [[...xs]];
  const rng = createRng(seed);
  for (let k = 1; k < ORGANIC_ORDERS && xs.length > 1; k++) {
    const order = [...xs];
    for (let i = order.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    out.push(order);
  }
  return out;
}

/**
 * Whether the largest piece of `lay` (by area) anchors it: with three or more pieces, its centre lies in the middle
 * third of `region`'s width and is at least as near the centerline as the median piece's.
 */
function anchored(lay: Layout, region: Box, env: Env): boolean {
  if (lay.length < 3) return true;
  // Of pieces tied for largest, the one nearest the centerline.
  const off = (f: PlacedItem): number => Math.abs(f.y + f.h / 2 - env.anchorY);
  let big = lay[0]!;
  for (const f of lay) if (area(f) > area(big) || (area(f) === area(big) && off(f) < off(big))) big = f;
  const cx = big.x + big.w / 2;
  if (cx < region.x + region.w / 3 || cx > region.x + (2 * region.w) / 3) return false;
  const offs = lay.map(off).sort((a, b) => a - b);
  return off(big) <= offs[Math.floor(offs.length / 2)]!;
}

/**
 * The longest horizontal line through the gaps of `lay`, as a share of its width. A line at height y (the middle of
 * a gap above or below a piece) runs where nothing crosses y and pieces lie both below and above it, across holes no
 * wider than two gaps (the joints between neighbours), and stops at a piece that crosses it. It counts only where it
 * runs between two or more pieces side by side below it and two or more above it (pieces each the nearest on its
 * side along at least half its width), as the line between two rows does. A line along one piece's edge is that piece's edge:
 * pieces above a large one, or one piece above another in a column, are not rows.
 */
export function rowLineShare(lay: readonly Box[], gap: number): number {
  if (lay.length < 3) return 0;
  const lo = Math.min(...lay.map((b) => b.x));
  const hi = Math.max(...lay.map((b) => right(b)));
  const xs = [...new Set(lay.flatMap((b) => [b.x, right(b)]))].sort((a, b) => a - b);
  let longest = 0;
  for (const y of new Set(lay.flatMap((b) => [b.y - gap / 2, top(b) + gap / 2]))) {
    let open = false;
    let from = 0;
    let to = 0;
    let lastSep = -Infinity;
    // How far along the run each piece is the nearest below, and above.
    const below = new Map<Box, number>();
    const above = new Map<Box, number>();
    const sides = (m: Map<Box, number>): number => [...m].filter(([f, len]) => 2 * len >= f.w).length;
    const close = (): void => {
      if (open && sides(below) >= 2 && sides(above) >= 2) longest = Math.max(longest, to - from);
      open = false;
      below.clear();
      above.clear();
    };
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = xs[i]!;
      const b = xs[i + 1]!;
      const m = (a + b) / 2;
      let blocked = false;
      let under: Box | null = null;
      let over: Box | null = null;
      for (const f of lay) {
        if (!(f.x < m && m < right(f))) continue;
        if (f.y < y && y < top(f)) blocked = true;
        else if (top(f) <= y) {
          if (under === null || top(f) > top(under)) under = f;
        } else if (over === null || f.y < over.y) over = f;
      }
      if (blocked) {
        close();
        continue;
      }
      if (under === null || over === null) {
        if (b - lastSep > 2 * gap) close();
        continue;
      }
      if (!open) {
        open = true;
        from = a;
      }
      to = b;
      lastSep = b;
      below.set(under, (below.get(under) ?? 0) + b - a);
      above.set(over, (above.get(over) ?? 0) + b - a);
    }
    close();
  }
  return hi > lo ? longest / (hi - lo) : 0;
}

/** Whether a candidate is kept: valid in its region, anchored by its largest piece, and not rows. */
const keeps = (lay: Layout, region: Box, env: Env): boolean =>
  isValid(lay, { ...env, zone: region }) && anchored(lay, region, env) && rowLineShare(lay, env.gap) <= ORGANIC_LINE_SHARE;

/** 'row' or 'column' when `region` holds one line of pieces whose smallest short side is `short`; null when roomy. */
function lineOf(region: Box, short: number, gap: number): 'row' | 'column' | null {
  if (region.w < 2 * short + gap) return 'column';
  if (region.h < 2 * short + gap) return 'row';
  return null;
}

/**
 * Candidates for a region that holds one line: the largest piece nearest the centre, the rest of each order dealt
 * either side of it, nearest first, both ways round. A row's pieces each sit on the centerline as far as the strip
 * allows; a column's are set left and right of the middle in turn, so like sizes do not line up.
 */
function lineCandidates(pieces: readonly LayoutItem[], region: Box, env: Env, line: 'row' | 'column', limit: number): Layout[] {
  const { gap, q } = env;
  const { cx, cy } = centreOf(region, env);
  const [big, ...rest] = canonicalOrder(pieces);
  const out: Layout[] = [];
  if (big === undefined) return out;
  const row = line === 'row';
  for (const order of orders(rest, ORGANIC_ORDER_SEED + pieces.length)) {
    // Dealt either side of the largest, nearest first, then with the largest at each place along the line in turn: a
    // full line leaves the largest no choice of where it sits, and only some places keep it in the middle.
    const before: LayoutItem[] = [];
    const after: LayoutItem[] = [];
    order.forEach((it, i) => (i % 2 === 0 ? before : after).push(it));
    const dealt = [...before.reverse(), ...after];
    const at = [before.length, ...Array.from({ length: dealt.length + 1 }, (_, i) => i).filter((i) => i !== before.length)];
    for (const [n, bigAt] of at.entries()) {
      const flip = n % 2 === 1;
      const seq = [...dealt.slice(0, bigAt), big, ...dealt.slice(bigAt)];
      const len = (it: LayoutItem): number => (row ? it.w : it.h);
      const offs = [0];
      for (let i = 1; i < seq.length; i++) offs.push(ceilQ(offs[i - 1]! + len(seq[i - 1]!) + gap, q));
      const total = offs[offs.length - 1]! + len(seq[seq.length - 1]!);
      const lo = row ? region.x : region.y;
      const hi = row ? right(region) : top(region);
      if (total > hi - lo) continue;
      const ideal = (row ? cx : cy) - offs[bigAt]! - len(big) / 2;
      const start = clamp(ceilQ(ideal, q), ceilQ(lo, q), floorQ(hi - total, q));
      const lay: PlacedItem[] = seq.map((it, i) => {
        if (row) return { item: it, x: start + offs[i]!, y: clamp(ceilQ(cy - it.h / 2, q), ceilQ(region.y, q), floorQ(top(region) - it.h, q)), w: it.w, h: it.h };
        const slack = region.w - it.w;
        return { item: it, x: region.x + floorQ(slack * ((i % 2 === 0) !== flip ? 0.25 : 0.75), q), y: start + offs[i]!, w: it.w, h: it.h };
      });
      if (keeps(lay, region, env)) out.push(lay);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** A block at its place in a stack, by its offset from the stack's left/bottom corner. */
interface Slot {
  readonly piece: Piece;
  readonly dx: number;
  readonly dy: number;
}

/** A stack of tiers: its size and its blocks. */
interface Stack {
  readonly w: number;
  readonly h: number;
  readonly slots: readonly Slot[];
}

const EMPTY: Stack = { w: 0, h: 0, slots: [] };

/** The centres of the joints between neighbours of a tier laid at `xs`. */
const jointsOf = (tier: readonly Piece[], xs: readonly number[]): number[] => xs.slice(1).map((x, i) => (xs[i]! + tier[i]!.w + x) / 2);

/**
 * `units` in tiers no wider than `width`, stacked at the gap within `height`, or null. Tiers are cut first fit (tallest
 * first when `dense`, else in the order given). Each tier is flush to `align`'s side of the stack (the side that faces
 * the core) and takes the first order of its blocks (rotations, both ways) whose joints miss the tier below's by the
 * gap, else the one that misses most. Each block sits centred in its tier's height. `downward`: the first tier at the
 * top (a stack below the core grows down from it).
 */
function packTiers(units: readonly Piece[], width: number, height: number, align: 'left' | 'right' | 'centre', downward: boolean, dense: boolean, env: Env): Stack | null {
  if (units.length === 0) return EMPTY;
  const { gap, q } = env;
  if (units.some((u) => u.w > width || u.h > height)) return null;
  const tiers: { units: Piece[]; w: number }[] = [];
  for (const u of dense ? [...units].sort((a, b) => b.h - a.h || b.w - a.w) : units) {
    const tier = tiers.find((t) => t.w + gap + u.w <= width);
    if (tier === undefined) tiers.push({ units: [u], w: u.w });
    else {
      tier.units.push(u);
      tier.w += gap + u.w;
    }
  }
  const heights = tiers.map((t) => Math.max(...t.units.map((u) => u.h)));
  const offs = [0];
  for (let i = 1; i < tiers.length; i++) offs.push(ceilQ(offs[i - 1]! + heights[i - 1]! + gap, q));
  const h = offs[offs.length - 1]! + heights[heights.length - 1]!;
  if (h > height) return null;
  const w = Math.max(...tiers.map((t) => t.w));
  const slots: Slot[] = [];
  let below: number[] = [];
  tiers.forEach((tier, r) => {
    const turns = Math.min(tier.units.length, ORGANIC_TIER_ROTATIONS);
    let pick: { order: Piece[]; xs: number[]; miss: number } | null = null;
    for (const base of [tier.units, [...tier.units].reverse()])
      for (let k = 0; k < turns; k++) {
        const order = [...base.slice(k), ...base.slice(0, k)];
        const xs = [0];
        for (let i = 1; i < order.length; i++) xs.push(ceilQ(xs[i - 1]! + order[i - 1]!.w + gap, q));
        const tw = xs[xs.length - 1]! + order[order.length - 1]!.w;
        const x0 = align === 'left' ? 0 : align === 'right' ? floorQ(w - tw, q) : floorQ((w - tw) / 2, q);
        const at = xs.map((x) => x0 + x);
        let miss = Infinity;
        for (const u of jointsOf(order, at)) for (const v of below) miss = Math.min(miss, Math.abs(u - v));
        if (pick === null || miss > pick.miss) pick = { order, xs: at, miss };
        if (miss >= gap) break;
      }
    const { order, xs } = pick!;
    const y = downward ? h - offs[r]! - heights[r]! : offs[r]!;
    order.forEach((u, i) => slots.push({ piece: u, dx: xs[i]!, dy: y + floorQ((heights[r]! - u.h) / 2, q) }));
    below = jointsOf(order, xs);
  });
  return { w, h, slots };
}

/** The four stacks around a core: left and right of it, above and below it. */
type Side = 'left' | 'right' | 'above' | 'below';

/**
 * `units` in columns no taller than `height`, side by side at the gap within `width`, or null: `packTiers` turned on
 * its side, so each column's joints miss its neighbour's and no line runs across the columns. The first column faces
 * the core, and the columns sit against it: on it above, under it below, centred on it either side.
 */
function packColumns(units: readonly Piece[], width: number, height: number, side: Side, dense: boolean, env: Env): Stack | null {
  const turned = units.map((u): Piece => ({ w: u.h, h: u.w, members: u.members }));
  const back = new Map(turned.map((t, i) => [t, units[i]!]));
  const along = side === 'above' ? 'left' : side === 'below' ? 'right' : 'centre';
  const stack = packTiers(turned, height, width, along, side === 'left', dense, env);
  if (stack === null) return null;
  return { w: stack.h, h: stack.w, slots: stack.slots.map((t) => ({ piece: back.get(t.piece)!, dx: t.dy, dy: t.dx })) };
}

/** How the stacks lay their blocks: all in tiers, all in columns, or columns beside the core and tiers above and below it. */
type Style = 'tiers' | 'columns' | 'mixed';
const STYLES: readonly Style[] = ['mixed', 'columns', 'tiers'];
/** The styles a yes-or-no fit test tries: all in tiers seldom passes for rows (`rowLineShare`), and costs a no its candidates. */
const FIT_STYLES: readonly Style[] = ['mixed', 'columns'];
const SIDES: readonly Side[] = ['left', 'right', 'above', 'below'];

/**
 * One candidate's stacks around `core` at (`coreX`, `coreY`), or null when the blocks do not fit. `units` are shared in
 * order, each to the side with the most room left that it fits; each side is then packed in tiers. Pinwheel: the side
 * stacks span the region's height and those above and below the core's width (the whole width where a side holds
 * nothing). Cross: the reverse.
 */
function stacksAround(core: Piece, coreX: number, coreY: number, units: readonly Piece[], region: Box, env: Env, cross: boolean, style: Style, dense: boolean): Map<Side, { box: Box; stack: Stack }> | null {
  const { gap } = env;
  const narrowest = Math.min(...units.map((u) => u.w));
  const leftW = coreX - gap - region.x;
  const rightX = coreX + core.w + gap;
  const rightW = right(region) - rightX;
  const aboveY = coreY + core.h + gap;
  const belowH = coreY - gap - region.y;
  const spanL = cross || leftW < narrowest ? region.x : coreX;
  const spanR = cross || rightW < narrowest ? right(region) : coreX + core.w;
  const boxes: Record<Side, Box> = cross
    ? {
        left: { x: region.x, y: coreY, w: leftW, h: core.h },
        right: { x: rightX, y: coreY, w: rightW, h: core.h },
        above: { x: region.x, y: aboveY, w: region.w, h: top(region) - aboveY },
        below: { x: region.x, y: region.y, w: region.w, h: belowH },
      }
    : {
        left: { x: region.x, y: region.y, w: leftW, h: region.h },
        right: { x: rightX, y: region.y, w: rightW, h: region.h },
        above: { x: spanL, y: aboveY, w: spanR - spanL, h: top(region) - aboveY },
        below: { x: spanL, y: region.y, w: spanR - spanL, h: belowH },
      };
  const room = new Map(SIDES.map((s) => [s, Math.max(0, boxes[s].w + gap) * Math.max(0, boxes[s].h + gap)]));
  const shares = new Map<Side, Piece[]>(SIDES.map((s) => [s, []]));
  for (const u of units) {
    const need = (u.w + gap) * (u.h + gap);
    let pick: Side | null = null;
    for (const s of SIDES) {
      if (u.w > boxes[s].w || u.h > boxes[s].h) continue;
      if (pick === null || room.get(s)! > room.get(pick)!) pick = s;
    }
    if (pick === null) return null;
    room.set(pick, room.get(pick)! - need);
    shares.get(pick)!.push(u);
  }
  const out = new Map<Side, { box: Box; stack: Stack }>();
  for (const s of SIDES) {
    const b = boxes[s];
    const columns = style === 'columns' || (style === 'mixed' && (s === 'left' || s === 'right'));
    const align = s === 'left' ? 'right' : s === 'right' ? 'left' : 'centre';
    const stack = columns ? packColumns(shares.get(s)!, b.w, b.h, s, dense, env) : packTiers(shares.get(s)!, b.w, b.h, align, s === 'below', dense, env);
    if (stack === null) return null;
    out.set(s, { box: b, stack });
  }
  return out;
}

/**
 * The places along one axis of the region the core is tried at, from `lo` to `hi`: with the anchor's centre on
 * `ideal`, flush to either end, and a quarter of the slack from either end. Repeats left out.
 */
function corePlaces(ideal: number, lo: number, hi: number, q: number, fitOnly: boolean): number[] {
  const slack = hi - lo;
  const out: number[] = [];
  for (const x of fitOnly ? [ideal, lo, hi] : [ideal, lo, hi, lo + slack / 4, lo + (3 * slack) / 4]) {
    const at = clamp(ceilQ(x, q), lo, hi);
    if (!out.includes(at)) out.push(at);
  }
  return out;
}

/**
 * Candidates for a roomy region: for each grouping of small frames into blocks, each core (the anchor alone, or with a
 * second large piece above or beside it), each order of the blocks, both shapes and each place across for the core,
 * the stacks around it (`stacksAround`), set up and down from each other by ORGANIC_SHIFT_GAPS in turn. `fitOnly`:
 * only the first ORGANIC_FIT_ORDERS orders (a yes-or-no question costs every candidate it weighs when the answer is no).
 */
function roomyCandidates(pieces: readonly LayoutItem[], region: Box, env: Env, limit: number): Layout[] {
  const { gap, q } = env;
  const canon = canonicalOrder(pieces);
  const anchor = canon[0]!;
  const { cy } = centreOf(region, env);
  const shift = ORGANIC_SHIFT_GAPS * gap;
  const shifts: readonly (readonly [number, number])[] = [
    [0, 0],
    [shift, -shift],
    [-shift, shift],
  ];
  const out: Layout[] = [];
  for (const pairing of PAIRINGS) {
    const all = toPieces(canon, pairing, gap, q);
    const rest = all.slice(1);
    const cores: { core: Piece; units: Piece[] }[] = [{ core: all[0]!, units: rest }];
    const second = rest[0];
    if (canon.length >= ORGANIC_TWO_ANCHORS_FROM && second !== undefined && second.members.length === 1) {
      for (const dir of ['column', 'row'] as const) cores.push({ core: join(all[0]!, second, dir, gap, q), units: rest.slice(1) });
    }
    for (const { core, units } of cores) {
      if (core.w > region.w || core.h > region.h) continue;
      const am = core.members.find((m) => m.item === anchor)!;
      const { cx } = centreOf(region, env);
      const xs = corePlaces(cx - am.dx - anchor.w / 2, ceilQ(region.x, q), floorQ(right(region) - core.w, q), q, limit === 1);
      const ys = corePlaces(cy - am.dy - anchor.h / 2, ceilQ(region.y, q), floorQ(top(region) - core.h, q), q, limit === 1);
      const unitOrders = orders(units, ORGANIC_ORDER_SEED + pieces.length);
      for (const [k, order] of (limit === 1 ? unitOrders.slice(0, ORGANIC_FIT_ORDERS) : unitOrders).entries()) {
        for (const style of limit === 1 ? FIT_STYLES : STYLES)
        for (const cross of [false, true])
          for (const coreY of ys)
          for (const coreX of xs) {
            const stacks = stacksAround(core, coreX, coreY, order, region, env, cross, style, k % 2 === 0);
            if (stacks === null) continue;
            const anchorCx = coreX + am.dx + anchor.w / 2;
            for (const [up, down] of shifts) {
              const lay: PlacedItem[] = framesOf(core, coreX, coreY);
              for (const [side, { box, stack }] of stacks) {
                if (stack.slots.length === 0) continue;
                let x: number;
                let y: number;
                if (side === 'left' || side === 'right') {
                  x = side === 'left' ? floorQ(right(box) - stack.w, q) : ceilQ(box.x, q);
                  const mid = cy + (side === 'left' ? up : down);
                  y = clamp(ceilQ(mid - stack.h / 2, q), ceilQ(box.y, q), floorQ(top(box) - stack.h, q));
                } else {
                  x = clamp(ceilQ(anchorCx - stack.w / 2, q), ceilQ(box.x, q), floorQ(right(box) - stack.w, q));
                  y = side === 'above' ? ceilQ(box.y, q) : floorQ(top(box) - stack.h, q);
                }
                for (const s of stack.slots) lay.push(...framesOf(s.piece, x + s.dx, y + s.dy));
              }
              if (lay.length !== pieces.length || !keeps(lay, region, env)) continue;
              out.push(lay);
              if (out.length >= limit) return out;
              break;
            }
          }
      }
    }
  }
  return out;
}

/** The kept candidates for `pieces` in `region`, up to `limit`: one line's (`lineCandidates`) or a roomy region's. */
function candidates(pieces: readonly LayoutItem[], region: Box, env: Env, limit: number): Layout[] {
  if (pieces.length === 0) return [];
  // Each piece with half a gap round it lies inside the region grown by half a gap: more area than that never fits.
  const need = pieces.reduce((sum, i) => sum + (i.w + env.gap) * (i.h + env.gap), 0);
  if (need > (region.w + env.gap) * (region.h + env.gap)) return [];
  const short = Math.min(...pieces.map((i) => Math.min(i.w, i.h)));
  const line = lineOf(region, short, env.gap);
  if (line !== null) return lineCandidates(pieces, region, env, line, limit);
  // A yes-or-no fit question (`limit` 1) is answered by anchors and blocks, quickly: the share search asks thousands.
  if (limit === 1) return roomyCandidates(pieces, region, env, limit);
  // Fill's rules first: the pieces closed into blocks (closed.ts), kept as anchors and blocks are (`keeps`). Anchors and
  // blocks only when they do not close.
  const closed = closedCandidates(pieces, region, env, 'organic', ORGANIC_ORDER_SEED + pieces.length, limit, CLOSED_TRIES, CLOSED_NODES, (lay) => keeps(lay, region, env));
  return closed.length > 0 ? closed : roomyCandidates(pieces, region, env, limit);
}

/**
 * The walked pool for `pieces` in `region`: up to `LOOK_POOL_SIZE` distinct layouts, best first, from the first
 * ORGANIC_POOL_CANDIDATES candidates. Empty when none fits.
 */
const regionPool = (pieces: readonly LayoutItem[], region: Box, env: Env): Layout[] => lookPool(candidates(pieces, region, env, ORGANIC_POOL_CANDIDATES), region, env);

/** Organic's anchors and blocks as the share search's panel layout (search.ts `PanelLayout`). */
const ORGANIC_PANEL: PanelLayout = {
  fits: (pieces, region, env) => candidates(pieces, region, env, 1).length > 0 || MIXED_PANEL.fits(pieces, region, env),
  pool: (pieces, region, env) => {
    const pool = regionPool(pieces, region, env);
    if (pool.length > 0) return pool;
    // Every piece placed whenever it fits outranks the look: a share that does not lay out as anchors and blocks hangs
    // in Mixed's rows. Their pieces are marked, so a run can say how many hang so.
    const rows = MIXED_PANEL.pool(pieces, region, env);
    for (const lay of rows) for (const f of lay) IN_ROWS.add(f);
    return rows;
  },
  line: (region, short, env) => lineOf(region, short, env.gap),
};

/** The placed pieces of layouts that fell back to Mixed's rows (`ORGANIC_PANEL.pool`). */
const IN_ROWS = new WeakSet<Spot>();

/** What a run came to. `leftovers` counts the pieces the greedy pass placed, `inRows` the ids of those hung in Mixed's rows (the fallback), `path` whether the layout is anchors and blocks or swaps (look/swap.ts). */
export type OrganicArrangement =
  | { readonly ok: true; readonly layout: Layout; readonly index: number; readonly count: number; readonly leftovers: number; readonly inRows: readonly string[]; readonly path: 'anchors' | 'swaps' }
  | { readonly ok: false; readonly stuck: readonly LayoutItem[] };

/** How many runs' layouts `arrangeOrganic` remembers: Shuffle repeats a request with the next seed, and a whole wall takes a second or more. */
const MEMO_SIZE = 8;

/** Recent runs' layouts, least recently used first, keyed on the request less its seed. Only successes are kept. */
const memo = new Map<string, LookBuilt>();

/** Forgets every remembered run. Tests call it so each call does the work. */
export function clearOrganicCache(): void {
  memo.clear();
}

/** The arrangement for a run: layout `seed mod count` of `buildOrganic`'s. Exported for tests. */
export function arrangeOrganic(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick = false): OrganicArrangement {
  const key = JSON.stringify([canonicalOrder(items).map((i) => [i.id, i.w, i.h, i.at]), obstacles, zone, { ...opts, seed: 0 }, quick]);
  let built = memo.get(key);
  if (built === undefined) built = buildOrganic(items, obstacles, zone, opts, quick);
  else memo.delete(key);
  if ('stuck' in built) return { ok: false, stuck: built.stuck };
  memo.set(key, built);
  if (memo.size > MEMO_SIZE) memo.delete(memo.keys().next().value!);
  const index = variantIndex(opts.seed, built.layouts.length);
  const { layout, leftovers } = built.layouts[index]!;
  return { ok: true, layout, index, count: built.layouts.length, leftovers, inRows: layout.filter((f) => IN_ROWS.has(f)).map((f) => f.item.id), path: built.swapped === true ? 'swaps' : 'anchors' };
}

/**
 * Every layout for a run, in walk order: the panels of a spread (search.ts `arrangeSpread`, with `ORGANIC_PANEL`), or
 * one group in the zone or else a panel. `quick` (the failure's questions): the first starting share only, unsearched,
 * and one layout.
 */
function buildOrganic(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick: boolean): LookBuilt {
  return withSwaps(items, obstacles, zone, opts, quick, () => relayOrganic(items, obstacles, zone, opts, quick));
}

/** The fresh layout of a run, anchors and blocks: `buildOrganic` without the swaps. */
function relayOrganic(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick: boolean): Spread {
  const env = makeEnv(obstacles, zone, opts);
  if (!opts.spread) {
    const minSide = Math.min(...items.map((i) => Math.min(i.w, i.h)));
    for (const region of [zone, ...choosePanels(zone, obstacles, minSide, env.gap)]) {
      const pool = regionPool(items, region, env);
      if (pool.length > 0) return { layouts: pool.map((layout) => ({ layout, leftovers: 0 })) };
    }
    return { stuck: items };
  }
  const budget = quick ? { fits: LOOK_QUICK_FIT_BUDGET, passes: LOOK_QUICK_LEFTOVER_PASSES } : { fits: LOOK_FIT_BUDGET, passes: LOOK_LEFTOVER_PASSES };
  return arrangeSpread(items, obstacles, zone, opts, ORGANIC_PANEL, budget, quick);
}

export const layoutOrganic: LayoutFn = (items, obstacles, zone, opts) => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [], variants: { index: 0, count: 1 } };
  const run = arrangeOrganic(items, obstacles, zone, opts);
  if (!run.ok) {
    const env = makeEnv(obstacles, zone, opts);
    // The failure's questions each ask a quick arrangement, and only LOOK_FIT_CALLS of them are asked.
    let calls = LOOK_FIT_CALLS;
    const fits = (o: readonly Obstacle[], z: Rect, g: number): boolean => calls-- > 0 && arrangeOrganic(items, o, z, { ...opts, gap: sx(g), seed: 0 }, true).ok;
    return explainFailure(items, obstacles, zone, opts, env, items.filter((it) => run.stuck.includes(it)), false, fits);
  }
  const at = new Map(run.layout.map((f) => [f.item.id, f]));
  const placements: Placement[] = items.map((item) => {
    const f = at.get(item.id)!;
    return { id: item.id, x: sx(f.x), y: sx(f.y) };
  });
  return { ok: true, placements, warnings: [], variants: { index: run.index, count: run.count } };
};
