/**
 * The mosaic generator: a space cut into panels, each panel tiled in bands of real menu sizes.
 *
 * Bands are rows. A band is `h` tall and runs across its panel as a sequence of slots; a slot is a
 * single cell `h` tall, or a stack of two or more cells of one width that closes to `h` (a cell beside a
 * stack spans the stack's rows, so the result is not a plain grid). Every slot's top and bottom are the
 * band's, so a band's edges are lines that run the width of the panel.
 *
 * Lines across panels: each candidate builds one band template for the space. The largest panel's bands
 * are stacked around the anchor line inside it; the template then continues above and below to the
 * space's edges. A panel without owned frames takes the template's bands that fit inside it, so panels
 * beside a door or a TV share the largest panel's row lines. A panel no template band fits (a strip above
 * a door) or one holding owned frames stacks its own.
 *
 * Widths: every band of a panel closes one common width (the longest the bands all close, gap stretch
 * allowed), so the outline is a crisp rectangle. It is centred across the panel, or set against a kept
 * piece the panel meets, taking its line from the piece's edge. A band that cannot share the width is
 * dropped (the one with fewest options first).
 *
 * Owned frames are fixed cells: they share bands nearest the anchor line, set in the middle of them with
 * menu slots either side. A band is as tall as its tallest frame or a menu height above that; the frames
 * hang from its top line. An owned band that cannot share the panel's width is laid at its own,
 * centred.
 *
 * Caps: the mosaics are made once, untrimmed (`mosaicLayouts`); `mosaicPool` trims copies to a space's
 * share of the item cap and the budget. Whole bands go first, the one furthest from the anchor line first
 * across every panel, and what is left moves back round the anchor line; then the slot furthest from the
 * middle of the last band (which is re-centred). Owned frames are never trimmed.
 */
import { sx, type Rect } from '@salon/geometry';
import { holds, keepOuts, roomOf } from '../areas/room';
import { clearRegions } from '../regions';
import { createRng, type Rng } from '../rng';
import { ceilQ, clamp, floorQ, right, roundQ, top, type Box } from '../salon/box';
import type { Obstacle, Placement } from '../types';
import { closable, closeStack, layoutStack, sideOptions } from './bands';
import { choosePanels } from './panels';
import type { FillCandidate } from './pool';
import { bandOfLongSide, fillScore, lookScore, measureFill, menuBands, type FillBox } from './score';
import {
  FILL_GENERATOR_SEED,
  MOSAIC_CANDIDATES,
  MOSAIC_MAX_PANELS,
  MOSAIC_PANEL_MIN_SIDE,
  MOSAIC_PANEL_SLACK,
  MOSAIC_SIDE_SHORTEST,
  MOSAIC_SLOT_ASPECT,
  MOSAIC_SPAN_EVERY,
  MOSAIC_STACK_TRIES,
  MOSAIC_TINY_BELOW,
  MOSAIC_UNDER_NARROWEST,
  MOSAIC_SMALLEST,
  PREFERENCE_WEIGHTS,
  STRETCH_MAX,
} from './tuning';
import type { FillFrame, FillRequest, FillSpace, MenuSize } from './types';

export interface Caps {
  readonly budgetLeft: number | null;
  readonly itemsLeft: number;
}

export type CapNote = 'items' | 'budget';

/** Owned frames sharing a band; `h` is the tallest. */
interface Group {
  readonly h: number;
  readonly frames: readonly FillFrame[];
}

export interface Band {
  readonly y: number;
  readonly h: number;
  readonly forced: readonly FillFrame[];
}

export interface Cell {
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
  readonly frame: FillFrame | null;
  readonly size: MenuSize | null;
  /** Extra gap above or to the right, past the gap. */
  readonly stretch: number;
  readonly slot: number;
}

/** One band's cells in one panel. */
export interface Row {
  readonly panel: number;
  readonly band: Band;
  cells: Cell[];
}

/** What every candidate of one space shares. */
export interface Setup {
  readonly req: FillRequest;
  readonly space: FillSpace;
  readonly frames: readonly FillFrame[];
  readonly gap: number;
  readonly q: number;
  readonly anchorY: number;
  /** Every way a menu size may hang, by `${w}x${h}`. */
  readonly orient: ReadonlyMap<string, MenuSize>;
  /** The menu sizes this fill may add: none under the preference's MOSAIC_SMALLEST, unless only those fit. */
  readonly sizes: readonly MenuSize[];
  readonly widths: readonly number[];
  readonly heights: readonly number[];
  /** Heights a menu band may be: under 'smaller', those some size not under MOSAIC_TINY_BELOW hangs at. */
  readonly bandHeights: readonly number[];
  /** Largest first. */
  readonly panels: readonly Box[];
  /** Per panel, its owned frames' bands. */
  readonly groups: readonly (readonly Group[])[];
  /** Keep-outs of the kept pieces. */
  readonly pieces: readonly Box[];
  readonly capacity: number;
  readonly menu: ReadonlyMap<string, MenuSize>;
  readonly memo: Map<string, Uint8Array | Uint16Array | readonly number[] | boolean>;
}

const sum = (vs: readonly number[]): number => vs.reduce((s, v) => s + v, 0);
const area = (b: { readonly w: number; readonly h: number }): number => b.w * b.h;

/** Lengths stacked from 0 on the grid, each start at least `gap` after the previous end. */
export function chain(lengths: readonly number[], gap: number, q: number): { readonly at: number[]; readonly total: number } {
  const at: number[] = [];
  for (let k = 0; k < lengths.length; k++) at.push(k === 0 ? 0 : ceilQ(at[k - 1]! + lengths[k - 1]! + gap, q));
  return { at, total: lengths.length === 0 ? 0 : at[at.length - 1]! + lengths[lengths.length - 1]! };
}

