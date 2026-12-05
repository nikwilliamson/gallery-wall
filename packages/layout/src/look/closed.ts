/**
 * Closed blocks: a fixed set of pieces laid out by Fill's rules, so Arrange's Organic reads as Fill's does.
 *
 * Fill (fill/loose.ts) cuts a wall into blocks that close exactly: frames side by side share a top and bottom, a stack
 * beside a large frame comes to its height, and every gap is the gap, stretched by at most LOOSE_STRETCH where a cut
 * needs it. A frame up to LOOSE_RAGGED short of its slot hangs centred in it. Fill picks its sizes to close; Arrange
 * cannot, so this works the other way round: it joins the pieces it has, bottom up, into rows (side by side) and
 * columns (one above another), each join allowed only when its parts close to one cross length within those limits.
 *
 * Each block has a range of widths and heights it can be hung at: a frame its own size (and, across a row or column,
 * up to the ragged allowance more, centred); a row the sum of its parts' widths and the gaps, up to every gap
 * stretched, and the heights all its parts reach. Joins are chosen greedily, smallest first and best-closing first,
 * with seeded choice among near-equals, so the small frames gather into blocks and the blocks close to the large frames
 * beside them, as a fill's tiers and blocks do. When no join closes, the limits are widened a step (CLOSED_LOOSEN) and
 * the joining goes on; past the last step the pieces do not close and the caller lays them out its own way.
 *
 * The finished block is hung at its tightest, centred across the region and on the centerline as far as it allows,
 * each part given its slack evenly: gaps and parts stretched in proportion to how far each may.
 */
import { LOOSE_RAGGED, LOOSE_SECTION_MAX, LOOSE_STRETCH } from '../fill/tuning';
import { createRng, type Rng } from '../rng';
import type { PlacedItem } from '../salon/blocks';
import { ceilQ, clamp, floorQ, right, top, type Box } from '../salon/box';
import { canonicalOrder } from '../salon/layout';
import type { Env } from '../salon/plan';
import type { LayoutItem } from '../types';
import type { Layout } from './stacks';
import { CLOSED_BRANCH, CLOSED_CHOICE, CLOSED_GIVE_UP, CLOSED_GROW, CLOSED_KEEP, CLOSED_LOOSEN, CLOSED_OPEN, CLOSED_ROW_MOST, CLOSED_SHAPE, CLOSED_STACK_MOST } from './tuning';

interface Range {
  readonly lo: number;
  readonly hi: number;
}

type Axis = 'row' | 'column';

/** A frame, or a row or column of blocks with the sizes it can be hung at. */
export type Block =
  | { readonly kind: 'frame'; readonly item: LayoutItem; readonly area: number; readonly big: number }
  | { readonly kind: Axis; readonly kids: readonly Block[]; readonly w: Range; readonly h: Range; readonly area: number; readonly big: number; readonly frames: number };

/** How far a join may stretch a gap, how much shorter than its slot a frame may hang, and a block (`open`: none while closing). */
interface Limits {
  readonly gap: number;
  readonly stretch: number;
  readonly ragged: number;
  readonly open: number;
}

const frameOf = (item: LayoutItem): Block => ({ kind: 'frame', item, area: item.w * item.h, big: item.w * item.h });

const framesIn = (b: Block): number => (b.kind === 'frame' ? 1 : b.frames);

/** The lengths `b` can take along `dim`; `across`: it sits across its parent's line, where a frame may hang short of its slot. */
function span(b: Block, dim: 'w' | 'h', across: boolean, lim: Limits): Range {
  if (b.kind !== 'frame') return across ? { lo: b[dim].lo, hi: b[dim].hi + lim.open } : b[dim];
  const len = b.item[dim];
  return { lo: len, hi: across ? len + Math.max(lim.ragged, lim.open) : len };
}

/** `kids` joined along `axis` (a row side by side, a column one above another), or null when they do not close. */
function join(axis: Axis, parts: readonly Block[], lim: Limits): Block | null {
  // A row of rows is one row.
  const kids = parts.flatMap((p) => (p.kind === axis ? p.kids : [p]));
  const along = axis === 'row' ? 'w' : 'h';
  const cross = axis === 'row' ? 'h' : 'w';
  let lo = 0;
  let hi = Infinity;
  let alo = 0;
  let ahi = 0;
  for (const k of kids) {
    const c = span(k, cross, true, lim);
    lo = Math.max(lo, c.lo);
    hi = Math.min(hi, c.hi);
    const a = span(k, along, false, lim);
    alo += a.lo;
    ahi += a.hi;
  }
  if (lo > hi) return null;
  const gaps = kids.length - 1;
  const alongR = { lo: alo + gaps * lim.gap, hi: ahi + gaps * (lim.gap + lim.stretch) };
  const area = kids.reduce((s, k) => s + k.area, 0);
  const big = Math.max(...kids.map((k) => k.big));
  const frames = kids.reduce((s, k) => s + framesIn(k), 0);
  const crossR = { lo, hi };
  return axis === 'row' ? { kind: 'row', kids, w: alongR, h: crossR, area, big, frames } : { kind: 'column', kids, w: crossR, h: alongR, area, big, frames };
}

