/**
 * Bands: the frames sorted into a few columns (or rows) that each stack up at
 * exactly the gap.
 *
 * The greedy packer (place.ts) grows a cluster one frame at a time and has no
 * idea of rows or columns, so its rim is whatever was left over. A person
 * hanging a salon wall works the other way round: two to five columns of
 * roughly equal height, each as wide as its widest frame, with the narrow
 * frames set side by side until they are as wide as the column. This module
 * does that.
 *
 *  - `shelve` lays one band out. The band is as wide as its widest frame.
 *    Frames go on "shelves" across the band, tallest first; a frame joins a
 *    shelf when it fits in the width left and is within `SHELF_MATE_SLACK` of
 *    the shelf's height, else it starts a new shelf.
 *  - `partition` decides which frame goes in which band. It starts from a
 *    largest-first deal onto the emptiest band and then moves or swaps frames
 *    between bands for as long as that lowers the cost, up to a fixed number of
 *    passes. No randomness, no temperature: a move is taken only if it helps.
 *  - `wasteOf` is the cost: the empty area beside frames narrower than their
 *    band, plus what each band falls short of the longest. Around a centerpiece
 *    it also charges for unequal sides, and for a row above that is not as wide
 *    as what it sits on. Beside a piece (columns on one side of it) the same
 *    against the shape's own targets, without the sides (`besideWaste`).
 *
 * Everything here is in "band space": a band is a column, `w` runs across it
 * and `h` along it. Rows are the same thing with every frame's width and
 * height swapped ("flipped"); arrange.ts swaps them back.
 */
import { ceilQ } from './box';
import {
  BAND_PASSES,
  OVERFLOW_COST,
  PAIR_MOVES_UNTIL,
  SHELF_MATE_SLACK,
  SIDE_MASS_COST,
  SIDE_SHORT_COST,
  SIDE_WIDTH_COST,
  SLACK_COST,
  TOP_SPAN_COST,
  TWIN_COST,
} from './tuning';

export interface Size {
  readonly w: number;
  readonly h: number;
}

/** Frames side by side across a band, by index into the problem's sizes. */
export interface Shelf {
  readonly ids: number[];
  w: number;
  h: number;
}

/** A band's size without its shelves: all the cost needs. */
export interface Measure {
  /** Width of the widest frame. */
  readonly w: number;
  /** Length along the band, gaps included. */
  readonly h: number;
  /** Frame area, each frame with half a gap around it. */
  readonly used: number;
}

export interface Band extends Measure {
  readonly shelves: readonly Shelf[];
}

/** Where a band sits: -1 left of the centerpiece, 1 right of it, 0 when there is none, 'top' for the row above it. */
export type BinRole = -1 | 0 | 1 | 'top';

/**
 * Columns on one side of a staying piece, with a row above it. Two shapes, both a rectangle with the
 * piece in one bottom corner:
 *  - over: the columns stand on the piece's bottom line and end a gap under the row, and the row
 *    runs over the piece and the columns alike;
 *  - beside: the columns stand on the piece's bottom line and end level with the row's top, and the
 *    row runs from the piece's far edge to a gap short of the columns.
 */
export interface Beside {
  readonly over: boolean;
  /** The piece's clearance. */
  readonly clearance: number;
  /**
   * Capped (Task 8, with `over`): a column may not run past the row's bottom (the piece's height plus its clearance
   * less a gap): what does not fit beside the piece goes into the rows above, one or two of them (`'top'` bins, the
   * first on the keep-out, the second on the first), each as long as everything under it.
   */
  readonly capped?: boolean;
}