/** The most `lengths` can measure stacked on the grid, whatever their order. */
const worst = (lengths: readonly number[], gap: number, q: number): number => sum(lengths) + Math.max(0, lengths.length - 1) * (gap + q - 1);

/** The option with the highest weight × (0.5 + rng), the first of equals. */
export function pickBy(options: readonly number[], weight: (v: number) => number, rng: Rng): number {
  let best = options[0]!;
  let bestW = -1;
  for (const v of options) {
    const w = weight(v) * (0.5 + rng.next());
    if (w > bestW) {
      best = v;
      bestW = w;
    }
  }
  return best;
}

/** The longest L with a[L] = 1, or 0. */
function longest(a: Uint8Array): number {
  for (let L = a.length - 1; L > 0; L--) if (a[L] === 1) return L;
  return 0;
}

/** The longest L with a[L] = b[L] = 1, or 0; scans down and stops at the first (closable sets are dense near the top). */
function longestBoth(a: Uint8Array, b: Uint8Array): number {
  for (let L = Math.min(a.length, b.length) - 1; L > 0; L--) if (a[L] === 1 && b[L] === 1) return L;
  return 0;
}

function both(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.min(a.length, b.length));
  for (let L = 0; L < out.length; L++) out[L] = a[L]! & b[L]!;
  return out;
}

export function memo<T extends Uint8Array | Uint16Array | readonly number[] | boolean>(s: Setup, key: string, make: () => T): T {
  const hit = s.memo.get(key);
  if (hit !== undefined) return hit as T;
  const v = make();
  s.memo.set(key, v);
  return v;
}

/**
 * Widths of the slots that close a band `h` tall: one cell that tall, or a stack of one width. None
 * narrower than MOSAIC_SLOT_ASPECT of the band, so a row never ends in a thin column of tiny frames.
 */
export const slotWidths = (s: Setup, h: number): readonly number[] =>
  memo(s, `w${h}`, () => s.widths.filter((w) => w >= MOSAIC_SLOT_ASPECT * h && closable(stackOptions(s, w, h), s.gap, h, STRETCH_MAX)[h] === 1));

/**
 * The heights of the cells a slot `sw` wide and `sh` tall may hold: a single cell `sh` tall, or stacked cells none
 * narrower or flatter than MOSAIC_SLOT_ASPECT (a thin cell in a stack reads as a sliver).
 */
export const stackOptions = (s: Setup, sw: number, sh: number): readonly number[] =>
  memo(s, `o${sw}:${sh}`, () =>
    sideOptions(s.sizes, sw).filter((v) => v === sh || Math.min(v, sw) >= MOSAIC_SLOT_ASPECT * Math.max(v, sw)),
  );

/** The widths up to `maxW` a band `h` tall can close. */
const bandClosable = (s: Setup, h: number, maxW: number): Uint8Array =>
  memo(s, `c${h}:${maxW}`, () => closable(slotWidths(s, h), s.gap, maxW, STRETCH_MAX));

/**
 * Heights the menu slots beside owned frames in a band `h` tall may have, tallest first: `h`, then shorter ones
 * down to MOSAIC_SIDE_SHORTEST of it. A shorter slot hangs from the band's top line, as the frames do.
 */
const sideHeights = (s: Setup, h: number): readonly number[] =>
  memo(s, `s${h}`, () => [h, ...s.heights.filter((v) => v < h && v >= MOSAIC_SIDE_SHORTEST * h).reverse()]);

/** The widths a band of owned frames can close: the frames alone, or with menu slots beside them (any side height). */
function forcedClosable(s: Setup, frames: readonly FillFrame[], h: number, maxW: number): Uint8Array {
  const F = sum(frames.map((f) => f.w)) + s.gap * (frames.length - 1);
  const out = new Uint8Array(maxW + 1);
  if (F <= maxW) out[F] = 1;
  for (const hs of sideHeights(s, h)) {
    const rest = bandClosable(s, hs, maxW);
    for (let L = F + s.gap + 1; L <= maxW; L++) out[L] = out[L]! | rest[L - F - s.gap]!;
  }
  return out;
}

/** How much the size preference likes a length: by the band the menu's sizes of that long side carry (`menuBands`), else by the thresholds. */
export const preference = (s: Setup, longSide: number): number =>
  PREFERENCE_WEIGHTS[s.req.options.sizePreference][menuBands(s.req.menu).get(longSide) ?? bandOfLongSide(longSide)];

/** The panel's span on the grid. */
export function spanOf(q: number, p: Box): { readonly xlo: number; readonly maxW: number; readonly ylo: number; readonly yhi: number } {
  const xlo = ceilQ(p.x, q);
  const ylo = ceilQ(p.y, q);
  return { xlo, maxW: floorQ(right(p), q) - xlo, ylo, yhi: floorQ(top(p), q) };
}

/**
 * Owned frames, in request order, each to the largest panel that still holds every frame given to it. A
 * frame joins an owned band with width to spare (one of its own height first; the band grows to the
 * tallest frame in it, the others hang from its top line), else starts one. Per panel, bands of larger
 * frames first. `unplaced`: the first frame no panel can take.
 */