/** The looks closed blocks lay out: Fill's Organic (blocks of any cut) and Mixed (rows stacked, `allowed`). */
export type ClosedLook = 'organic' | 'mixed';

/** The limits joining goes through: closing within Fill's for the look (CLOSED_LOOSEN), then open, blocks hung short of their neighbours by up to CLOSED_OPEN gaps. */
function steps(gap: number, look: ClosedLook): Limits[] {
  const closing = CLOSED_LOOSEN.map((k) => ({ gap, stretch: LOOSE_STRETCH[look] * k, ragged: LOOSE_RAGGED * k, open: 0 }));
  const last = closing[closing.length - 1]!;
  return [...closing, ...CLOSED_OPEN.map((k) => ({ ...last, open: k * gap }))];
}

/**
 * What a block is in Mixed's grammar: a frame (0), a stack of frames one above another (1), a row (2), or rows stacked
 * (3). Fill's Mixed is rows stacked, each row frames and stacks side by side.
 */
function levelOf(b: Block): number {
  if (b.kind === 'frame') return 0;
  if (b.kind === 'row') return 2;
  return b.kids.every((k) => k.kind === 'frame') ? 1 : 3;
}

/** Whether `parts` may be joined along `axis` in `look`: anything in Organic; in Mixed, rows of frames and stacks (a stack at most CLOSED_STACK_MOST frames), and rows stacked. */
function allowed(axis: Axis, parts: readonly Block[], look: ClosedLook): boolean {
  if (look === 'organic') return true;
  const levels = parts.map(levelOf);
  if (axis === 'row') return levels.every((l) => l <= 2);
  if (levels.every((l) => l <= 1)) return parts.reduce((n, p) => n + framesIn(p), 0) <= CLOSED_STACK_MOST;
  return true;
}

const lowW = (b: Block): number => (b.kind === 'frame' ? b.item.w : b.w.lo);
const lowH = (b: Block): number => (b.kind === 'frame' ? b.item.h : b.h.lo);

/**
 * What a join costs: how far its parts fall short of the length they close to (each frame centred short of its slot, a
 * block stretched), as a share of it; the larger its parts, the more (small pieces gather first); a block off the
 * shape it should have (square while small, nearer the region's shape, `shape` (w / h), the more of the set it holds), or
 * a row of more than CLOSED_ROW_MOST, costs more.
 */
function costOf(m: Block, parts: readonly Block[], total: number, shape: number, look: ClosedLook): number {
  if (m.kind === 'frame') return Infinity;
  const cross = m.kind === 'row' ? lowH(m) : lowW(m);
  let short = 0;
  for (const k of m.kids) short += (cross - (m.kind === 'row' ? lowH(k) : lowW(k))) / cross;
  const size = parts.reduce((s, p) => s + p.area, 0) / total;
  const w = lowW(m);
  const h = lowH(m);
  const held = m.area / total;
  const off = Math.abs(Math.log(w / h) - Math.sqrt(held) * Math.log(shape));
  // Mixed's rows run on; a stack in them costs a little, as Fill hangs a stack in about LOOSE_STACK_SHARE of its slots.
  const many = look === 'mixed' ? (levelOf(m) === 1 ? 0.5 : 0) : Math.max(0, m.kids.length - CLOSED_ROW_MOST);
  return 4 * short + 2 * size + 2 * held * off + Math.max(0, off - Math.log(2)) + many;
}

/**
 * Joins `items` into one closed block in `region`, or null: a depth-first search over joins, within CLOSED_NODES steps.
 * At each step every pair of blocks is weighed joined either way, at the first limits it closes within (`steps`: Fill's,
 * then looser, then open), and within the group's size there (CLOSED_GROW) and the region's; a row with a frame in it is
 * never wider than LOOSE_SECTION_MAX (Fill's widest section). Joins are tried tightest limits first, then cheapest
 * (`costOf`), the first few in a seeded order (CLOSED_CHOICE), so the first path is greedy and a dead end (two squares
 * joined first may leave no room for a third) backs up to try the next join. `step`: the loosest limits a join took.
 */