export interface Problem {
  /** Frame sizes for the bands, and the same frames flipped for the row above a centerpiece. */
  readonly sizes: readonly Size[];
  readonly flipped: readonly Size[];
  readonly bins: readonly BinRole[];
  readonly gap: number;
  readonly q: number;
  /**
   * Width of the centerpiece's keep-out less one gap, 0 without one: what it adds to the bands' width.
   * Beside a piece, the piece's width plus its clearance (its far side has no band).
   */
  readonly centerW: number;
  /** Height the side columns should reach: a short centerpiece's (or piece's) own height, else 0. */
  readonly centerH: number;
  /** The most the bands may take up across and along; more is charged as overflow. */
  readonly maxW: number;
  readonly maxH: number;
  /** Height free above a short centerpiece: the tallest frame the row above can take. */
  readonly roomAbove: number;
  /** Beside a staying piece: the columns are on one side of it, and `wasteOf` is `besideWaste`. Left out elsewhere. */
  readonly beside?: Beside;
  /** What a sixteenth of the row above being too long or too short costs: the mean frame height plus a gap. */
  readonly rowH: number;
  /** Per frame, its twin (a frame of exactly the same size that belongs on the other side of a centerpiece), or -1. */
  readonly twin: readonly number[];
}

/** Tallest first, then widest, then input order: the order frames go onto shelves in. */
export function shelfOrder(sizes: readonly Size[]): (a: number, b: number) => number {
  return (a, b) => sizes[b]!.h - sizes[a]!.h || sizes[b]!.w - sizes[a]!.w || a - b;
}

// Scratch for `fit`: the open shelves' widths and heights. Reused, so the search makes no garbage here.
const shelfW: number[] = [];
const shelfH: number[] = [];

/** First fit of `ids` (already in shelf order) onto shelves. Appends the shelves to `into` when given. */
function fit(sizes: readonly Size[], ids: readonly number[], gap: number, q: number, into: Shelf[] | null): Measure {
  let width = 0;
  let used = 0;
  for (let i = 0; i < ids.length; i++) {
    const s = sizes[ids[i]!]!;
    if (s.w > width) width = s.w;
    used += (s.w + gap) * (s.h + gap);
  }
  const slack = SHELF_MATE_SLACK * gap;
  let count = 0;
  for (let i = 0; i < ids.length; i++) {
    const s = sizes[ids[i]!]!;
    let home = -1;
    for (let j = 0; j < count; j++) {
      if (ceilQ(shelfW[j]! + gap, q) + s.w <= width && shelfH[j]! - s.h <= slack) {
        home = j;
        break;
      }
    }
    if (home < 0) {
      shelfW[count] = s.w;
      shelfH[count] = s.h;
      if (into !== null) into.push({ ids: [ids[i]!], w: s.w, h: s.h });
      count++;
    } else {
      shelfW[home] = ceilQ(shelfW[home]! + gap, q) + s.w;
      if (into !== null) {
        into[home]!.ids.push(ids[i]!);
        into[home]!.w = shelfW[home]!;
      }
    }
  }
  let h = 0;
  for (let j = 0; j < count; j++) h = (j === 0 ? 0 : ceilQ(h + gap, q)) + shelfH[j]!;
  return { w: width, h, used };
}

export function shelve(sizes: readonly Size[], ids: readonly number[], gap: number, q: number): Band {
  const shelves: Shelf[] = [];
  return { shelves, ...fit(sizes, [...ids].sort(shelfOrder(sizes)), gap, q, shelves) };
}

/**
 * The empty area the bands leave, plus what the plan charges for lopsidedness. Lower is better.
 * `binOf` says which bin each frame is in; it is only read around a centerpiece.
 */