function assignFrames(panels: readonly Box[], frames: readonly FillFrame[], gap: number, q: number): Group[][] | { readonly unplaced: string } {
  const groups: Group[][] = panels.map(() => []);
  for (const f of frames) {
    let placed = false;
    for (let pi = 0; pi < panels.length && !placed; pi++) {
      const { maxW, ylo, yhi } = spanOf(q, panels[pi]!);
      if (f.w > maxW || f.h > yhi - ylo) continue;
      const own = groups[pi]!;
      const roomy = (g: Group): boolean => worst([...g.frames.map((x) => x.w), f.w], gap, q) <= maxW;
      const tall = (g: Group): number => worst(own.map((x) => (x === g ? Math.max(x.h, f.h) : x.h)), gap, q);
      const join = own.find((g) => g.h === f.h && roomy(g)) ?? own.find((g) => roomy(g) && tall(g) <= yhi - ylo);
      if (join === undefined && worst([...own.map((g) => g.h), f.h], gap, q) > yhi - ylo) continue;
      if (join === undefined) own.push({ h: f.h, frames: [f] });
      else own[own.indexOf(join)] = { h: Math.max(join.h, f.h), frames: [...join.frames, f] };
      placed = true;
    }
    if (!placed) return { unplaced: f.id };
  }
  for (const own of groups) own.sort((a, b) => Math.max(...b.frames.map(area)) - Math.max(...a.frames.map(area)));
  return groups;
}

/** How `sizes` may hang: every way up, the widths and heights that gives, and the heights a menu band may be. */
function hangings(sizes: readonly MenuSize[], smaller: boolean): Pick<Setup, 'sizes' | 'orient' | 'widths' | 'heights' | 'bandHeights'> {
  const orient = new Map<string, MenuSize>();
  for (const m of sizes) {
    if (!orient.has(`${m.w}x${m.h}`)) orient.set(`${m.w}x${m.h}`, m);
    if (m.turnable && !orient.has(`${m.h}x${m.w}`)) orient.set(`${m.h}x${m.w}`, m);
  }
  const ways = [...orient.keys()].map((k) => k.split('x').map(Number) as [number, number]);
  const widths = [...new Set(ways.map(([w]) => w))].sort((a, b) => a - b);
  const heights = [...new Set(ways.map(([, h]) => h))].sort((a, b) => a - b);
  const bandable = heights.filter((h) => ways.some(([w, v]) => v === h && Math.max(w, v) >= MOSAIC_TINY_BELOW));
  return { sizes, orient, widths, heights, bandHeights: smaller && bandable.length > 0 ? bandable : heights };
}

/** `s` drawing only on the sizes `keep` allows, with a memo of its own (same panels); `s` itself when that drops none of its sizes, or all. */
export function narrowed(s: Setup, keep: (m: MenuSize) => boolean): Setup {
  const sizes = s.sizes.filter(keep);
  if (sizes.length === 0 || sizes.length === s.sizes.length) return s;
  return { ...s, ...hangings(sizes, s.req.options.sizePreference === 'smaller'), memo: new Map() };
}

export function setup(space: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[]): Setup | { readonly unplaced: string } {
  const gap = req.options.gap;
  const q = req.options.quantum ?? 2;
  // No frame with a long side under the preference's floor: rows of them read as a ruler.
  const smaller = req.options.sizePreference === 'smaller';
  const roomy = req.menu.filter((m) => Math.max(m.w, m.h) >= MOSAIC_SMALLEST[req.options.sizePreference]);
  // (Unless no such size fits the space at all: then the small ones are all it can take.)
  const room = roomOf(space.rect, keepOuts(obstacles));
  const fitsRoom = (m: MenuSize): boolean => holds(room, m) || (m.turnable && holds(room, { w: m.h, h: m.w }));
  const sizes = !roomy.some(fitsRoom) ? req.menu : roomy;
  const { orient, widths, heights, bandHeights } = hangings(sizes, smaller);
  const smallest = Math.min(...sizes.map((m) => m.w));

  // The largest panel needs room for the smallest size and some slack either side (the gap, up to MOSAIC_PANEL_SLACK:
  // a wide gap must not rule out the strip beside a door). Every other panel needs MOSAIC_PANEL_MIN_SIDE as well: a
  // thinner one beside the main group holds one stranded column.
  const least = smallest + 2 * Math.min(gap, MOSAIC_PANEL_SLACK);
  const lead = choosePanels(space.rect, obstacles, least, gap)[0] ?? choosePanels(space.rect, obstacles, smallest, gap)[0];
  const around = (first: Rect | undefined): Box[] => {
    if (first === undefined) return [];
    const blocked = [...obstacles, { id: 'panel-0', rect: first, clearance: sx(gap) }];
    const others = choosePanels(space.rect, blocked, Math.max(MOSAIC_PANEL_MIN_SIDE, least), gap);
    return [first, ...others.slice(0, MOSAIC_MAX_PANELS - 1)]
      .map((p, i) => ({ p, i }))
      .sort((a, b) => area(b.p) - area(a.p) || a.i - b.i)
      .map(({ p }) => p);
  };
  let panels = around(lead);
  let groups = assignFrames(panels, frames, gap, q);
  if ('unplaced' in groups) {
    // Lead instead with the largest clear rectangle that holds the frame that did not fit, and try once more.
    const missing = frames.find((f) => f.id === (groups as { unplaced: string }).unplaced)!;
    const holder = clearRegions(space.rect, obstacles).find((r) => r.w >= missing.w && r.h >= missing.h);
    if (holder === undefined) return groups;
    panels = around(holder);
    groups = assignFrames(panels, frames, gap, q);
    if ('unplaced' in groups) return groups;
  }

  const pieces = keepOuts(obstacles.filter((o) => o.role === 'piece'));
  return {
    req,
    space,
    frames,
    gap,
    q,
    anchorY: req.options.anchorY,
    orient,
    sizes,
    widths,
    heights,
    bandHeights,
    panels,
    groups,
    pieces,
    capacity: roomOf(space.rect, keepOuts(obstacles)).capacity,
    menu: new Map(req.menu.map((m) => [m.id, m])),
    memo: new Map(),
  };
}