function close(items: readonly LayoutItem[], region: Box, env: Env, rng: Rng, budget: number, look: ClosedLook): { readonly block: Block; readonly step: number } | null {
  const start: Block[] = canonicalOrder(items).map(frameOf);
  if (start.length === 1) return { block: start[0]!, step: 0 };
  const total = items.reduce((s, i) => s + i.w * i.h, 0);
  // The group's size, each piece with a gap round it: at the region's shape (within CLOSED_SHAPE), as far as the region
  // allows; no block may grow much past it either way.
  const padded = items.reduce((s, i) => s + (i.w + env.gap) * (i.h + env.gap), 0);
  const aim = clamp(region.w / region.h, CLOSED_SHAPE[0], CLOSED_SHAPE[1]);
  let groupH = Math.min(Math.sqrt(padded / aim), region.h);
  let groupW = padded / groupH;
  if (groupW > region.w) [groupW, groupH] = [region.w, Math.min(region.h, padded / region.w)];
  const shape = groupW / groupH;
  const all = steps(env.gap, look).map((lim, n) => {
    const grow = CLOSED_GROW[Math.min(n, CLOSED_GROW.length - 1)]!;
    return { lim, maxW: Math.min(region.w, grow * groupW), maxH: Math.min(region.h, grow * groupH) };
  });
  /** `parts` joined along `axis` at the first limits that close them, or null. */
  const joined = (axis: Axis, parts: readonly Block[]): { m: Block; step: number } | null => {
    if (!allowed(axis, parts, look)) return null;
    for (const [step, { lim, maxW, maxH }] of all.entries()) {
      const m = join(axis, parts, lim);
      if (m === null || lowW(m) > maxW || lowH(m) > maxH) continue;
      // A row of frames runs no wider than a section of Fill's; blocks side by side (sections) may run on.
      if (look === 'organic' && m.kind === 'row' && lowW(m) > LOOSE_SECTION_MAX && m.kids.some((k) => k.kind === 'frame')) return null;
      return { m, step };
    }
    return null;
  };
  let left = budget;
  const search = (blocks: readonly Block[], loosest: number): { block: Block; step: number } | null => {
    if (blocks.length === 1) return { block: blocks[0]!, step: loosest };
    if (left-- <= 0) return null;
    const found: { step: number; cost: number; i: number; j: number; m: Block }[] = [];
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++)
        for (const axis of ['row', 'column'] as const) {
          const parts = [blocks[i]!, blocks[j]!];
          const made = joined(axis, parts);
          if (made !== null) found.push({ step: made.step, cost: costOf(made.m, parts, total, shape, look), i, j, m: made.m });
        }
    found.sort((a, b) => a.step - b.step || a.cost - b.cost || a.i - b.i || a.j - b.j);
    // The first few in a seeded order, the cheapest likeliest first: the k-th drawn with weight 1 / (k + 1).
    const few = found.slice(0, CLOSED_CHOICE);
    const order: typeof found = [];
    while (few.length > 0) {
      const weights = few.map((_, k) => 1 / (k + 1));
      let r = rng.next() * weights.reduce((s, v) => s + v, 0);
      let pick = 0;
      while (pick < few.length - 1 && (r -= weights[pick]!) > 0) pick++;
      order.push(...few.splice(pick, 1));
    }
    for (const { i, j, m, step } of [...order, ...found.slice(CLOSED_CHOICE, CLOSED_BRANCH)]) {
      const made = search([...blocks.filter((_, k) => k !== i && k !== j), m], Math.max(loosest, step));
      if (made !== null) return made;
      if (left <= 0) return null;
    }
    return null;
  };
  return search(start, 0);
}

/**
 * `items` as sections side by side, as Fill cuts a wide panel: dealt largest first, each to the section with the least
 * area so far (seeded among equals), each section closed (`close`) in its share of the region's width at its full
 * height, and the sections joined in a row, each hung at its fullest and centred against the tallest. `count` sections;
 * null when a piece is wider than a share, a section does not close, or the row is wider than the region.
 */