export function wasteOf(p: Problem, bands: readonly Measure[], binOf: readonly number[]): number {
  if (p.beside !== undefined) return besideWaste(p, p.beside, bands);
  const { gap } = p;
  let waste = 0;
  // The longest band, how many bands there are and their summed length: the shortfall comes from these.
  let long = p.centerH;
  let columns = p.centerH > 0 ? 1 : 0;
  let total = p.centerH;
  let across = p.centerW;
  let topBand: Measure | null = null;
  for (let b = 0; b < bands.length; b++) {
    const band = bands[b]!;
    if (p.bins[b] === 'top') {
      topBand = band;
      continue;
    }
    waste += SLACK_COST * ((band.w + gap) * (band.h + gap) - band.used);
    if (band.h > long) long = band.h;
    total += band.h;
    columns++;
    across += band.w + gap;
  }
  // A band that stops short costs its shortfall times the mean band width: a thin chimney is no cheaper than a wide one.
  const shortCost = p.centerW > 0 ? SIDE_SHORT_COST : 1;
  waste += (shortCost * (long * columns - total) * (across - p.centerW)) / Math.max(1, columns);
  if (p.centerW > 0) waste += lopsided(p, bands, binOf, long);
  if (topBand !== null) {
    // A row above is as long as everything under it, or failing that as long as the centerpiece.
    const off = Math.min(Math.abs(across - gap - topBand.h), Math.abs(p.centerW + gap - topBand.h));
    waste += SLACK_COST * ((topBand.w + gap) * (topBand.h + gap) - topBand.used) + TOP_SPAN_COST * off * p.rowH;
    waste += OVERFLOW_COST * Math.max(0, topBand.w - p.roomAbove, topBand.h - p.maxW);
  }
  return waste + OVERFLOW_COST * (Math.max(0, across - gap - p.maxW) + Math.max(0, long - p.maxH));
}

/**
 * Beside a piece (`Beside`): the same charges as around a centerpiece, against the shape's own
 * targets and with nothing to mirror. The columns should be as long as the piece plus its clearance
 * less a gap (under a row that runs over them) or plus its clearance and the row's height (beside
 * the row); the row as long as everything under it, or as the piece and its clearance less a gap.
 * `centerH` is the piece's height and `centerW` its width plus its clearance.
 */
export function besideWaste(p: Problem, shape: Beside, bands: readonly Measure[]): number {
  if (shape.capped === true) return cappedWaste(p, shape, bands);
  const { gap } = p;
  let topBand: Measure | null = null;
  for (let b = 0; b < bands.length; b++) if (p.bins[b] === 'top') topBand = bands[b]!;
  // Without a row (the piece is too tall for one) the columns are as long as the piece.
  const target = topBand === null ? p.centerH : p.centerH + shape.clearance + (shape.over ? -gap : topBand.w);
  let waste = 0;
  let long = target;
  let columns = 1;
  let total = target;
  let across = p.centerW;
  for (let b = 0; b < bands.length; b++) {
    const band = bands[b]!;
    if (p.bins[b] === 'top') continue;
    waste += SLACK_COST * ((band.w + gap) * (band.h + gap) - band.used);
    if (band.h > long) long = band.h;
    total += band.h;
    columns++;
    across += band.w + gap;
  }
  waste += (SIDE_SHORT_COST * (long * columns - total) * (across - p.centerW)) / columns;
  if (topBand !== null) {
    const length = shape.over ? across - gap : p.centerW - gap;
    waste += SLACK_COST * ((topBand.w + gap) * (topBand.h + gap) - topBand.used) + TOP_SPAN_COST * Math.abs(length - topBand.h) * p.rowH;
    waste += OVERFLOW_COST * Math.max(0, topBand.w - p.roomAbove, topBand.h - p.maxW);
  }
  return waste + OVERFLOW_COST * (Math.max(0, across - gap - p.maxW) + Math.max(0, long - p.maxH));
}

/**
 * The capped shape beside a piece (`Beside.capped`): columns no longer than the piece plus its clearance less a gap
 * (overflow past that costs as overflow does), equal in length; one or two rows above, each as long as the piece and the
 * columns together, their heights and the gaps between them within the room above the keep-out.
 */