/**
 * Bands for panel `p`, bottom to top: its owned frames' bands first, then heights picked while they fit,
 * each weighted by the size preference and by how wide it closes together with the bands already chosen.
 * MOSAIC_STACK_TRIES such stacks are drawn and the one with the largest outline (common width × height)
 * times its preference fit is kept. The largest band sits nearest the anchor line, the others alternate
 * above and below; the stack slides to put its centre nearest the anchor line inside the panel.
 */
function stackBands(s: Setup, p: Box, groups: readonly Group[], rng: Rng): Band[] {
  const { maxW, ylo, yhi } = spanOf(s.q, p);
  // An owned band is as tall as its frames or a menu height above it (the frames hang from its top line),
  // weighed by how wide it closes against how much of it the frames leave empty.
  const forced: { h: number; forced: readonly FillFrame[] }[] = [];
  groups.forEach((g, gi) => {
    const later = groups.slice(gi + 1).map((x) => x.h);
    const fits = (h: number): boolean => worst([...forced.map((b) => b.h), h, ...later], s.gap, s.q) <= yhi - ylo;
    const options = [g.h, ...s.bandHeights.filter((h) => h > g.h && fits(h))];
    const h = pickBy(options, (v) => longest(forcedClosable(s, g.frames, v, maxW)) * (g.h / v) ** 2, rng);
    forced.push({ h, forced: g.frames });
  });
  let start: Uint8Array | null = null;
  for (const g of forced) {
    const c = forcedClosable(s, g.forced, g.h, maxW);
    start = start === null ? c : both(start, c);
  }
  let picked: { h: number; forced: readonly FillFrame[] }[] = [];
  let bestValue = -1;
  for (let attempt = 0; attempt < MOSAIC_STACK_TRIES; attempt++) {
    const mine: { h: number; forced: readonly FillFrame[] }[] = [];
    let common = start;
    for (;;) {
      const used = [...forced, ...mine].map((b) => b.h);
      const reach = new Map<number, number>();
      for (const h of s.bandHeights) {
        // No band much shorter than the tallest: a strip of tiny frames under large ones reads as a ruler.
        if (worst([...used, h], s.gap, s.q) > yhi - ylo || h < MOSAIC_SLOT_ASPECT * Math.max(0, ...used, h)) continue;
        // Once menu bands share widths, a new band must share one too, or the panel loses its outline. The
        // first menu band may start its own when it cannot share the owned frames' widths (they then sit centred).
        const c = bandClosable(s, h, maxW);
        const shared = common === null ? 0 : longestBoth(common, c);
        const w = shared > 0 ? shared : mine.length === 0 ? longest(c) / 2 : 0;
        if (w > 0) reach.set(h, w);
      }
      const options = s.bandHeights.filter((h) => reach.has(h));
      if (options.length === 0) break;
      const h = pickBy(options, (v) => preference(s, v) * (reach.get(v)! / maxW) ** 2, rng);
      mine.push({ h, forced: [] });
      const c = bandClosable(s, h, maxW);
      common = common === null || longestBoth(common, c) === 0 ? c : both(common, c);
    }
    const heights = [...forced, ...mine].map((b) => b.h);
    const tall = sum(heights) + s.gap * Math.max(0, heights.length - 1);
    const fit = mine.length === 0 ? 1 : sum(mine.map((b) => b.h * preference(s, b.h))) / sum(mine.map((b) => b.h));
    // Jittered, so candidates differ: the largest outline usually wins, not always.
    const value = (common === null ? 0 : longest(common)) * tall * fit * (0.75 + 0.5 * rng.next());
    if (value > bestValue) {
      bestValue = value;
      picked = mine;
    }
  }
  // Outward from the anchor line: owned bands, then the rest tallest first.
  const outward = [...forced, ...picked.map((b, i) => ({ b, i })).sort((a, b) => b.b.h - a.b.h || a.i - b.i).map(({ b }) => b)];
  let seq: { h: number; forced: readonly FillFrame[] }[] = [];
  let at: number[] = [];
  let total = 0;
  for (let n = outward.length; n >= 0; n--) {
    seq = [];
    outward.slice(0, n).forEach((b, k) => (k % 2 === 1 ? seq.push(b) : seq.unshift(b)));
    ({ at, total } = chain(seq.map((b) => b.h), s.gap, s.q));
    if (total <= yhi - ylo) break;
  }
  const base = clamp(roundQ(s.anchorY - total / 2, s.q), ylo, floorQ(yhi - total, s.q));
  return seq.map((b, k) => ({ y: base + at[k]!, h: b.h, forced: b.forced }));
}

/**
 * The template past the largest panel's bands, up to the space's edges, for the other panels. It runs in
 * segments that end at the other panels' edges: a segment's bands close the distance from the last band to
 * the next edge (closeStack over heights, gaps stretched), so no band straddles the end of a panel beside a
 * door or a TV and those panels fill to their edges. A segment no heights close takes whole bands as far as
 * they go, from the side nearest the largest panel.
 */