function sections(items: readonly LayoutItem[], count: number, region: Box, env: Env, rng: Rng, budget: number): { readonly block: Block; readonly step: number } | null {
  const width = floorQ((region.w - (count - 1) * env.gap) / count, env.q);
  if (count < 2 || items.length < 2 * count || items.some((i) => i.w > width)) return null;
  const pad = (i: LayoutItem): number => (i.w + env.gap) * (i.h + env.gap);
  const bins: { items: LayoutItem[]; area: number }[] = Array.from({ length: count }, () => ({ items: [], area: 0 }));
  for (const it of canonicalOrder(items).sort((a, b) => pad(b) - pad(a))) {
    const least = Math.min(...bins.map((b) => b.area));
    const ties = bins.filter((b) => b.area === least);
    const bin = ties[rng.int(ties.length)]!;
    bin.items.push(it);
    bin.area += pad(it);
  }
  const made: Block[] = [];
  let step = 0;
  for (const bin of bins) {
    const one = close(bin.items, { ...region, w: width }, env, rng, budget, 'organic');
    if (one === null) return null;
    made.push(one.block);
    step = Math.max(step, one.step);
  }
  const row = join('row', made, steps(env.gap, 'organic').at(-1)!);
  return row === null || lowW(row) > region.w ? null : { block: row, step };
}

/** How many sections a wide region's pieces are dealt into first (`sections`): about as many as the width they need at the region's height, in sections as wide as it is tall (at most LOOSE_SECTION_MAX). */
function sectionCount(items: readonly LayoutItem[], region: Box, env: Env): number {
  const padded = items.reduce((s, i) => s + (i.w + env.gap) * (i.h + env.gap), 0);
  const need = padded / region.h;
  return Math.max(1, Math.round(need / Math.min(region.h, LOOSE_SECTION_MAX)));
}

/** `slack` grid steps shared among `caps` (each at most its cap), in proportion to the caps, whole steps by largest remainder. */
function share(slack: number, caps: readonly number[]): number[] {
  const room = caps.reduce((s, c) => s + c, 0);
  if (slack <= 0 || room <= 0) return caps.map(() => 0);
  const t = Math.min(1, slack / room);
  const out = caps.map((c) => Math.floor(c * t));
  let left = Math.min(slack, room) - out.reduce((s, v) => s + v, 0);
  const order = caps.map((c, k) => ({ k, rem: c * t - out[k]! })).sort((a, b) => b.rem - a.rem || a.k - b.k);
  for (let n = 0; left > 0 && n < order.length * 2; n++) {
    const { k } = order[n % order.length]!;
    if (out[k]! < caps[k]!) {
      out[k]!++;
      left--;
    }
  }
  return out;
}

/**
 * Where something `size` long sits in a slot `len` long from `lo`: centred while it is short of the slot by no more than
 * `ragged` (a frame centred in its slot, as Fill hangs it), else flush to the slot's end nearer `focus` (the group's
 * centre), or to its `high` end (top) or low end (left) when the slot's middle faces `focus`: a block that could not
 * close still shares one edge.
 */
function placeIn(lo: number, len: number, size: number, ragged: number, focus: number, q: number, high: boolean): number {
  const slack = len - size;
  const mid = lo + len / 2;
  if (slack <= ragged) return lo + floorQ(slack / 2, q);
  if (Math.abs(focus - mid) < len / 6) return high ? lo + floorQ(slack, q) : lo;
  return focus < mid ? lo : lo + floorQ(slack, q);
}

/** `b` hung in the box (x, y, w, h), every length a multiple of `q`: its frames, each in its slot (`placeIn`, towards `focus`). */
function hang(b: Block, x: number, y: number, w: number, h: number, lim: Limits, q: number, focus: { readonly x: number; readonly y: number }, out: PlacedItem[]): void {
  if (b.kind !== 'frame' && (w > b.w.hi || h > b.h.hi)) {
    // Joined open: hung at its fullest, towards the group's centre.
    const fw = Math.min(w, b.w.hi);
    const fh = Math.min(h, b.h.hi);
    hang(b, placeIn(x, w, fw, 0, focus.x, q, false), placeIn(y, h, fh, 0, focus.y, q, true), fw, fh, lim, q, focus, out);
    return;
  }
  if (b.kind === 'frame') {
    const { w: fw, h: fh } = b.item;
    out.push({ item: b.item, x: placeIn(x, w, fw, lim.ragged, focus.x, q, false), y: placeIn(y, h, fh, lim.ragged, focus.y, q, true), w: fw, h: fh });
    return;
  }
  const row = b.kind === 'row';
  const along = row ? 'w' : 'h';
  const length = row ? w : h;
  const spans = b.kids.map((k) => span(k, along, false, lim));
  const base = spans.reduce((s, r) => s + r.lo, 0) + (b.kids.length - 1) * lim.gap;
  // In grid steps: each gap may take up to the stretch, each block up to its own range.
  const caps = [...spans.map((r) => Math.floor((r.hi - r.lo) / q)), ...b.kids.slice(1).map(() => Math.floor(lim.stretch / q))];
  const extra = share(Math.floor((length - base) / q), caps).map((v) => v * q);
  let at = row ? x : y;
  b.kids.forEach((k, n) => {
    const len = spans[n]!.lo + extra[n]!;
    if (row) hang(k, at, y, len, h, lim, q, focus, out);
    else hang(k, x, at, w, len, lim, q, focus, out);
    at += len + lim.gap + (n + 1 < b.kids.length ? extra[b.kids.length + n]! : 0);
  });
}