function cappedWaste(p: Problem, shape: Beside, bands: readonly Measure[]): number {
  const { gap } = p;
  const cap = p.centerH + shape.clearance - gap;
  let waste = 0;
  let long = 0;
  let columns = 0;
  let total = 0;
  let across = p.centerW;
  let rowsHigh = -gap;
  for (let b = 0; b < bands.length; b++) {
    const band = bands[b]!;
    if (p.bins[b] === 'top') continue;
    waste += SLACK_COST * ((band.w + gap) * (band.h + gap) - band.used) + OVERFLOW_COST * Math.max(0, band.h - cap);
    if (band.h > long) long = band.h;
    total += band.h;
    columns++;
    across += band.w + gap;
  }
  waste += (SIDE_SHORT_COST * (long * columns - total) * (across - p.centerW)) / Math.max(1, columns);
  for (let b = 0; b < bands.length; b++) {
    if (p.bins[b] !== 'top') continue;
    const row = bands[b]!;
    rowsHigh += row.w + gap;
    waste += SLACK_COST * ((row.w + gap) * (row.h + gap) - row.used) + TOP_SPAN_COST * Math.abs(across - gap - row.h) * p.rowH;
    waste += OVERFLOW_COST * Math.max(0, row.h - p.maxW);
  }
  return waste + OVERFLOW_COST * (Math.max(0, rowsHigh - p.roomAbove) + Math.max(0, across - gap - p.maxW));
}

/** Around a centerpiece: what unequal sides cost. */
function lopsided(p: Problem, bands: readonly Measure[], binOf: readonly number[], long: number): number {
  const wl: number[] = [];
  const wr: number[] = [];
  let ml = 0;
  let mr = 0;
  for (let b = 0; b < bands.length; b++) {
    if (p.bins[b] === -1) {
      wl.push(bands[b]!.w);
      ml += bands[b]!.used;
    } else if (p.bins[b] === 1) {
      wr.push(bands[b]!.w);
      mr += bands[b]!.used;
    }
  }
  // Mirror: the columns of one side against the other's, widest with widest, and the frame area either side.
  wl.sort((a, b) => b - a);
  wr.sort((a, b) => b - a);
  let skew = 0;
  for (let i = 0; i < Math.max(wl.length, wr.length); i++) skew += Math.abs((wl[i] ?? 0) - (wr[i] ?? 0));
  let cost = SIDE_WIDTH_COST * skew * (long + p.gap) + SIDE_MASS_COST * Math.abs(ml - mr);
  // Twins on the same side: each such frame costs its own area.
  for (let id = 0; id < binOf.length; id++) {
    const t = p.twin[id]!;
    const role = p.bins[binOf[id]!];
    if (t >= 0 && role !== 'top' && role === p.bins[binOf[t]!]) cost += TWIN_COST * p.sizes[id]!.w * p.sizes[id]!.h;
  }
  return cost;
}

/**
 * Sorts the frames into the problem's bins. `order` is the frames by priority, largest first;
 * `budget.left` is counted down by one per trial move and the search stops when it runs out.
 * Returns the frames of each bin. Every bin gets at least one frame when there are enough.
 */
