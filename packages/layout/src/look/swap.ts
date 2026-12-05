/**
 * Swaps: a wall too full to lay out afresh at the same gap, rearranged from where its pieces hang now. A full fill
 * packs its panels at about the gap everywhere, and no fresh layout gets every piece back in; but its pieces can trade
 * places.
 *
 *  1. Slots: the places (`LayoutItem.at`) of the pieces that have one, as many as are valid together (`isValid`),
 *     largest first. Each slot's room is the slot grown on each side up to its neighbours (halfway across the space
 *     between, less the gap), the fixtures (their clearance) and the zone's edge (`rooms`).
 *  2. Variants: from each piece in its own slot, seeded swaps of two pieces that each fit the other's room, of
 *     different sizes, that put no more like sizes side by side, and that bring no largest piece further from the
 *     centerline than it hangs now. A piece sits centred in its slot as far as its room allows, on the quantum grid.
 *     Every variant after the first mirrors a seeded half of the panels left to right, those whose mirrored slots stay
 *     valid, before it swaps.
 *  3. Pieces without a place, or whose place is not valid, are placed afterwards by Salon's greedy placer (search.ts
 *     `placeLeftovers`), in the panels and then anywhere in the zone. One that fits no hole makes room (`chained`): it
 *     takes the slot of a piece whose room fits it, and that piece goes to a hole or takes another slot in turn, up to
 *     LOOK_CHAIN_DEPTH moves deep and LOOK_CHAIN_TRIES slot moves for each piece.
 *  4. The valid variants are scored (score.ts `scoreLook`), the best LOOK_POOL_SIZE with different pieces in different
 *     places kept, and walked as Fill's pool is (pool.ts `walkPool`). All the work is bounded by counts (look/tuning.ts).
 *
 * Pure and deterministic, and a function of the set of pieces (`canonicalOrder`), not their order.
 */
import type { Rect } from '@salon/geometry';
import { choosePanels } from '../fill/panels';
import { createRng } from '../rng';
import { isValid } from '../salon/arrange';
import type { PlacedItem } from '../salon/blocks';
import { ceilQ, floorQ, right, top, type Box } from '../salon/box';
import { canonicalOrder } from '../salon/layout';
import { makeEnv, type Env } from '../salon/plan';
import type { LayoutItem, LayoutOptions, Obstacle } from '../types';
import { canonicalKey } from '../salon/canonical';
import { moved, walkPool } from './pool';
import { scoreLook } from './score';
import { placeLeftovers, type Spread } from './search';
import type { Layout } from './stacks';
import { LOOK_CHAIN_DEPTH, LOOK_CHAIN_TRIES, LOOK_POOL_SIZE, LOOK_SWAP_DENSITY, LOOK_SWAP_SEED, LOOK_SWAP_TRIES, LOOK_SWAP_VARIANTS } from './tuning';

const area = (b: { readonly w: number; readonly h: number }): number => b.w * b.h;
const inside = (b: Box, r: Box): boolean => b.x >= r.x && b.y >= r.y && right(b) <= right(r) && top(b) <= top(r);

/** The clear panels of `zone` for `items` (fill/panels.ts `choosePanels`), or the zone itself when there are none. */
function panelsOf(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, gap: number): Box[] {
  const minSide = Math.min(...items.map((i) => Math.min(i.w, i.h)));
  const panels = choosePanels(zone, obstacles, minSide, gap);
  return panels.length > 0 ? panels : [zone];
}

/**
 * The pieces' padded area, (w + gap)(h + gap) each, over the clear panels' padded area, (w + gap)(h + gap) each: how
 * full the wall is. A full fill reads about 0.93; 1 is the most any packing at the gap can reach.
 */
export function padDensity(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, gap: number): number {
  if (items.length === 0) return 0;
  const need = items.reduce((s, i) => s + (i.w + gap) * (i.h + gap), 0);
  return need / panelsOf(items, obstacles, zone, gap).reduce((s, p) => s + (p.w + gap) * (p.h + gap), 0);
}