function extend(s: Setup, main: readonly Band[], rng: Rng): Band[] {
  const { gap, q } = s;
  const { maxW, ylo, yhi } = spanOf(q, s.space.rect);
  const tallest = Math.max(0, ...main.map((b) => b.h));
  const heights = s.bandHeights.filter((h) => h >= MOSAIC_SLOT_ASPECT * tallest && longest(bandClosable(s, h, maxW)) > 0);
  const out: Band[] = [];
  if (heights.length === 0) return out;
  const others = s.panels.slice(1).map((p) => spanOf(q, p));
  const pick = (o: readonly number[]): number => pickBy(o, (v) => preference(s, v), rng);

  /** Bands filling [lo, lo + D]; `fromTop` says which end is nearest the largest panel. */
  const segment = (lo: number, D: number, fromTop: boolean): Band[] => {
    if (D < heights[0]!) return [];
    const st = closeStack(heights, gap, D, STRETCH_MAX, pick);
    if (st !== null) {
      const ys = layoutStack(st.cells, lo, D, gap, q);
      if (ys.length > 0) return st.cells.map((h, k) => ({ y: ys[k]!, h, forced: [] }));
    }
    const picked: number[] = [];
    for (;;) {
      const room = D - worst(picked, gap, q) - (picked.length > 0 ? gap + q - 1 : 0);
      const fit = heights.filter((h) => h <= room);
      if (fit.length === 0) break;
      picked.push(pick(fit));
    }
    const seq = fromTop ? [...picked].reverse() : picked;
    const { at, total } = chain(seq, gap, q);
    const base = fromTop ? floorQ(lo + D - total, q) : ceilQ(lo, q);
    return seq.map((h, k) => ({ y: base + at[k]!, h, forced: [] }));
  };

  if (main.length > 0) {
    // Downward from the lowest main band: each segment ends at an inside panel's bottom or a gap above a lower panel's top.
    let topAt = Math.min(...main.map((b) => b.y)) - gap;
    while (topAt > ylo) {
      const inside = others.filter((p) => p.ylo < topAt && topAt <= p.yhi);
      if (inside.length === 0) {
        const next = Math.max(-Infinity, ...others.filter((p) => p.yhi < topAt).map((p) => p.yhi));
        if (next === -Infinity) break;
        topAt = next;
        continue;
      }
      const ends = [ylo, ...inside.map((p) => p.ylo), ...others.filter((p) => !inside.includes(p) && p.yhi + gap < topAt).map((p) => p.yhi + gap)];
      const b = Math.max(...ends.filter((e) => e < topAt));
      out.push(...segment(b, topAt - b, true));
      topAt = b - gap;
    }
  }
  // Upward from the highest main band (from the space's foot when there is none).
  let botAt = main.length > 0 ? Math.max(...main.map((b) => b.y + b.h)) + gap : ylo;
  while (botAt < yhi) {
    const inside = others.filter((p) => p.ylo <= botAt && botAt < p.yhi);
    if (main.length === 0 && inside.length === 0 && others.length === 0) {
      out.push(...segment(botAt, yhi - botAt, false));
      break;
    }
    if (inside.length === 0) {
      const next = Math.min(Infinity, ...others.filter((p) => p.ylo > botAt).map((p) => p.ylo));
      if (next === Infinity) break;
      botAt = next;
      continue;
    }
    const ends = [yhi, ...inside.map((p) => p.yhi), ...others.filter((p) => !inside.includes(p) && p.ylo - gap > botAt).map((p) => p.ylo - gap)];
    const t = Math.min(...ends.filter((e) => e > botAt));
    out.push(...segment(botAt, t - botAt, false));
    botAt = t + gap;
  }
  return out;
}

/** Where an outline `w` wide starts in its panel: against a kept piece the panel meets, else centred. */
export function startFor(s: Setup, p: Box, w: number): number {
  const { xlo, maxW } = spanOf(s.q, p);
  const slack = maxW - w;
  const beside = (k: Box): boolean => k.y < top(p) && top(k) > p.y;
  const onLeft = s.pieces.some((k) => right(k) === p.x && beside(k));
  const onRight = s.pieces.some((k) => k.x === right(p) && beside(k));
  if (onLeft && !onRight) return xlo;
  if (onRight && !onLeft) return xlo + floorQ(slack, s.q);
  return xlo + floorQ(slack / 2, s.q);
}

/** Items in priority order, laid out from the middle: the first in the middle, then right, left, right... */
function fromMiddle<T>(items: readonly T[]): T[] {
  const out: T[] = [];
  items.forEach((it, k) => (k % 2 === 1 ? out.push(it) : out.unshift(it)));
  return out;
}

/**
 * A menu slot `sw` wide whose stack closes `sh` from `y0` (the band's foot, or lower than its top line by `sh`),
 * as cells of slot `k`; null when it does not close on the grid.
 */
function slotCells(s: Setup, band: Band, sw: number, sh: number, y0: number, x: number, sideways: number, k: number, rng: Rng, span: boolean): Cell[] | null {
  const tall = (v: number): number => (v === sh ? (span ? 1 : 3) : 1);
  const st = closeStack(stackOptions(s, sw, sh), s.gap, sh, STRETCH_MAX, (o) => pickBy(o, (v) => preference(s, Math.max(v, sw)) * tall(v), rng));
  if (st === null) return null;
  // The largest cell nearest the anchor line.
  const below = band.y + band.h / 2 < s.anchorY;
  const stack = [...st.cells].sort((a, b) => (below ? a - b : b - a));
  const ys = layoutStack(stack, y0, sh, s.gap, s.q);
  if (ys.length === 0) return null;
  return stack.map((ch, j) => {
    const upward = j + 1 < stack.length ? ys[j + 1]! - ys[j]! - ch - s.gap : 0;
    return { x, y: ys[j]!, w: sw, h: ch, frame: null, size: s.orient.get(`${sw}x${ch}`)!, stretch: Math.max(sideways, upward), slot: k };
  });
}

/**
 * An owned frame's slot: the frame from the band's top line, and under a shorter frame a row of menu slots no
 * wider than the frame (centred under it) closing the rest of the band. When nothing closes there the frame is
 * centred in its band instead, so no hole sits on one side of it.
 */
function ownedCells(s: Setup, band: Band, f: FillFrame, x: number, sideways: number, k: number, rng: Rng, span: boolean): Cell[] {
  const y = hung(s, band, f);
  const cell: Cell = { x, y, w: f.w, h: f.h, frame: f, size: null, stretch: sideways, slot: k };
  if (y <= band.y) return [cell];
  const under = y - s.gap - band.y;
  if (under > 0) {
    const w = longest(bandClosable(s, under, f.w));
    if (w >= MOSAIC_UNDER_NARROWEST * f.w) {
      const cells = realise(s, { y: band.y, h: under, forced: [] }, w, x + floorQ((f.w - w) / 2, s.q), rng, span);
      if (cells !== null) return [cell, ...cells.map((c) => ({ ...c, slot: k }))];
    }
  }
  return [{ ...cell, y: band.y + floorQ((band.h - f.h) / 2, s.q) }];
}