export function partition(p: Problem, order: readonly number[], budget: { left: number }): number[][] {
  const k = p.bins.length;
  const n = p.sizes.length;
  const sizesOf = (b: number): readonly Size[] => (p.bins[b] === 'top' ? p.flipped : p.sizes);
  // Each bin's frames are kept in shelf order, so a trial never has to sort.
  const rankIn = (sizes: readonly Size[]): number[] => {
    const rank = new Array<number>(n);
    sizes
      .map((_, i) => i)
      .sort(shelfOrder(sizes))
      .forEach((id, r) => (rank[id] = r));
    return rank;
  };
  const plain = rankIn(p.sizes);
  const flippedRank = p.bins.includes('top') ? rankIn(p.flipped) : plain;
  const rank = (b: number): number[] => (p.bins[b] === 'top' ? flippedRank : plain);
  const add = (list: readonly number[], b: number, x: number): number[] => {
    const r = rank(b);
    const next = list.slice();
    let i = next.length;
    while (i > 0 && r[next[i - 1]!]! > r[x]!) i--;
    next.splice(i, 0, x);
    return next;
  };
  const without = (list: readonly number[], x: number, y: number): number[] => list.filter((m) => m !== x && m !== y);

  const members: number[][] = Array.from({ length: k }, () => []);
  const binOf = new Array<number>(n).fill(0);
  const load = new Array<number>(k).fill(0);
  for (const id of order) {
    const s = p.sizes[id]!;
    let best = -1;
    for (let b = 0; b < k; b++) {
      if (p.bins[b] === 'top' && s.h > p.roomAbove) continue;
      if (best < 0 || load[b]! < load[best]!) best = b;
    }
    if (best < 0) best = 0;
    members[best] = add(members[best]!, best, id);
    binOf[id] = best;
    load[best]! += s.w * s.h;
  }
  const bands = members.map((ids, b) => fit(sizesOf(b), ids, p.gap, p.q, null));
  let cost = wasteOf(p, bands, binOf);

  /** Tries bins `a` and `b` with new members; keeps them if the cost drops. */
  const attempt = (a: number, nextA: number[], b: number, nextB: number[]): boolean => {
    budget.left--;
    const oldA = bands[a]!;
    const oldB = bands[b]!;
    bands[a] = fit(sizesOf(a), nextA, p.gap, p.q, null);
    bands[b] = fit(sizesOf(b), nextB, p.gap, p.q, null);
    for (const id of nextA) binOf[id] = a;
    for (const id of nextB) binOf[id] = b;
    const next = wasteOf(p, bands, binOf);
    if (next < cost) {
      cost = next;
      members[a] = nextA;
      members[b] = nextB;
      return true;
    }
    bands[a] = oldA;
    bands[b] = oldB;
    for (const id of members[a]!) binOf[id] = a;
    for (const id of members[b]!) binOf[id] = b;
    return false;
  };
  const sameSize = (x: number, y: number): boolean => p.sizes[x]!.w === p.sizes[y]!.w && p.sizes[x]!.h === p.sizes[y]!.h;
  // Moving two frames at once is what finds "two small ones beside a big one"; it costs the cube of a band's size.
  const pairs = n <= PAIR_MOVES_UNTIL;

  for (let pass = 0; pass < BAND_PASSES; pass++) {
    let improved = false;
    for (let a = 0; a < k; a++) {
      for (let b = 0; b < k; b++) {
        if (a === b) continue;
        // Move one frame from a to b, or two together.
        for (let i = 0; i < members[a]!.length; i++) {
          const from = members[a]!;
          if (from.length < 2) break;
          if (budget.left <= 0) return members;
          const x = from[i]!;
          if (attempt(a, without(from, x, x), b, add(members[b]!, b, x))) {
            improved = true;
            i--;
            continue;
          }
          for (let j = i + 1; pairs && j < from.length && from.length > 2; j++) {
            if (budget.left <= 0) return members;
            const y = from[j]!;
            if (attempt(a, without(from, x, y), b, add(add(members[b]!, b, x), b, y))) {
              improved = true;
              i--;
              break;
            }
          }
        }
        // Swap a frame of a with a frame of b, or two frames of a with one of b.
        for (let i = 0; i < members[a]!.length; i++) {
          for (let j = 0; j < members[b]!.length; j++) {
            if (budget.left <= 0) return members;
            const x = members[a]![i]!;
            const y = members[b]![j]!;
            if (b > a && !sameSize(x, y) && attempt(a, add(without(members[a]!, x, x), a, y), b, add(without(members[b]!, y, y), b, x))) {
              improved = true;
              continue;
            }
            for (let i2 = i + 1; pairs && i2 < members[a]!.length; i2++) {
              if (budget.left <= 0) return members;
              const x2 = members[a]![i2]!;
              if (attempt(a, add(without(members[a]!, x, x2), a, y), b, add(add(without(members[b]!, y, y), b, x), b, x2))) {
                improved = true;
                break;
              }
            }
          }
        }
      }
    }
    if (!improved) break;
  }
  return members;
}