/** `b` with the part holding its largest frame moved to the middle of each line it runs through, so the largest frame sits nearest the centre. */
function centred(b: Block): Block {
  if (b.kind === 'frame') return b;
  const kids = b.kids.map(centred);
  const at = kids.findIndex((k) => k.big === b.big);
  const mid = Math.floor((kids.length - 1) / 2);
  if (at < 0 || at === mid) return { ...b, kids };
  const moved = [...kids];
  const [k] = moved.splice(at, 1);
  moved.splice(mid, 0, k!);
  return { ...b, kids: moved };
}

/** `b` with each line's parts in a seeded order, the largest's part kept in the middle: another layout of the same closed block. */
function reordered(b: Block, rng: Rng): Block {
  if (b.kind === 'frame') return b;
  const kids = b.kids.map((k) => reordered(k, rng));
  for (let i = kids.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [kids[i], kids[j]] = [kids[j]!, kids[i]!];
  }
  return centred({ ...b, kids });
}

/**
 * Up to `limit` layouts of `pieces` closed into one block in `region` (`close`), each from its own seed, hung at their
 * tightest, centred across the region and on the centerline as far as it allows, each the first way round (as it is, or
 * mirrored) that `accept` takes: those that closed with the least
 * loosening found, and those one step looser. Empty when they do not close.
 */
export function closedCandidates(
  pieces: readonly LayoutItem[],
  region: Box,
  env: Env,
  look: ClosedLook,
  seed: number,
  limit: number,
  tries: number,
  budget: number,
  accept: (lay: Layout) => boolean,
): Layout[] {
  const found: { lay: Layout; step: number }[] = [];
  const { q } = env;
  // The stretch the block was closed with at most: every join's range holds.
  const lim = steps(env.gap, look).at(-1)!;
  for (let t = 0; t < tries && found.length < limit; t++) {
    const rng = createRng(seed + t * 0x9e37);
    // Every other try deals the pieces into sections first (one more on every fourth), as Fill cuts a wide panel; each
    // falls back to the other way.
    const count = sectionCount(pieces, region, env) + (t % 4 === 3 ? 1 : 0);
    const whole = (): ReturnType<typeof close> => close(pieces, region, env, rng, budget, look);
    const cut = (): ReturnType<typeof close> => (look === 'organic' ? sections(pieces, count, region, env, rng, budget) : null);
    const made = t % 2 === 0 ? (whole() ?? cut()) : (cut() ?? whole());
    if (made === null) {
      // Seeds that all fail at first seldom start closing later: give up, and the look lays them out its own way.
      if (found.length === 0 && t + 1 >= CLOSED_GIVE_UP) break;
      continue;
    }
    const block = t % 2 === 0 ? centred(made.block) : reordered(made.block, rng);
    const w = lowW(block);
    const h = lowH(block);
    if (w > region.w || h > region.h) continue;
    const x = clamp(ceilQ(region.x + (region.w - w) / 2, q), ceilQ(region.x, q), floorQ(right(region) - w, q));
    const y = clamp(ceilQ(env.anchorY - h / 2, q), ceilQ(region.y, q), floorQ(top(region) - h, q));
    const lay: PlacedItem[] = [];
    hang(block, x, y, w, h, lim, q, { x: x + w / 2, y: y + h / 2 }, lay);
    // Mirrored either way it closes as well: the first way round the look accepts (its largest piece in the middle, say).
    const flip = (f: PlacedItem, fx: boolean, fy: boolean): PlacedItem => ({ ...f, x: fx ? 2 * x + w - f.x - f.w : f.x, y: fy ? 2 * y + h - f.y - f.h : f.y });
    const ways = [[false, false], [true, false], [false, true], [true, true]] as const;
    const kept = ways.map(([fx, fy]) => lay.map((f) => flip(f, fx, fy))).find(accept);
    if (kept !== undefined) found.push({ lay: kept, step: made.step });
  }
  // Shuffle needs a few to walk: past those one step looser, the next least loosened.
  const least = Math.min(...found.map((f) => f.step));
  const ranked = found.map((f, k) => ({ ...f, k })).sort((a, b) => a.step - b.step || a.k - b.k);
  return ranked.filter((f, n) => f.step <= least + 1 || n < CLOSED_KEEP).map((f) => f.lay);
}