/** One band's cells across width `w` from `x0`, or null when the band does not close there. */
function realise(s: Setup, band: Band, w: number, x0: number, rng: Rng, span: boolean): Cell[] | null {
  const { gap, q } = s;
  const h = band.h;
  const forced = [...band.forced].sort((a, b) => area(b) - area(a));
  const F = forced.length === 0 ? 0 : sum(forced.map((f) => f.w)) + gap * (forced.length - 1);
  const sides = forced.length === 0 ? [h] : sideHeights(s, h);
  for (let attempt = 0; attempt < 4; attempt++) {
    // A retry closes the row a little short, leaving slack to put odd sizes on the grid. The slots are laid
    // over the length they closed to, centred in `w`, so no gap stretches past STRETCH_MAX. Each slot's own
    // stack still closes to the slot's full height (a single cell can close nothing shorter than itself).
    const short = attempt * 2 * q;
    let rest: readonly number[] = [];
    // Beside owned frames, the tallest side height whose slots close what the frames leave.
    let hs = h;
    if (forced.length === 0 || w > F) {
      const target = (forced.length === 0 ? w : w - F - gap) - short;
      const found = target > 0 ? sides.find((v) => bandClosable(s, v, w)[target] === 1) : undefined;
      if (found === undefined) {
        if (attempt === 0) return null;
        continue;
      }
      hs = found;
      const single = (v: number): number => (s.orient.has(`${v}x${hs}`) ? (span ? 1 : 3) : span ? 3 : 1);
      const options = slotWidths(s, hs).filter((v) => v <= w);
      const st = closeStack(options, gap, target, STRETCH_MAX, (o) => pickBy(o, (v) => preference(s, Math.max(v, hs)) * single(v), rng));
      if (st === null) continue;
      rest = [...st.cells].sort((a, b) => b - a);
    }
    type Slot = { readonly frame: FillFrame } | { readonly w: number };
    const slots = fromMiddle<Slot>([...forced.map((frame) => ({ frame })), ...rest.map((v) => ({ w: v }))]);
    const widthOf = (sl: Slot): number => ('frame' in sl ? sl.frame.w : sl.w);
    const xs = layoutStack(slots.map(widthOf), x0 + short / 2, w - short, gap, q);
    if (xs.length === 0) continue;
    // Slots shorter than the band hang from its top line.
    const y0 = hs === h ? band.y : floorQ(band.y + h - hs, q);
    const cells: Cell[] = [];
    let closed = true;
    for (let k = 0; k < slots.length && closed; k++) {
      const sl = slots[k]!;
      const sideways = k + 1 < slots.length ? xs[k + 1]! - xs[k]! - widthOf(sl) - gap : 0;
      if ('frame' in sl) {
        cells.push(...ownedCells(s, band, sl.frame, xs[k]!, sideways, k, rng, span));
        continue;
      }
      const made = slotCells(s, band, sl.w, hs, y0, xs[k]!, sideways, k, rng, span);
      if (made === null) closed = false;
      else cells.push(...made);
    }
    // Never a row made only of frames under MOSAIC_TINY_BELOW.
    if (closed && forced.length === 0 && cells.every((c) => Math.max(c.w, c.h) < MOSAIC_TINY_BELOW)) continue;
    if (closed) return cells;
  }
  return null;
}

/** Where an owned frame hangs in its band: from the band's top line, on the grid. */
const hung = (s: Setup, band: Band, f: FillFrame): number => floorQ(band.y + band.h - f.h, s.q);

/** Owned frames alone, as tight as the grid allows, centred in the panel. */
function forcedOnly(s: Setup, p: Box, band: Band, rng: Rng, span: boolean): Cell[] {
  const frames = fromMiddle([...band.forced].sort((a, b) => area(b) - area(a)));
  const { at, total } = chain(frames.map((f) => f.w), s.gap, s.q);
  const x0 = startFor(s, p, total);
  return frames.flatMap((f, k) => ownedCells(s, band, f, x0 + at[k]!, 0, k, rng, span));
}

/** A panel's rows closed up, in their order, and centred on the anchor line as far as the panel allows. */
function restack(s: Setup, rows: readonly Row[]): Row[] {
  if (rows.length === 0) return [];
  const { ylo, yhi } = spanOf(s.q, s.panels[rows[0]!.panel]!);
  const sorted = [...rows].sort((a, b) => a.band.y - b.band.y);
  const { at, total } = chain(sorted.map((r) => r.band.h), s.gap, s.q);
  if (total > yhi - ylo) return sorted;
  const base = clamp(roundQ(s.anchorY - total / 2, s.q), ylo, floorQ(yhi - total, s.q));
  return sorted.map((r, k) => {
    const dy = base + at[k]! - r.band.y;
    return { panel: r.panel, band: { ...r.band, y: r.band.y + dy }, cells: r.cells.map((c) => ({ ...c, y: c.y + dy })) };
  });
}

/**
 * A panel's rows: its bands closed to one common width. When they have none, an owned frames' band stops
 * counting toward it first (it is laid at its own width, centred), then the menu band with the fewest
 * widths it can close is dropped, until the rest share one. A band dropped here would leave its place empty,
 * so the rows that remain are closed up round the anchor line.
 */