/**
 * Each slot's room: grown sideways first, up to halfway across the space to a neighbour level with it (less the gap),
 * a fixture's clearance and the zone's edge; then up and down the same way, against the neighbours the sideways rooms
 * come within the gap of. Halfway on both sides keeps the rooms the gap apart, so pieces anywhere in their rooms are.
 */
function rooms(slots: readonly Box[], env: Env): Box[] {
  const { gap, zone, fixtures } = env;
  const wide = slots.map((s, i): Box => {
    let l = s.x - zone.x;
    let r = right(zone) - right(s);
    slots.forEach((o, j) => {
      if (j === i || Math.max(s.y - top(o), o.y - top(s)) >= gap) return;
      if (o.x >= right(s)) r = Math.min(r, (o.x - right(s) - gap) / 2);
      else if (right(o) <= s.x) l = Math.min(l, (s.x - right(o) - gap) / 2);
    });
    for (const f of fixtures) {
      const b = f.box;
      if (Math.max(s.y - top(b), b.y - top(s)) >= f.clearance) continue;
      if (b.x >= right(s)) r = Math.min(r, b.x - right(s) - f.clearance);
      else if (right(b) <= s.x) l = Math.min(l, s.x - right(b) - f.clearance);
    }
    l = Math.max(0, l);
    r = Math.max(0, r);
    return { x: s.x - l, y: s.y, w: s.w + l + r, h: s.h };
  });
  return wide.map((s, i): Box => {
    let d = s.y - zone.y;
    let u = top(zone) - top(s);
    wide.forEach((o, j) => {
      if (j === i || Math.max(s.x - right(o), o.x - right(s)) >= gap) return;
      if (o.y >= top(s)) u = Math.min(u, (o.y - top(s) - gap) / 2);
      else if (top(o) <= s.y) d = Math.min(d, (s.y - top(o) - gap) / 2);
    });
    for (const f of fixtures) {
      const b = f.box;
      if (Math.max(s.x - right(b), b.x - right(s)) >= f.clearance) continue;
      if (b.y >= top(s)) u = Math.min(u, b.y - top(s) - f.clearance);
      else if (top(b) <= s.y) d = Math.min(d, s.y - top(b) - f.clearance);
    }
    d = Math.max(0, d);
    u = Math.max(0, u);
    return { x: s.x, y: s.y - d, w: s.w, h: s.h + d + u };
  });
}

/** `item` centred on `slot` as far as `room` allows, on the quantum; null when it does not fit the room. */
function seat(item: LayoutItem, slot: Box, room: Box, q: number): PlacedItem | null {
  const x0 = ceilQ(room.x, q);
  const x1 = floorQ(right(room) - item.w, q);
  const y0 = ceilQ(room.y, q);
  const y1 = floorQ(top(room) - item.h, q);
  if (x1 < x0 || y1 < y0) return null;
  const x = Math.min(Math.max(ceilQ(slot.x + slot.w / 2 - item.w / 2, q), x0), x1);
  const y = Math.min(Math.max(ceilQ(slot.y + slot.h / 2 - item.h / 2, q), y0), y1);
  return { item, x, y, w: item.w, h: item.h };
}

/** The pieces in valid places, largest first, each with its place; the rest, to be placed afterwards. */
export function slotted(items: readonly LayoutItem[], env: Env): { readonly placed: PlacedItem[]; readonly rest: LayoutItem[] } {
  const placed: PlacedItem[] = [];
  const rest: LayoutItem[] = [];
  for (const item of canonicalOrder(items)) {
    const at = item.at;
    const f = at === undefined ? null : { item, x: at.x, y: at.y, w: item.w, h: item.h };
    if (f !== null && isValid([...placed, f], env)) placed.push(f);
    else rest.push(item);
  }
  return { placed, rest };
}

/** The slots with those in `panel` mirrored left to right within it; null when they are then not valid together. */
function mirrored(slots: readonly Box[], panel: Box, env: Env): Box[] | null {
  const out = slots.map((s) => (inside(s, panel) ? { ...s, x: panel.x + right(panel) - right(s) } : s));
  return isValid(out, env) ? out : null;
}