function rowsOf(s: Setup, pi: number, bands: readonly Band[], rng: Rng, span: boolean): Row[] {
  const p = s.panels[pi]!;
  const { maxW } = spanOf(s.q, p);
  const reach = bands.map((b) => (b.forced.length > 0 ? forcedClosable(s, b.forced, b.h, maxW) : bandClosable(s, b.h, maxW)));
  const options = reach.map((r) => r.reduce((n, v) => n + v, 0));
  const live = bands.map(() => true);
  const shares = bands.map(() => true);
  let width = 0;
  for (;;) {
    const sharing = reach.filter((_, k) => live[k] && shares[k]);
    let any = 0;
    width = 0;
    for (let L = maxW; L > 0 && width === 0; L--) {
      if (!sharing.every((r) => r[L] === 1)) continue;
      if (any === 0) any = L;
      if (L % s.q === 0) width = L;
    }
    width ||= any;
    if (width > 0) break;
    const weakest = (owned: boolean): number => {
      let w = -1;
      bands.forEach((b, k) => {
        if (live[k] && shares[k] && b.forced.length > 0 === owned && (w < 0 || options[k]! < options[w]!)) w = k;
      });
      return w;
    };
    const owned = weakest(true);
    if (owned >= 0) shares[owned] = false;
    else {
      const plain = weakest(false);
      if (plain < 0) break;
      live[plain] = false;
    }
  }
  const rows: Row[] = [];
  bands.forEach((band, k) => {
    if (!live[k]) return;
    const w = shares[k] && width > 0 ? width : longest(reach[k]!);
    const cells = w > 0 ? realise(s, band, w, startFor(s, p, w), rng, span) : null;
    if (cells !== null) rows.push({ panel: pi, band, cells });
    else if (band.forced.length > 0) rows.push({ panel: pi, band, cells: forcedOnly(s, p, band, rng, span) });
  });
  return rows.length < bands.length ? restack(s, rows) : rows;
}

const additionsIn = (rows: readonly Row[]): Cell[] => rows.flatMap((r) => r.cells.filter((c) => c.size !== null));

/**
 * Moves every row up or down by one amount, so the outline's middle comes as near the anchor line as every
 * row's panel allows. One amount for all, so rows that share lines across panels still share them.
 */
function recentre(s: Setup, rows: readonly Row[]): void {
  const live = rows.filter((r) => r.cells.length > 0);
  if (live.length === 0) return;
  let lo = Infinity;
  let hi = -Infinity;
  let down = -Infinity;
  let up = Infinity;
  for (const r of live) {
    const { ylo, yhi } = spanOf(s.q, s.panels[r.panel]!);
    const rlo = Math.min(...r.cells.map((c) => c.y));
    const rhi = Math.max(...r.cells.map((c) => c.y + c.h));
    lo = Math.min(lo, rlo);
    hi = Math.max(hi, rhi);
    down = Math.max(down, ylo - rlo);
    up = Math.min(up, yhi - rhi);
  }
  const dy = clamp(roundQ(s.anchorY - (lo + hi) / 2, s.q), ceilQ(down, s.q), floorQ(up, s.q));
  if (dy === 0 || down > up) return;
  for (const r of live) for (const c of r.cells) c.y += dy;
}

/**
 * Trims rows to the caps; returns the caps that bit. Whole menu bands go first, the one furthest from the anchor
 * line first, with every panel's row on that band line at once, and what is left is moved back round the anchor
 * line. With one band of additions left (or only owned frames' rows), the slot furthest from the middle of its
 * furthest row goes, and the row is re-centred. Owned frames are never trimmed.
 */
function trim(s: Setup, rows: Row[], caps: Caps): CapNote[] {
  const notes = new Set<CapNote>();
  const over = (): boolean => {
    const adds = additionsIn(rows);
    const items = adds.length > caps.itemsLeft;
    const budget = caps.budgetLeft !== null && sum(adds.map((c) => c.size!.priceCents ?? 0)) > caps.budgetLeft;
    if (items) notes.add('items');
    if (budget) notes.add('budget');
    return items || budget;
  };
  const withAdds = (r: Row): boolean => r.cells.some((c) => c.size !== null);
  const off = (r: Row): number => Math.abs(r.band.y + r.band.h / 2 - s.anchorY);
  let stripped = false;
  while (over()) {
    const live = rows.filter(withAdds);
    const plain = live.filter((r) => r.band.forced.length === 0);
    // A band goes whole: every panel's row on its line (beside a TV, both sides), so what is left stays even.
    const furthest = plain.length === 0 ? null : plain.reduce((a, b) => (off(b) > off(a) ? b : a));
    const band = furthest === null ? [] : plain.filter((r) => r.band.y === furthest.band.y && r.band.h === furthest.band.h);
    if (band.length > 0 && band.length < live.length) {
      for (const r of band) r.cells = r.cells.filter((c) => c.frame !== null);
      stripped = true;
      continue;
    }
    // One row of additions left: drop its slot furthest from the middle, then re-centre what is left.
    const row = live.reduce((a, b) => (off(b) > off(a) ? b : a));
    const x0 = Math.min(...row.cells.map((c) => c.x));
    const x1 = Math.max(...row.cells.map((c) => c.x + c.w));
    const mid = (x0 + x1) / 2;
    const slots = [...new Set(row.cells.filter((c) => c.size !== null).map((c) => c.slot))].sort((a, b) => a - b);
    const offSlot = (k: number): number => {
      const c = row.cells.find((x) => x.slot === k)!;
      return Math.abs(c.x + c.w / 2 - mid);
    };
    const far = slots.reduce((a, b) => (offSlot(b) >= offSlot(a) ? b : a));
    row.cells = row.cells.filter((c) => c.slot !== far || c.frame !== null);
    if (row.cells.length === 0) continue;
    const l = Math.min(...row.cells.map((c) => c.x));
    const shift = startFor(s, s.panels[row.panel]!, Math.max(...row.cells.map((c) => c.x + c.w)) - l) - l;
    for (const c of row.cells) c.x += shift;
  }
  if (stripped) recentre(s, rows);
  return (['items', 'budget'] as const).filter((n) => notes.has(n));
}

/** Candidate `i`'s rows, untrimmed; null when an owned frame found no place. */
function layout(s: Setup, i: number): Row[] | null {
  const rng = createRng(FILL_GENERATOR_SEED + i);
  const span = i % MOSAIC_SPAN_EVERY === MOSAIC_SPAN_EVERY - 1;
  // The largest panel first: its rows as realised (closed up if a band was dropped) give the template's lines.
  const mainRows = rowsOf(s, 0, stackBands(s, s.panels[0]!, s.groups[0]!, rng), rng, span);
  const main = mainRows.map((r) => r.band);
  // Other panels share the largest panel's row lines, as plain bands: owned frames stay in their own panel.
  const template = [...main.map((b) => ({ ...b, forced: [] })), ...extend(s, main, rng)];
  const rows: Row[] = [...mainRows];
  const covered = (rs: readonly Row[]): number => sum(rs.flatMap((r) => r.cells.map(area)));
  s.panels.forEach((p, pi) => {
    if (pi === 0) return;
    if (s.groups[pi]!.length > 0) rows.push(...rowsOf(s, pi, stackBands(s, p, s.groups[pi]!, rng), rng, span));
    else {
      // The shared row lines, unless they leave a hole (a band that cannot close here): then the panel's own.
      const shared = template.filter((b) => b.y >= p.y && b.y + b.h <= top(p));
      const own = shared.length === 0 ? [] : rowsOf(s, pi, shared, rng, span);
      if (shared.length > 0 && own.length === shared.length) rows.push(...own);
      else {
        const alone = rowsOf(s, pi, stackBands(s, p, [], rng), rng, span);
        rows.push(...(covered(alone) > covered(own) ? alone : own));
      }
    }
  });
  const owned = new Set(rows.flatMap((r) => r.cells.filter((c) => c.frame !== null).map((c) => c.frame!.id)));
  return s.frames.every((f) => owned.has(f.id)) ? rows : null;
}

/** `rows` trimmed to `caps` (on a copy) and scored. */
function finish(s: Setup, untrimmed: readonly Row[], caps: Caps): FillCandidate {
  const rows: Row[] = untrimmed.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c })) }));
  const limitedBy = trim(s, rows, caps);
  const cells = rows.flatMap((r) => r.cells);
  const bandOf = new Map(rows.flatMap((r) => r.cells.map((c) => [c, `${r.band.y}:${r.band.h}`] as const)));
  const owned = new Map(cells.filter((c) => c.frame !== null).map((c) => [c.frame!.id, c]));
  const placements: Placement[] = s.frames.map((f) => ({ id: f.id, x: sx(owned.get(f.id)!.x), y: sx(owned.get(f.id)!.y) }));
  const adds = cells.filter((c) => c.size !== null).sort((a, b) => top(b) - top(a) || a.x - b.x || a.y - b.y);
  const frames: FillBox[] = [
    ...s.frames.map((f) => ({ x: owned.get(f.id)!.x, y: owned.get(f.id)!.y, w: f.w, h: f.h, added: false, sizeId: null, stretch: 0 })),
    ...adds.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, added: true, sizeId: c.size!.id, stretch: c.stretch })),
  ];
  const costCents = sum(adds.map((c) => c.size!.priceCents ?? 0));
  const terms = measureFill(frames, {
    space: s.space.rect,
    capacity: s.capacity,
    anchorY: s.anchorY,
    gap: s.gap,
    quantum: s.q,
    style: 'mosaic',
    preference: s.req.options.sizePreference,
    budgetCents: caps.budgetLeft,
    costCents,
    menu: s.menu,
  });
  return {
    frames,
    placements,
    additions: adds.map((c) => ({ sizeId: c.size!.id, w: sx(c.w), h: sx(c.h), x: sx(c.x), y: sx(c.y) })),
    costCents,
    unpriced: adds.filter((c) => c.size!.priceCents === null).length,
    terms,
    score: fillScore(terms, 'mosaic') + lookScore(s.req.options.look, terms, frames, s.gap),
    limitedBy,
    bands: [...s.frames.map((f) => bandOf.get(owned.get(f.id)!)!), ...adds.map((c) => bandOf.get(c)!)],
  };
}

/** One space's mosaics before any cap: made once, trimmed to whatever caps the space is given by `mosaicPool`. */
export interface MosaicLayouts {
  readonly setup: Setup;
  readonly rows: readonly (readonly Row[])[];
}

/**
 * MOSAIC_CANDIDATES mosaics of one space, from FILL_GENERATOR_SEED + i, untrimmed. `unplaced` names the first owned
 * frame (request order) the panels cannot hold together with the ones before it.
 */
export function mosaicLayouts(space: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[]): MosaicLayouts | { readonly unplaced: string } {
  const s = setup(space, frames, req, obstacles);
  if ('unplaced' in s) return { unplaced: s.unplaced };
  const rows: Row[][] = [];
  if (s.panels.length > 0) {
    for (let i = 0; i < MOSAIC_CANDIDATES; i++) {
      const r = layout(s, i);
      if (r !== null) rows.push(r);
    }
  }
  return { setup: s, rows };
}

/** The space's candidates trimmed to `caps`. One that adds nothing is no choice to offer while another adds something. */
export function mosaicPool(m: MosaicLayouts, caps: Caps): FillCandidate[] {
  const all = m.rows.map((rows) => finish(m.setup, rows, caps));
  const adding = all.filter((c) => c.additions.length > 0);
  return adding.length > 0 ? adding : all;
}