/**
 * Swap layouts of `items` from where they hang now (`LayoutItem.at`), in walk order; empty when none is valid.
 * `quick`: one variant.
 */
export function swapLayouts(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick: boolean): Layout[] {
  const env = makeEnv(obstacles, zone, opts);
  const { gap, q, anchorY } = env;
  const slottedNow = slotted(items, env);
  const { placed } = slottedNow;
  if (placed.length === 0) return [];
  const panels = panelsOf(items, obstacles, zone, gap);
  // Pieces without a place that fit no hole make room first, once (`chained`); then they have slots like the rest.
  const made = makeRoom(slottedNow, panels, zone, env, obstacles, opts);
  // No chain made room: the variants' holes are the same as those that just failed, mirrored at most. Not worth 48 tries.
  if (made === 'stuck') return [];
  const base = made === 'holes' ? placed : made.placed;
  const rest = made === 'holes' ? slottedNow.rest : [];
  const pieces = base.map((f) => f.item);
  const n = pieces.length;
  const own = base.map((f): Box => ({ x: f.x, y: f.y, w: f.w, h: f.h }));
  // The panels whose slots mirror validly, each on its own.
  const flips = panels.filter((p) => own.some((s) => inside(s, p)) && mirrored(own, p, env) !== null);
  const most = Math.max(...pieces.map(area));
  const offNow = new Map(base.map((f) => [f.item, Math.abs(f.y + f.h / 2 - anchorY)]));
  // Neighbours: slots within two gaps of each other, as `gridness` counts them.
  const near = own.map((s, i) => own.map((_, j) => j).filter((j) => j !== i && Math.max(s.x - right(own[j]!), own[j]!.x - right(s), s.y - top(own[j]!), own[j]!.y - top(s)) <= 2 * gap));
  const alike = (a: LayoutItem, b: LayoutItem): boolean => a.w === b.w && a.h === b.h;

  const found: Layout[] = [];
  const variants = quick ? 1 : LOOK_SWAP_VARIANTS;
  for (let v = 0; v < variants; v++) {
    const rng = createRng(LOOK_SWAP_SEED + 7919 * v + n);
    // Every variant after the first mirrors a seeded half of those panels, as far as they stay valid together.
    let slots: Box[] = own;
    if (v > 0) for (const p of flips) if (rng.next() < 0.5) slots = mirrored(slots, p, env) ?? slots;
    const room = rooms(slots, env);
    const at: LayoutItem[] = [...pieces]; // at[s]: the piece in slot s
    const seats = at.map((p, s) => seat(p, slots[s]!, room[s]!, q));
    const fits = (p: LayoutItem, s: number): PlacedItem | null => {
      const f = seat(p, slots[s]!, room[s]!, q);
      if (f === null) return null;
      if (area(p) === most && Math.abs(f.y + f.h / 2 - anchorY) > offNow.get(p)!) return null;
      return f;
    };
    const likes = (s: number, p: LayoutItem, swapWith: number, other: LayoutItem): number =>
      near[s]!.filter((t) => alike(t === swapWith ? other : at[t]!, p)).length;
    for (let t = 0; t < LOOK_SWAP_TRIES * n && n > 1; t++) {
      const a = rng.int(n);
      const b = rng.int(n);
      const pa = at[a]!;
      const pb = at[b]!;
      if (a === b || alike(pa, pb)) continue;
      const fa = fits(pb, a);
      const fb = fits(pa, b);
      if (fa === null || fb === null) continue;
      const before = likes(a, pa, b, pb) + likes(b, pb, a, pa);
      const after = likes(a, pb, b, pa) + likes(b, pa, a, pb);
      if (after > before) continue;
      at[a] = pb;
      at[b] = pa;
      seats[a] = fa;
      seats[b] = fb;
    }
    if (seats.some((f) => f === null)) continue;
    let lay: Layout = seats as PlacedItem[];
    if (!isValid(lay, env)) continue;
    if (rest.length > 0) {
      // The panels first, then the whole zone: the free space a deleted piece left, or the room beside a slot, may
      // straddle two panels, and a piece just added fits there or nowhere.
      const regions = [...panels, zone];
      const done = placeLeftovers(
        rest.map((item) => ({ item, home: 0 })),
        regions,
        lay,
        obstacles,
        opts,
      );
      if ('stuck' in done) continue;
      lay = done.layout;
    }
    found.push(lay);
  }
  // Ranked as a look's pool is (those that move at least half the pieces from where they hang first), but kept distinct by which piece hangs where (`canonicalKey`): swaps share their
  // places, so `lookPool`'s likeness by places would keep only a couple.
  const now = new Map(placed.map((f) => [f.item, f]));
  const movesHalf = (lay: Layout): number => (2 * lay.filter((f) => now.get(f.item) === undefined || now.get(f.item)!.x !== f.x || now.get(f.item)!.y !== f.y).length >= lay.length ? 1 : 0);
  // A variant that moves nothing a person would see (every piece where one of its size hangs now) is no Arrange and
  // no Shuffle: it is left out while any other is valid.
  const all = found.map((lay) => ({ lay, half: movesHalf(lay), score: scoreLook(lay, gap, anchorY, zone), key: canonicalKey(lay) }));
  const changed = all.filter(({ lay }) => moved(placed, lay) > 0);
  const scored = changed.length > 0 ? changed : all;
  scored.sort((a, b) => b.half - a.half || b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const kept: Layout[] = [];
  const keys = new Set<string>();
  for (const { lay, key } of scored) {
    if (kept.length === LOOK_POOL_SIZE) break;
    if (keys.has(key)) continue;
    keys.add(key);
    kept.push(lay);
  }
  return walkPool(kept, moved);
}

/**
 * The pieces with places, and those without one placed among them: in holes when they all fit there, else making room
 * one at a time, largest first (`chained`), from the pieces where they hang. 'holes' when there are none to place or the
 * holes take them all as they are (the variants place them afterwards, as ever); 'stuck' when no chain makes room for one.
 */
function makeRoom(
  now: { readonly placed: PlacedItem[]; readonly rest: LayoutItem[] },
  panels: readonly Box[],
  zone: Rect,
  env: Env,
  obstacles: readonly Obstacle[],
  opts: LayoutOptions,
): { readonly placed: PlacedItem[] } | 'holes' | 'stuck' {
  if (now.rest.length === 0) return 'holes';
  const regions = [...panels, zone];
  const direct = placeLeftovers(now.rest.map((item) => ({ item, home: 0 })), regions, now.placed, obstacles, opts);
  if (!('stuck' in direct)) return 'holes';
  const slots = now.placed.map((f): Box => ({ x: f.x, y: f.y, w: f.w, h: f.h }));
  const c: ChainEnv = { slots, room: rooms(slots, env), env, regions, obstacles, opts };
  let lay: Layout | null = now.placed;
  for (const item of canonicalOrder(now.rest)) {
    if (lay === null) return 'stuck';
    lay = chained(item, lay, c, LOOK_CHAIN_DEPTH, new Set(), { left: LOOK_CHAIN_TRIES });
  }
  return lay === null ? 'stuck' : { placed: [...lay] };
}

/** What `chained` works in: the variant's slots and their rooms (`lay[s]` is the piece in slot `s`), and where leftovers go. */
interface ChainEnv {
  readonly slots: readonly Box[];
  readonly room: readonly Box[];
  readonly env: Env;
  readonly regions: readonly Box[];
  readonly obstacles: readonly Obstacle[];
  readonly opts: LayoutOptions;
}

/**
 * `item` added to `lay`: in a hole when one fits it (`placeLeftovers`), else in the slot of a piece whose room fits it,
 * else wherever taking a piece off leaves room for it; the piece moved out is then placed the same way, `depth` moves
 * deep at most. Smaller occupants are tried first, as they find a
 * hole more easily; a slot already taken in this chain is not taken again. `budget` counts the slot moves tried. Null
 * when no chain works.
 */
function chained(item: LayoutItem, lay: Layout, c: ChainEnv, depth: number, taken: ReadonlySet<number>, budget: { left: number }): Layout | null {
  const direct = placeLeftovers([{ item, home: 0 }], c.regions, lay, c.obstacles, c.opts);
  if (!('stuck' in direct)) return direct.layout;
  if (depth === 0) return null;
  const order = c.slots
    .map((_, s) => s)
    .filter((s) => !taken.has(s) && !(lay[s]!.w === item.w && lay[s]!.h === item.h))
    .sort((a, b) => area(lay[a]!.item) - area(lay[b]!.item) || a - b);
  for (const s of order) {
    if (budget.left <= 0) return null;
    const f = seat(item, c.slots[s]!, c.room[s]!, c.env.q);
    if (f === null) continue;
    const next = lay.map((g, i) => (i === s ? f : g));
    if (!isValid(next, c.env)) continue;
    budget.left--;
    const out = chained(lay[s]!.item, next, c, depth - 1, new Set([...taken, s]), budget);
    if (out !== null) return out;
  }
  // No room fits it: take a piece off instead, those nearest its size first, and place it in the space that leaves
  // with the free space around (`placeLeftovers`), at that piece's index; then place the piece taken off.
  const evict = c.slots
    .map((_, s) => s)
    .filter((s) => !taken.has(s) && !(lay[s]!.w === item.w && lay[s]!.h === item.h))
    .sort((a, b) => Math.abs(area(lay[a]!.item) - area(item)) - Math.abs(area(lay[b]!.item) - area(item)) || a - b);
  for (const s of evict) {
    if (budget.left <= 0) return null;
    budget.left--;
    const without = lay.filter((_, i) => i !== s);
    const put = placeLeftovers([{ item, home: 0 }], c.regions, without, c.obstacles, c.opts);
    if ('stuck' in put) continue;
    const f = put.layout[put.layout.length - 1]!;
    const next = lay.map((g, i) => (i === s ? f : g));
    const out = chained(lay[s]!.item, next, c, depth - 1, new Set([...taken, s]), budget);
    if (out !== null) return out;
  }
  return null;
}

/** A look's run with swaps: its layouts, or the pieces stuck; `swapped` when the layouts are swaps. */
export type LookBuilt = Spread & { readonly swapped?: boolean };

/**
 * A look's run with the swap fallback. A spread run whose pieces all have a place, on a wall fuller than
 * LOOK_SWAP_DENSITY, goes straight to swaps (and lays out afresh only when they fail). Otherwise it lays out afresh
 * (`relayout`), and when that leaves a piece out and pieces have places, takes swaps instead. It fails only when both
 * fail, with what the fresh layout left stuck.
 */
export function withSwaps(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, opts: LayoutOptions, quick: boolean, relayout: () => Spread): LookBuilt {
  const swaps = (): LookBuilt | null => {
    const lays = swapLayouts(items, obstacles, zone, opts, quick);
    if (lays.length === 0) return null;
    const after = slotted(items, makeEnv(obstacles, zone, opts)).rest.length;
    return { layouts: lays.map((layout) => ({ layout, leftovers: after })), swapped: true };
  };
  if (opts.spread && items.length > 0 && items.every((i) => i.at !== undefined) && padDensity(items, obstacles, zone, opts.gap) > LOOK_SWAP_DENSITY) {
    const first = swaps();
    if (first === null) return relayout();
    // Swaps that change nothing a person would see are kept only when a fresh layout cannot place every piece.
    const now: Layout = items.map((i) => ({ item: i, x: i.at!.x, y: i.at!.y, w: i.w, h: i.h }));
    if ('layouts' in first && first.layouts.every((l) => moved(now, l.layout) === 0)) {
      const fresh = relayout();
      if (!('stuck' in fresh)) return fresh;
    }
    return first;
  }
  const built = relayout();
  if (!('stuck' in built) || !items.some((i) => i.at !== undefined)) return built;
  return swaps() ?? built;
}
