/**
 * The looser looks, 'mixed' and 'organic': the mosaic's cells and exact closing, cut up differently.
 *
 * Everything still closes to exact lengths (`closeStack`, gaps stretched by at most STRETCH_MAX), so gaps stay even
 * however irregular the cuts are. What changes is what is cut, and how the pieces are picked:
 *
 *  - 'mixed': a panel is one stack of rows across its width, as in the grid, but the rows close the panel's height
 *    exactly, their heights differ, and a row's slots avoid the size just used and the sizes in the row below, so no
 *    column lines up from one row to the next. Panels do not share row lines.
 *  - 'organic': a panel is cut into sections side by side; a section into tiers one above the other; a tier into blocks
 *    side by side; a block into rows, or it is one large frame. Each cut is irregular and each piece cuts its own way,
 *    so a row line runs only the width of its block and a column line only the height of its tier: a large frame sits
 *    beside two short rows, and joints stagger like brickwork.
 *
 * Which lengths a piece may take is worked out bottom up, once per space: a width is a block's when rows of some
 * heights close it and those heights close the tier; a height is a tier's when blocks close the section at it; and so
 * on. Each is a `closable` table kept in the setup's memo, so a cut only ever picks lengths its pieces can close.
 *
 * Owned frames are hung first, as a group on the centerline in the largest clear part of the space that holds them,
 * and the panels are cut around them. When they fit nowhere like that, the space is filled as a grid.
 *
 * Two options change what is cut (both absent, a fill is as it always was):
 *
 *  - `maxRows: 1` under 'mixed': each panel that meets the centerline is one row of single frames side by side, their
 *    heights differing, each crossing the centerline (`tileLine`). With `rowSpan`, the space is first narrowed to a
 *    centred band that share of its width (unless the owned frames hang only across the whole of it). A row that finds
 *    no room adds nothing: the grid's stacked rows are no fallback for it.
 *  - `focal` under 'organic': one of the menu's largest sizes is hung first, at the space's centre on the centerline
 *    (`hangFocal`), and is then a fixed cell like an owned frame: the owned frames hang round it, the panels are cut
 *    round both. When the owned frames cannot hang beside it, there is no focal frame.
 *
 * The result is rows of cells, as the mosaic makes, so trimming to the caps, scoring and the pool are the mosaic's.
 */
import { rect, sx } from '@salon/geometry';
import { keepOuts, roomOf } from '../areas/room';
import { clearRegions } from '../regions';
import { createRng, type Rng } from '../rng';
import { clamp, floorQ, roundQ, type Box } from '../salon/box';
import type { Obstacle } from '../types';
import { closable, closeStack, layoutStack, stackTable } from './bands';
import { bandOfLongSide, twinPairs } from './score';
import { chain, memo, mosaicLayouts, narrowed, pickBy, preference, setup, slotWidths, spanOf, stackOptions, startFor, type Cell, type MosaicLayouts, type Row, type Setup } from './mosaic';
import {
  FILL_GENERATOR_SEED,
  FOCAL_REACH,
  LINE_SHORTEST,
  LINE_TRIES,
  LOOSE_ANCHOR_PULL,
  LOOSE_ALIKE,
  LOOSE_ANCHOR_SHARE,
  LOOSE_BARE,
  LOOSE_BLOCK_ASPECT,
  LOOSE_BLOCK_MAX,
  LOOSE_CANDIDATES,
  LOOSE_COLUMN_SHARE,
  LOOSE_RAGGED,
  LOOSE_REPEAT,
  LOOSE_REPEAT_NEAR,
  LOOSE_SECTION_MAX,
  LOOSE_SMALLEST,
  LOOSE_SMALLEST_GAPS,
  LOOSE_STACK_SHARE,
  LOOSE_STEP,
  LOOSE_STRETCH,
  LOOSE_TARGETS,
  LOOSE_THIN,
  LOOSE_OUTLINE_NEAR,
  LOOSE_THIN_OUTLINE,
  LOOSE_TIER_MAX,
  MOSAIC_SLOT_ASPECT,
  MOSAIC_TINY_BELOW,
} from './tuning';
import type { FillFrame, FillLook, FillRequest, FillSpace, MenuSize } from './types';

type LooseLook = Exclude<FillLook, 'grid'>;

/** One candidate's run: the space's setup, the look, and this candidate's random numbers. */
interface Run {
  readonly s: Setup;
  readonly look: LooseLook;
  readonly rng: Rng;
  /** The space's width and height on the grid: no table needs to reach further. */
  readonly limW: number;
  readonly limH: number;
  /** `maxRows: 1` under 'mixed': each panel is one row (`tileLine`). */
  readonly line: boolean;
}

type Picker = (options: readonly number[]) => number;

/** 1 at `target`; below it the square of the share reached (so of two short lengths the longer is clearly favoured), above it half at 40% over. */
const near = (v: number, target: number): number => (v <= target ? (v / target) ** 2 : 1 / (1 + ((v - target) / (0.4 * target)) ** 2));

/** The longest L <= max with a[L] = 1, or 0. */
function longestTo(a: Uint8Array, max: number): number {
  for (let L = Math.min(a.length - 1, max); L > 0; L--) if (a[L] === 1) return L;
  return 0;
}

/** The lengths a cut may take between `from` and `to`: every LOOSE_STEP, and the menu's own (`extra`). Ascending. */
function steps(from: number, to: number, extra: readonly number[]): number[] {
  const out = new Set<number>(extra.filter((v) => v >= from && v <= to));
  for (let v = Math.ceil(from / LOOSE_STEP) * LOOSE_STEP; v <= to; v += LOOSE_STEP) out.add(v);
  return [...out].sort((a, b) => a - b);
}

// ── What closes what ──────────────────────────────────────────────

/** The most a gap may stretch to close a cut, in this look. */
const stretchOf = (r: Run): number => LOOSE_STRETCH[r.look];

/** The widest a row may be: the space's width under mixed (a row runs across its panel), a section's under organic (a thin tier may be one row). */
const rowLimit = (r: Run): number => (r.look === 'mixed' ? r.limW : Math.min(r.limW, LOOSE_SECTION_MAX));

/** The widths a row `h` tall closes, as slots. */
const rowClosable = (r: Run, h: number): Uint8Array => memo(r.s, `lc${h}`, () => closable(slotWidths(r.s, h), r.s.gap, rowLimit(r), stretchOf(r)));

/** The heights of the rows that close a block `w` wide. */
const rowHeights = (r: Run, w: number): readonly number[] => memo(r.s, `lr${w}`, () => r.s.bandHeights.filter((h) => rowClosable(r, h)[w] === 1));

/** The heights a block `w` wide closes, as a stack of rows. */
const blockClosable = (r: Run, w: number): Uint8Array => memo(r.s, `lb${w}`, () => closable(rowHeights(r, w), r.s.gap, r.limH, stretchOf(r)));

/** The widths of the blocks that close a tier `t` tall: none much narrower than the tier is tall. */
const blockWidths = (r: Run, t: number): readonly number[] =>
  memo(r.s, `lB${t}`, () => {
    const all = memo(r.s, 'lB', () => steps(r.s.widths[0]!, Math.min(LOOSE_BLOCK_MAX, r.limW), r.s.widths));
    return all.filter((w) => w >= LOOSE_BLOCK_ASPECT * t && blockClosable(r, w)[t] === 1);
  });

/** The widths a tier `t` tall closes, as a row of blocks. */
const tierClosable = (r: Run, t: number): Uint8Array =>
  memo(r.s, `lt${t}`, () => closable(blockWidths(r, t), r.s.gap, Math.min(LOOSE_SECTION_MAX, r.limW), stretchOf(r)));

/** The heights of the tiers that close a section `w` wide. */
const tierHeights = (r: Run, w: number): readonly number[] =>
  memo(r.s, `lT${w}`, () => {
    const all = memo(r.s, 'lT', () => steps(r.s.bandHeights[0]!, Math.min(LOOSE_TIER_MAX, r.limH), r.s.bandHeights));
    return all.filter((t) => tierClosable(r, t)[w] === 1);
  });

/** The heights a section `w` wide closes, as a stack of tiers. */
const sectionClosable = (r: Run, w: number): Uint8Array => memo(r.s, `ls${w}`, () => closable(tierHeights(r, w), r.s.gap, r.limH, stretchOf(r)));

/** The widths of the sections that close a panel `h` tall. */
const sectionWidths = (r: Run, h: number): readonly number[] =>
  memo(r.s, `lS${h}`, () => {
    const all = memo(r.s, 'lS', () => steps(r.s.widths[0]!, Math.min(LOOSE_SECTION_MAX, r.limW), []));
    return all.filter((w) => sectionClosable(r, w)[h] === 1);
  });

/** The widths a panel `h` tall closes, as a row of sections. */
const panelClosable = (r: Run, h: number): Uint8Array => memo(r.s, `lp${h}`, () => closable(sectionWidths(r, h), r.s.gap, r.limW, stretchOf(r)));

/** How many grid steps short of a panel's own size its outline may be looked for. */
const FIT_TRIES = 8;
/** What a single row's height counts for in `outline` when frames of only one width hang at it, of two, and of more. */
const ONE_SIZE_ROW = [0.8, 0.9, 1] as const;
/** What a length two frames must share counts for in a thin panel's `outline`, against one a single frame spans. */
const SPLIT = 0.85;
/** How much each row height a mixed outline's width closes adds to what the outline counts for. */
const RICH_ROWS = 0.002;
/** How wide a panel may be, in section targets, and still be tiled as one section. */
const ONE_SECTION_TO = 1.25;
/** How far short of a panel's size (1") an organic outline that is one section may be and still be taken first. */
const ONE_SECTION_WITHIN = 16;

/**
 * The outlines a panel `maxW` x `maxH` may be tiled to, as `[w, h, w, h, ...]`: of the sizes it closes within FIT_TRIES
 * grid steps of its own, the largest first, then the others within LOOSE_OUTLINE_NEAR of it. Across a thin side (under LOOSE_THIN_OUTLINE) the menu's own lengths are offered too, and count whole (one
 * frame spans them) where any other loses a gap and SPLIT (two frames must share it): a strip a single row or column
 * of frames nearly fills takes that, not two of tiny frames that close it exactly (unless the row could only repeat one
 * size). Organic takes an outline that is one section when one comes within ONE_SECTION_WITHIN of the panel's size:
 * several narrow sections side by side read as columns.
 */
function outline(r: Run, maxW: number, maxH: number): readonly number[] {
  const { q, gap } = r.s;
  const thin = LOOSE_THIN_OUTLINE[r.s.req.options.sizePreference];
  return memo(r.s, `lo${maxW}:${maxH}`, (): readonly number[] => {
    const offered = (max: number, menu: readonly number[]): number[] =>
      [...Array.from({ length: FIT_TRIES }, (_, k) => floorQ(max, q) - k * q), ...(max < thin ? menu.filter((v) => v <= max && v >= SPLIT * (max - gap)) : [])].filter((v) => v > 0);
    const across = offered(maxW, r.s.widths);
    const up = offered(maxH, r.s.bandHeights);
    // A height frames of only one or two widths hang at makes a row of one size: it counts for less.
    const plain = (h: number): number => ONE_SIZE_ROW[Math.min(2, r.s.widths.filter((w) => r.s.orient.has(`${w}x${h}`)).length - 1)] ?? 1;
    const wide = (w: number): number => (maxW >= thin ? w : r.s.widths.includes(w) ? w : SPLIT * (w - gap));
    const tall = (h: number): number => (maxH >= thin ? h : r.s.bandHeights.includes(h) ? h * plain(h) : SPLIT * (h - gap));
    let best = [0, 0];
    let most = 0;
    const offers: (readonly [number, number, number])[] = [];
    const offer = (w: number, h: number, bonus = 1): void => {
      if (w <= 0 || h <= 0) return;
      const worth = wide(w) * tall(h) * bonus;
      offers.push([w, h, worth]);
      if (worth > most) [best, most] = [[w, h], worth];
    };
    // The best outline first, then every other within LOOSE_OUTLINE_NEAR of it, as [w, h, w, h, ...].
    const near = (): readonly number[] => {
      const seen = new Set<string>([`${best[0]}x${best[1]}`]);
      const others = offers
        .filter(([w, h, worth]) => worth >= LOOSE_OUTLINE_NEAR * most && !seen.has(`${w}x${h}`) && seen.add(`${w}x${h}`))
        .sort((a, b) => b[2] - a[2])
        .flatMap(([w, h]) => [w, h]);
      return [...best, ...others];
    };
    if (r.look === 'mixed') {
      // Of widths that cover as much (within a grid step or two), the one more row heights close: its rows have more to vary with.
      const choice = (w: number): number => rowHeights(r, w).length;
      for (const w of [...across].sort((a, b) => choice(b) - choice(a))) {
        const c = blockClosable(r, w);
        for (const h of up) if (c[h] === 1) offer(w, h, 1 + RICH_ROWS * choice(w));
        offer(w, longestTo(c, maxH), 1 + RICH_ROWS * choice(w));
      }
      return near();
    }
    // As one section: a narrow panel closes few heights, so the tallest each width closes is offered too.
    for (const w of across) if (w <= LOOSE_SECTION_MAX) offer(w, longestTo(sectionClosable(r, w), maxH));
    if (best[0]! >= maxW - ONE_SECTION_WITHIN && best[1]! >= maxH - ONE_SECTION_WITHIN) return near();
    for (const h of up) {
      const c = panelClosable(r, h);
      for (const w of across) if (c[w] === 1) offer(w, h);
      offer(longestTo(c, maxW), h);
    }
    return near();
  });
}

// ── Picking ───────────────────────────────────────────────────────

/** Whether two lengths read as the same: sizes a fraction of an inch apart are the same frame to the eye. */
const alike = (a: number, b: number): boolean => Math.abs(a - b) <= LOOSE_ALIKE;

/** A picker by `weight` that seldom repeats its last pick, or the one before, or a length like one in `avoid`. */
function varied(r: Run, weight: (v: number) => number, avoid: readonly number[] = []): Picker {
  let last = -Infinity;
  let before = -Infinity;
  return (options) => {
    const again = (v: number): number => (alike(v, last) ? LOOSE_REPEAT : alike(v, before) ? LOOSE_REPEAT_NEAR : 1) * (avoid.some((a) => alike(a, v)) ? LOOSE_REPEAT_NEAR : 1);
    const v = pickBy(options, (x) => weight(x) * again(x), r.rng);
    before = last;
    last = v;
    return v;
  };
}

/** The lengths a cut picks from, the name their table is kept under, and how far the table must reach. */
interface Lengths {
  readonly key: string;
  readonly set: readonly number[];
  readonly limit: number;
}

/** `from` without the lengths much shorter than one drawn by `weight`: a sliver beside a large piece reads as a ruler. */
function levelled(r: Run, from: Lengths, weight: (v: number) => number): Lengths {
  if (from.set.length === 0) return from;
  const lead = pickBy(from.set, weight, r.rng);
  return { key: `${from.key}>${lead}`, set: from.set.filter((v) => v >= MOSAIC_SLOT_ASPECT * lead), limit: from.limit };
}

/** How much `cells` repeat: one for each piece like the one before it, three more when that makes three in a run. */
function repeats(cells: readonly number[]): number {
  let n = 0;
  for (let k = 1; k < cells.length; k++) if (alike(cells[k]!, cells[k - 1]!)) n += k > 1 && alike(cells[k]!, cells[k - 2]!) ? 4 : 1;
  return n;
}

/** `cells` reordered so like pieces sit apart where they can: each next piece from the commonest kind left that differs from the last. Unchanged when nothing repeats. */
function spread(cells: readonly number[]): readonly number[] {
  if (repeats(cells) === 0) return cells;
  // Kinds: lengths that are alike, taken in ascending order.
  const kinds: number[][] = [];
  for (const c of [...cells].sort((a, b) => a - b)) {
    const kind = kinds[kinds.length - 1];
    if (kind !== undefined && alike(kind[0]!, c)) kind.push(c);
    else kinds.push([c]);
  }
  const out: number[] = [];
  let last: number[] | undefined;
  while (out.length < cells.length) {
    let next: number[] | undefined;
    for (const kind of kinds) if (kind.length > 0 && kind !== last && (next === undefined || kind.length > next.length)) next = kind;
    next ??= last!;
    out.push(next.pop()!);
    last = next;
  }
  return out;
}

const hasRun = (cells: readonly number[]): boolean => cells.some((c, k) => k > 1 && alike(c, cells[k - 1]!) && alike(c, cells[k - 2]!));

/** How many pieces of `cells` start where a piece of a like length starts in `other` (both laid from one edge at the gap). */
function aligned(cells: readonly number[], other: readonly number[], gap: number): number {
  const starts: number[] = [];
  let at = 0;
  for (const c of other) {
    starts.push(at);
    at += c + gap;
  }
  let n = 0;
  at = 0;
  for (const c of cells) {
    if (other.some((o, k) => alike(o, c) && alike(starts[k]!, at))) n++;
    at += c + gap;
  }
  return n;
}

/** How many times a cut is closed a grid step shorter when no draw sits on the grid at full length (the slack odd sizes need). */
const CLOSE_TRIES = 4;
/** What each longer closing length passed over costs a draw (its gaps stretch more), against one repeat. */
const STRETCH_COST = 0.15;

interface Cut {
  readonly cells: readonly number[];
  readonly at: readonly number[];
  readonly cost: number;
}

/**
 * Lengths of `from` closing `target` from `start`, on the grid: the pieces and where each starts. Drawn `draws` times,
 * each draw closing the next longest length that closes (so each has other pieces, its gaps stretched a little more),
 * and the draw with the lowest `cost` kept: `repeats`, plus what the caller charges (pieces smaller than it wants,
 * pieces in line with the row below). Equal pieces are set apart (`spread`), and `order` may rearrange them again
 * before they are laid. When no draw sits on the grid, the cut closes a grid step shorter (centred). Null when nothing
 * closes on the grid.
 */
function cut(
  r: Run,
  from: Lengths,
  start: number,
  target: number,
  picker: () => Picker,
  draws: number,
  extra?: (cells: readonly number[]) => number,
  order?: (cells: readonly number[]) => readonly number[],
): Cut | null {
  const { gap, q } = r.s;
  if (from.set.length === 0 || target > from.limit) return null;
  const table = memo(r.s, `lx${from.key}`, () => stackTable(from.set, gap, from.limit));
  let best: Cut | null = null;
  let least = Infinity;
  for (let k = 0; k < CLOSE_TRIES && target - k * q > 0 && best === null; k++) {
    const length = target - k * q;
    for (let d = 0; d < draws && least > d * STRETCH_COST; d++) {
      const st = closeStack(from.set, gap, length, stretchOf(r), picker(), table, d);
      if (st === null) break;
      const cells = order === undefined ? spread(st.cells) : order(spread(st.cells));
      const cost = d * STRETCH_COST + repeats(cells) + (extra === undefined ? 0 : extra(cells));
      if (cost >= least) continue;
      const at = layoutStack(cells, start + floorQ((k * q) / 2, q), length, gap, q);
      if (at.length > 0) [best, least] = [{ cells, at, cost }, cost];
    }
  }
  return best;
}

/** The cheaper of a cut from the `levelled` lengths and one from them all. */
function cutLevel(
  r: Run,
  from: Lengths,
  weight: (v: number) => number,
  start: number,
  target: number,
  picker: () => Picker,
  draws: number,
  extra?: (cells: readonly number[]) => number,
  order?: (cells: readonly number[]) => readonly number[],
): Cut | null {
  const level = cut(r, levelled(r, from, weight), start, target, picker, draws, extra, order);
  if (level !== null && level.cost < 1) return level;
  const any = cut(r, from, start, target, picker, draws, extra, order);
  return level === null || (any !== null && any.cost < level.cost) ? any : level;
}

/** How many lengths a piece's own cut should have to pick from before the piece counts in full: block widths for a tier, row heights for a block. */
const RICH_TIER = 12;
const RICH_BLOCK = 6;
const rich = (count: number, plenty: number): number => Math.min(1, (count + 1) / plenty);

/** What pieces shorter than `aim` cost a draw: nothing at `aim` or over, one each as they near nothing. */
const shortOf = (cells: readonly number[], aim: number): number => cells.reduce((n, c) => n + (1 - Math.min(1, c / aim)), 0);

/** `cells` (bottom to top from `y`) with the tallest moved to the place nearest the centerline. */
function tallestToAnchor(r: Run, cells: readonly number[], y: number): readonly number[] {
  if (cells.length < 2) return cells;
  const { at } = chain(cells, r.s.gap, r.s.q);
  let tallest = 0;
  let nearest = 0;
  cells.forEach((c, k) => {
    if (c > cells[tallest]!) tallest = k;
    if (Math.abs(y + at[k]! + c / 2 - r.s.anchorY) < Math.abs(y + at[nearest]! + cells[nearest]! / 2 - r.s.anchorY)) nearest = k;
  });
  const out = [...cells];
  [out[tallest], out[nearest]] = [out[nearest]!, out[tallest]!];
  return out;
}

// ── Tiling ────────────────────────────────────────────────────────

/** What a slot of a size the preference likes least costs a row's draw, and a row of such a height a block's, against one repeat. */
const SIZE_COST = 0.3;
const ROW_COST = 0.5;

const areaOf = (rows: readonly Row[]): number => rows.reduce((a, row) => a + row.cells.reduce((b, c) => b + c.w * c.h, 0), 0);

/**
 * The heights of the single frames `sw` wide a slot `sh` tall may hold: `sh` itself, and those up to LOOSE_RAGGED
 * shorter (hung centred in the slot), so a row need not repeat the one or two sizes of its exact height.
 */
const slotHeights = (r: Run, sw: number, sh: number): readonly number[] =>
  memo(r.s, `lh${sw}:${sh}`, () => r.s.heights.filter((h) => h <= sh && h >= sh - LOOSE_RAGGED && r.s.orient.has(`${sw}x${h}`)));

/** The widths of the slots of a row `h` tall: those that close it exactly (`slotWidths`), and those of the frames `slotHeights` adds. */
const rowWidths = (r: Run, h: number): readonly number[] =>
  memo(r.s, `lw${h}`, () => {
    const exact = slotWidths(r.s, h);
    const near = r.s.widths.filter((v) => v >= MOSAIC_SLOT_ASPECT * h && !exact.includes(v) && slotHeights(r, v, h).length > 0);
    return [...exact, ...near].sort((a, b) => a - b);
  });

/**
 * One slot `sw` x `sh`: a single frame (of the slot's height, or one of `slotHeights` unlike the last slot's, `last`),
 * or, LOOSE_STACK_SHARE of the time and whenever no single frame fits, a stack.
 */
function tileSlot(r: Run, x: number, y: number, sw: number, sh: number, sideways: number, k: number, last: number): Cell[] | null {
  const { s } = r;
  const singles = slotHeights(r, sw, sh);
  if (singles.length === 0 || r.rng.next() < LOOSE_STACK_SHARE[r.look]) {
    const stack: Lengths = { key: `k${sw}:${sh}`, set: stackOptions(s, sw, sh).filter((v) => v !== sh), limit: sh };
    const made = cut(r, stack, y, sh, () => varied(r, (v) => preference(s, Math.max(v, sw))), 2);
    if (made !== null) {
      return made.cells.map((ch, j) => {
        const upward = j + 1 < made.cells.length ? made.at[j + 1]! - made.at[j]! - ch - s.gap : 0;
        return { x, y: made.at[j]!, w: sw, h: ch, frame: null, size: s.orient.get(`${sw}x${ch}`)!, stretch: Math.max(sideways, upward), slot: k };
      });
    }
  }
  if (singles.length === 0) return null;
  const h = pickBy(singles, (v) => (alike(v, last) ? LOOSE_REPEAT_NEAR : 1) * (v / sh) ** 2, r.rng);
  return [{ x, y: y + floorQ((sh - h) / 2, s.q), w: sw, h, frame: null, size: s.orient.get(`${sw}x${h}`)!, stretch: sideways, slot: k }];
}

/**
 * One row `h` tall across `w` from `x`: slots that differ from their neighbours and from the row below (`below`: its
 * slot widths, left to right), upright next to lying down where the sizes allow. `strict`: no row with three slots of
 * one width running.
 */
function tileRow(r: Run, pi: number, x: number, y: number, w: number, h: number, below: readonly number[], strict: boolean): Row | null {
  const { s } = r;
  const widths: Lengths = { key: `w${h}`, set: rowWidths(r, h), limit: rowLimit(r) };
  // A slot in line with its double in the row below starts a column; a size the preference likes less costs a little.
  const extra = (cells: readonly number[]): number => aligned(cells, below, s.gap) + cells.reduce((n, v) => n + SIZE_COST * (1 - preference(s, Math.max(v, h))), 0);
  for (let attempt = 0; attempt < 2; attempt++) {
    let upright: boolean | null = null;
    const turn = (v: number): number => (upright === null || v === h || v < h !== upright ? 1 : 0.6);
    const picker = (): Picker => {
      upright = null;
      const pick = varied(r, (v) => preference(s, Math.max(v, h)) * turn(v), below);
      return (options) => {
        const v = pick(options);
        upright = v === h ? null : v < h;
        return v;
      };
    };
    const made = cut(r, widths, x, w, picker, 4, extra);
    if (made === null || (strict && hasRun(made.cells))) return null;
    const cells: Cell[] = [];
    let closed = true;
    for (let k = 0; k < made.cells.length && closed; k++) {
      const sw = made.cells[k]!;
      const sideways = k + 1 < made.cells.length ? made.at[k + 1]! - made.at[k]! - sw - s.gap : 0;
      const slot = tileSlot(r, made.at[k]!, y, sw, h, sideways, k, cells[cells.length - 1]?.h ?? -Infinity);
      if (slot === null) closed = false;
      else cells.push(...slot);
    }
    // As in the mosaic: never a row made only of tiny frames.
    if (closed && !cells.every((c) => Math.max(c.w, c.h) < MOSAIC_TINY_BELOW)) return { panel: pi, band: { y, h, forced: [] }, cells };
  }
  return null;
}

/**
 * Whether a piece `w` wide is tiled as a column one frame wide: always when it is too narrow for two slots, and
 * LOOSE_COLUMN_SHARE of the time while only two small frames would fit across it (under LOOSE_THIN).
 */
const isColumn = (r: Run, w: number): boolean => w < 2 * r.s.widths[0]! + r.s.gap || (w < LOOSE_THIN && r.rng.next() < LOOSE_COLUMN_SHARE);

/**
 * A column one frame wide, `w` x `t` at (x, y): single frames up to LOOSE_RAGGED narrower than the column, each centred
 * in it, closing its height. Frames of one exact width come in few heights, and a column of them repeats one size; the
 * narrower ones give it others. `beside`: the heights of the block to its left, bottom to top; a frame level with its
 * like there costs the draw. Null when they do not close it.
 */
function tileColumn(r: Run, pi: number, x: number, y: number, w: number, t: number, beside: readonly number[]): Row[] | null {
  const { s } = r;
  const widthsAt = (h: number): number[] => s.widths.filter((v) => v <= w && v >= w - LOOSE_RAGGED && s.orient.has(`${v}x${h}`));
  const heights: Lengths = { key: `c${w}`, set: memo(s, `lC${w}`, () => s.heights.filter((h) => widthsAt(h).length > 0)), limit: r.limH };
  const made = cut(
    r,
    heights,
    y,
    t,
    () => varied(r, (h) => (h > t ? 0 : preference(s, Math.max(h, w)))),
    5,
    (cells) => aligned(cells, beside, s.gap) + cells.reduce((n, h) => n + ROW_COST * (1 - preference(s, Math.max(h, w))), 0),
    (cells) => tallestToAnchor(r, cells, y),
  );
  if (made === null) return null;
  let last = -Infinity;
  return made.cells.map((h, k) => {
    const cw = pickBy(widthsAt(h), (v) => (alike(v, last) ? LOOSE_REPEAT_NEAR : 1) * (v / w) ** 2, r.rng);
    last = cw;
    const cx = x + floorQ((w - cw) / 2, s.q);
    return { panel: pi, band: { y: made.at[k]!, h, forced: [] }, cells: [{ x: cx, y: made.at[k]!, w: cw, h, frame: null, size: s.orient.get(`${cw}x${h}`)!, stretch: 0, slot: 0 }] };
  });
}

/**
 * A block `w` x `t` at (x, y): one frame when one fits (organic, LOOSE_ANCHOR_SHARE of the time), else a stack of rows
 * of differing heights, none much shorter than the tallest drawn, the tallest nearest the centerline; a height few
 * widths close counts for less, since its row would repeat one size. When a row will not close (or, on the first
 * draws, repeats one size three times running), the block is drawn again; the fullest draw is kept. A block one frame
 * wide is a column (`tileColumn`). `beside`: the row heights of the block to its left, bottom to top.
 */
function tileBlock(r: Run, pi: number, x: number, y: number, w: number, t: number, beside: readonly number[]): Row[] {
  const { s } = r;
  const single = s.orient.get(`${w}x${t}`);
  if (r.look === 'organic' && single !== undefined && Math.max(w, t) >= MOSAIC_TINY_BELOW && r.rng.next() < LOOSE_ANCHOR_SHARE) {
    return [{ panel: pi, band: { y, h: t, forced: [] }, cells: [{ x, y, w, h: t, frame: null, size: single, stretch: 0, slot: 0 }] }];
  }
  if (isColumn(r, w)) {
    const column = tileColumn(r, pi, x, y, w, t, beside);
    if (column !== null) return column;
  }
  const heights: Lengths = { key: `r${w}`, set: rowHeights(r, w), limit: r.limH };
  const choice = (h: number): number => memo(r.s, `lv${w}:${h}`, () => [Math.min(3, rowWidths(r, h).filter((v) => v <= w).length)])[0]!;
  const weight = (h: number): number => (h > t ? 0 : preference(s, h) * (1 + choice(h)));
  const picker = (): Picker => varied(r, weight);
  const order = (cells: readonly number[]): readonly number[] => tallestToAnchor(r, cells, y);
  // Fewer, taller rows of the sizes the preference likes, and no row line carried on from the block beside.
  const extra = (cells: readonly number[]): number => aligned(cells, beside, s.gap) + cells.reduce((n, h) => n + ROW_COST * (1 - preference(s, h)), 0);
  let best: Row[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    const made = cutLevel(r, heights, weight, y, t, picker, 3, extra, order);
    if (made === null) break;
    const rows: Row[] = [];
    let below: readonly number[] = [];
    for (let k = 0; k < made.cells.length; k++) {
      const row = tileRow(r, pi, x, made.at[k]!, w, made.cells[k]!, below, attempt < 3);
      if (row === null) continue;
      rows.push(row);
      below = [...new Map(row.cells.map((c) => [c.slot, c.w])).values()];
    }
    if (rows.length === made.cells.length) return rows;
    if (areaOf(rows) > areaOf(best)) best = rows;
  }
  return best;
}

/** How many times an organic tier is drawn and tiled. */
const TIER_DRAWS = 3;
/** What a tier's draw is worth: each pair of twins in line costs TWIN_COST; all of `area` covered earns COVER_WORTH, and all of that in sizes the preference likes best SIZE_WORTH more. */
const TWIN_COST = 1.5;
const COVER_WORTH = 20;
const SIZE_WORTH = 4;

function worthOf(r: Run, rows: readonly Row[], area: number): number {
  const cells = rows.flatMap((row) => row.cells);
  const covered = cells.reduce((a, c) => a + c.w * c.h, 0);
  const liked = cells.reduce((a, c) => a + c.w * c.h * preference(r.s, Math.max(c.w, c.h)), 0);
  return (COVER_WORTH * covered + SIZE_WORTH * liked) / area - TWIN_COST * twinPairs(cells, r.s.gap).twins;
}

/**
 * An organic section `w` x `h` at (x, y): tiers of differing heights, each a row of blocks of differing widths. A tier's
 * blocks avoid the widths of the tier below where they would start in line with them, and a block's rows the heights of
 * the block to its left, so neither a column nor a row line carries through.
 */
function tileSection(r: Run, pi: number, x: number, y: number, w: number, h: number): Row[] {
  const { s } = r;
  if (isColumn(r, w)) {
    const column = tileColumn(r, pi, x, y, w, h, []);
    if (column !== null) return column;
  }
  const aim = LOOSE_TARGETS[s.req.options.sizePreference];
  const heights: Lengths = { key: `T${w}`, set: tierHeights(r, w), limit: r.limH };
  // A height few block widths close leaves its tier little choice (columns of one small size): it counts for less. In a
  // thin section (one block wide) a height one frame spans it at is an anchor, and counts as on target.
  const thin = w < LOOSE_THIN_OUTLINE[s.req.options.sizePreference];
  const tall = (t: number): number =>
    t > h ? 0 : thin && s.orient.has(`${w}x${t}`) ? LOOSE_ANCHOR_PULL : near(t, aim.tier) * rich(blockWidths(r, t).length, RICH_TIER);
  const picker = (): Picker => varied(r, tall);
  const order = (cells: readonly number[]): readonly number[] => tallestToAnchor(r, cells, y);
  const short = (cells: readonly number[]): number => shortOf(cells, aim.tier);
  const tiers = cutLevel(r, heights, tall, y, h, picker, 5, short, order);
  if (tiers === null) return [];
  const out: Row[] = [];
  let below: readonly number[] = [];
  tiers.cells.forEach((t, k) => {
    const widths: Lengths = { key: `B${t}`, set: blockWidths(r, t), limit: Math.min(LOOSE_SECTION_MAX, r.limW) };
    // A width one frame can fill is favoured, so a tier has an anchor or two with smaller frames round them.
    const wide = (v: number): number => (v > w ? 0 : near(v, aim.block) * (s.orient.has(`${v}x${t}`) ? LOOSE_ANCHOR_PULL : rich(rowHeights(r, v).length, RICH_BLOCK)));
    const under = below;
    const cost = (cells: readonly number[]): number => shortOf(cells, aim.block) + aligned(cells, under, s.gap);
    // What a cut is worth shows only once its blocks are tiled, so the tier is drawn TIER_DRAWS times and the best kept.
    let best: { readonly rows: Row[]; readonly widths: readonly number[]; readonly worth: number } | null = null;
    // A thin tier may also be one row of slots, which has more sizes to vary with than blocks one frame wide.
    const row = t < LOOSE_THIN && w <= rowLimit(r) ? tileRow(r, pi, x, tiers.at[k]!, w, t, under, true) : null;
    if (row !== null) best = { rows: [row], widths: [...new Map(row.cells.map((c) => [c.slot, c.w])).values()], worth: worthOf(r, [row], w * t) };
    for (let draw = 0; draw < TIER_DRAWS; draw++) {
      const blocks = cutLevel(r, widths, wide, x, w, () => varied(r, wide, under), 4, cost);
      if (blocks === null) break;
      const rows: Row[] = [];
      let beside: readonly number[] = [];
      blocks.cells.forEach((bw, j) => {
        const made = tileBlock(r, pi, blocks.at[j]!, tiers.at[k]!, bw, t, beside);
        rows.push(...made);
        beside = made.map((row) => row.band.h);
      });
      const worth = worthOf(r, rows, w * t);
      if (best === null || worth > best.worth) best = { rows, widths: blocks.cells, worth };
    }
    if (best === null) return;
    below = best.widths;
    out.push(...best.rows);
  });
  return out;
}

// ── One row ───────────────────────────────────────────────────────

/** The heights a frame `w` wide may have in a single row `h` tall: `h`, down to LINE_SHORTEST of it. */
const lineHeights = (r: Run, w: number, h: number): readonly number[] =>
  memo(r.s, `l1h${w}:${h}`, () => r.s.heights.filter((v) => v <= h && v >= LINE_SHORTEST * h && r.s.orient.has(`${w}x${v}`)));

/** The widths of the frames a single row `h` tall may hold. */
const lineWidths = (r: Run, h: number): readonly number[] => memo(r.s, `l1w${h}`, () => r.s.widths.filter((w) => lineHeights(r, w, h).length > 0));

/** The widths a single row `h` tall closes. */
const lineClosable = (r: Run, h: number): Uint8Array => memo(r.s, `l1c${h}`, () => closable(lineWidths(r, h), r.s.gap, r.limW, stretchOf(r)));

/**
 * Panel `pi` as a single row (`maxRows: 1`): its height drawn as a block's rows are (weighed by the size preference and
 * how many widths it closes), and by how much of the panel's width it closes; the row centred across the panel (or
 * against a kept piece), on the centerline as far as the panel allows. Each slot is one frame, of the row's height or
 * shorter (down to LINE_SHORTEST of it), unlike the one before, hung to cross the centerline: frames of differing
 * heights in one line, none above another. Empty when no height closes.
 */
function tileLine(r: Run, pi: number): Row[] {
  const { s } = r;
  const p = s.panels[pi]!;
  const { maxW, ylo, yhi } = spanOf(s.q, p);
  const closes = (h: number): number => memo(s, `l1o${h}:${maxW}`, () => [longestTo(lineClosable(r, h), maxW)])[0]!;
  const choice = (h: number): number => Math.min(3, lineWidths(r, h).filter((v) => v <= maxW).length);
  const weight = (h: number): number => preference(s, h) * (1 + choice(h)) * (closes(h) / maxW) ** 2;
  let heights = s.bandHeights.filter((h) => h <= yhi - ylo && closes(h) > 0);
  for (let attempt = 0; attempt < LINE_TRIES && heights.length > 0; attempt++) {
    const h = pickBy(heights, weight, r.rng);
    heights = heights.filter((v) => v !== h);
    const w = closes(h);
    const x = startFor(s, p, w);
    const y = clamp(roundQ(s.anchorY - h / 2, s.q), ylo, floorQ(yhi - h, s.q));
    const widths: Lengths = { key: `L${h}`, set: lineWidths(r, h), limit: r.limW };
    const extra = (cells: readonly number[]): number => cells.reduce((n, v) => n + SIZE_COST * (1 - preference(s, Math.max(v, h))), 0);
    const made = cut(r, widths, x, w, () => varied(r, (v) => preference(s, Math.max(v, h))), 4, extra);
    if (made === null) continue;
    let last = -Infinity;
    const cells = made.cells.map((sw, k): Cell => {
      const ch = pickBy(lineHeights(r, sw, h), (v) => (alike(v, last) ? LOOSE_REPEAT : 1) * preference(s, Math.max(sw, v)), r.rng);
      last = ch;
      const sideways = k + 1 < made.cells.length ? made.at[k + 1]! - made.at[k]! - sw - s.gap : 0;
      const cy = clamp(roundQ(s.anchorY - ch / 2, s.q), y, floorQ(y + h - ch, s.q));
      return { x: made.at[k]!, y: cy, w: sw, h: ch, frame: null, size: s.orient.get(`${sw}x${ch}`)!, stretch: sideways, slot: k };
    });
    // As in the mosaic: never a row made only of tiny frames.
    if (cells.every((c) => Math.max(c.w, c.h) < MOSAIC_TINY_BELOW)) continue;
    return [{ panel: pi, band: { y, h, forced: [] }, cells }];
  }
  return [];
}

/** Panel `pi`, tiled to its outline: centred across it (or against a kept piece), and on the centerline as far as it allows. */
function tileOutline(r: Run, pi: number): Row[] {
  const { s } = r;
  if (r.line) return tileLine(r, pi);
  const p = s.panels[pi]!;
  const { maxW, ylo, yhi } = spanOf(s.q, p);
  // Each candidate takes one of the outlines nearly as good as the best, so Shuffle's fills differ in their shape, not only in a row or two.
  const outlines = outline(r, maxW, yhi - ylo);
  const k = r.rng.int(Math.max(1, outlines.length / 2));
  const w = outlines[2 * k] ?? 0;
  const h = outlines[2 * k + 1] ?? 0;
  if (w === 0 || h === 0) return [];
  const x = startFor(s, p, w);
  const y = clamp(roundQ(s.anchorY - h / 2, s.q), ylo, floorQ(yhi - h, s.q));
  if (r.look === 'mixed') return tileBlock(r, pi, x, y, w, h, []);
  const widths: Lengths = { key: `S${h}`, set: sectionWidths(r, h), limit: r.limW };
  const aim = LOOSE_TARGETS[s.req.options.sizePreference].section;
  // A panel about a section wide, or narrower, is one section when one closes it.
  if (w <= ONE_SECTION_TO * aim && w <= LOOSE_SECTION_MAX && sectionClosable(r, w)[h] === 1) return tileSection(r, pi, x, y, w, h);
  const wide = (v: number): number => (v > w ? 0 : near(v, aim));
  const small = (cells: readonly number[]): number => shortOf(cells, aim);
  const sections = cutLevel(r, widths, wide, x, w, () => varied(r, wide), 3, small);
  return sections === null ? [] : sections.cells.flatMap((sw, k) => tileSection(r, pi, sections.at[k]!, y, sw, h));
}

/**
 * Panel `pi`'s rows. The run leaves out the menu's smallest sizes (LOOSE_SMALLEST, LOOSE_SMALLEST_GAPS), which otherwise fill every awkward
 * corner; a panel that stays bare without them (a strip above a door only they fit) is tiled again with `all` of them.
 * A single row (`r.line`) is bare only when it is not there: one row never covers much of its panel.
 */
function tilePanel(r: Run, pi: number, all: Setup): Row[] {
  const rows = tileOutline(r, pi);
  const p = r.s.panels[pi]!;
  if (all === r.s || (r.line ? rows.length > 0 : areaOf(rows) >= LOOSE_BARE * p.w * p.h)) return rows;
  const again = tileOutline({ ...r, s: all }, pi);
  return areaOf(again) > areaOf(rows) ? again : rows;
}

// ── Owned frames ──────────────────────────────────────────────────

/**
 * Where the owned frames hang: in rows (largest first, wrapped at the region's width), the rows centred on each other
 * and the group on the centerline, in the largest clear region that holds it. Null when none does.
 */
function hangOwned(space: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[]): Cell[] | null {
  if (frames.length === 0) return [];
  const gap = req.options.gap;
  const q = req.options.quantum ?? 2;
  const sorted = [...frames].sort((a, b) => b.w * b.h - a.w * a.h);
  for (const region of clearRegions(space.rect, obstacles)) {
    const { xlo, maxW, ylo, yhi } = spanOf(q, region);
    const rows: FillFrame[][] = [];
    for (const f of sorted) {
      const row = rows[rows.length - 1];
      if (row !== undefined && chain([...row, f].map((x) => x.w), gap, q).total <= maxW) row.push(f);
      else rows.push([f]);
    }
    const widths = rows.map((row) => chain(row.map((f) => f.w), gap, q).total);
    const tall = chain(rows.map((row) => Math.max(...row.map((f) => f.h))), gap, q);
    const wide = Math.max(...widths);
    if (wide > maxW || tall.total > yhi - ylo) continue;
    const x0 = xlo + floorQ((maxW - wide) / 2, q);
    const y0 = clamp(roundQ(req.options.anchorY - tall.total / 2, q), ylo, floorQ(yhi - tall.total, q));
    return rows.flatMap((row, k) => {
      const rowH = Math.max(...row.map((f) => f.h));
      const xs = chain(row.map((f) => f.w), gap, q).at;
      const rx = x0 + floorQ((wide - widths[k]!) / 2, q);
      // The first row is the top one.
      const ry = y0 + tall.total - tall.at[k]! - rowH;
      return row.map((f, j): Cell => ({ x: rx + xs[j]!, y: ry + floorQ((rowH - f.h) / 2, q), w: f.w, h: f.h, frame: f, size: null, stretch: 0, slot: j }));
    });
  }
  return null;
}

const boundsOfCells = (cells: readonly Cell[]): Box => {
  const x = Math.min(...cells.map((c) => c.x));
  const y = Math.min(...cells.map((c) => c.y));
  return { x, y, w: Math.max(...cells.map((c) => c.x + c.w)) - x, h: Math.max(...cells.map((c) => c.y + c.h)) - y };
};

// ── Focal frame ───────────────────────────────────────────────────

/**
 * The focal frame (`focal`): of the menu's sizes, either way up where they may turn, the first that hangs centred on
 * the space and the centerline, its centre within FOCAL_REACH of both, in a clear region: the large-band sizes first,
 * then the rest, each set largest first (by area; of equals, menu order, upright first). Null when none does.
 */
function hangFocal(space: FillSpace, req: FillRequest, obstacles: readonly Obstacle[]): Cell | null {
  const q = req.options.quantum ?? 2;
  const cx = space.rect.x + space.rect.w / 2;
  const cy = req.options.anchorY;
  const large = (m: MenuSize): boolean => (m.band ?? bandOfLongSide(Math.max(m.w, m.h))) === 'large';
  const ways = req.menu
    .flatMap((m) => (m.turnable && m.w !== m.h ? [{ m, w: m.w, h: m.h }, { m, w: m.h, h: m.w }] : [{ m, w: m.w, h: m.h }]))
    .map((way, k) => ({ ...way, k }))
    .sort((a, b) => Number(large(b.m)) - Number(large(a.m)) || b.w * b.h - a.w * a.h || a.k - b.k);
  const regions = clearRegions(space.rect, obstacles);
  for (const { m, w, h } of ways) {
    for (const region of regions) {
      const { xlo, maxW, ylo, yhi } = spanOf(q, region);
      if (w > maxW || h > yhi - ylo) continue;
      const x = clamp(roundQ(cx - w / 2, q), xlo, floorQ(xlo + maxW - w, q));
      const y = clamp(roundQ(cy - h / 2, q), ylo, floorQ(yhi - h, q));
      if (Math.abs(x + w / 2 - cx) <= FOCAL_REACH && Math.abs(y + h / 2 - cy) <= FOCAL_REACH) return { x, y, w, h, frame: null, size: m, stretch: 0, slot: 0 };
    }
  }
  return null;
}

// ── A space ───────────────────────────────────────────────────────

/** A piece of wall the tiling keeps clear of, `gap` round it: an owned frame or the focal frame. */
const kept = (id: string, c: Cell, gap: number): Obstacle => ({ id, rect: rect(c.x, c.y, c.w, c.h), clearance: sx(gap), role: 'piece' });

/**
 * The fills of `space` tiled within `area` (the space itself, or under `rowSpan` a centred band of it). Null when the
 * owned frames cannot hang in `area` as one group, or (outside `line` and `focal`) nothing is tiled: the caller then
 * tries the whole space, or the grid.
 */
function tileSpace(space: FillSpace, area: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[], look: LooseLook, line: boolean): MosaicLayouts | null {
  const gap = sx(req.options.gap);
  let focal = look === 'organic' && req.options.focal === true ? hangFocal(area, req, obstacles) : null;
  const fixed = (): Obstacle[] => (focal === null ? [...obstacles] : [...obstacles, kept('focal', focal, gap)]);
  let owned = hangOwned(area, frames, req, fixed());
  if (owned === null && focal !== null) {
    // The owned frames come first: without room for them beside it, there is no focal frame.
    focal = null;
    owned = hangOwned(area, frames, req, obstacles);
  }
  if (owned === null) return null;
  const around: Obstacle[] = [...fixed(), ...owned.map((c) => kept(`owned:${c.frame!.id}`, c, gap))];
  const made = setup(area, [], req, around);
  if ('unplaced' in made) return null;
  // The owned group is a row of its own, in a panel of its own (its outline), so it is never trimmed or moved; the focal frame too.
  const tiled = made.panels.length;
  const all: Setup = {
    ...made,
    space,
    frames,
    panels: [...made.panels, ...(owned.length > 0 ? [boundsOfCells(owned)] : []), ...(focal !== null ? [boundsOfCells([focal])] : [])],
    capacity: roomOf(space.rect, keepOuts(obstacles)).capacity,
  };
  // A frame much smaller than the gap round it looks lost, so a wide gap leaves out more of the small sizes.
  const least = Math.max(LOOSE_SMALLEST[req.options.sizePreference], LOOSE_SMALLEST_GAPS * gap);
  const s = narrowed(all, (m) => Math.max(m.w, m.h) >= least);
  const fixedRows: Row[] = [];
  if (owned.length > 0) fixedRows.push({ panel: tiled, band: { y: all.panels[tiled]!.y, h: all.panels[tiled]!.h, forced: frames }, cells: owned });
  if (focal !== null) fixedRows.push({ panel: all.panels.length - 1, band: { y: focal.y, h: focal.h, forced: [] }, cells: [focal] });
  // A single row is one line along the centerline: the panels that meet it, else the one nearest it.
  const reach = (pi: number): number => {
    const { ylo, yhi } = spanOf(s.q, s.panels[pi]!);
    return Math.max(0, ylo - s.anchorY, s.anchorY - yhi);
  };
  const panels = Array.from({ length: tiled }, (_, pi) => pi);
  const meeting = panels.filter((pi) => reach(pi) === 0);
  const nearest = panels.reduce<number[]>((best, pi) => (best.length === 0 || reach(pi) < reach(best[0]!) ? [pi] : best), []);
  const toTile = !line ? panels : meeting.length > 0 ? meeting : nearest;
  const { maxW, ylo, yhi } = spanOf(s.q, space.rect);
  const rows: Row[][] = [];
  for (let i = 0; i < LOOSE_CANDIDATES && tiled > 0; i++) {
    const run: Run = { s, look, rng: createRng(FILL_GENERATOR_SEED + i), limW: maxW, limH: yhi - ylo, line };
    const tiles: Row[] = [];
    for (const pi of toTile) tiles.push(...tilePanel(run, pi, all));
    if (tiles.length > 0) rows.push([...fixedRows, ...tiles]);
  }
  if (rows.length > 0) return { setup: all, rows };
  // Nothing tiled: the focal frame (and owned frames) alone; a single row adds nothing rather than the grid's rows.
  if (focal !== null) return { setup: all, rows: [fixedRows] };
  if (line) return { setup: all, rows: fixedRows.length > 0 ? [fixedRows] : [] };
  return null;
}

/**
 * LOOSE_CANDIDATES fills of one space in the look, untrimmed, as the mosaic's layouts (so `mosaicPool` trims and scores
 * them). A space whose owned frames cannot hang as one group, or that takes nothing this way, is filled as a grid.
 * `maxRows: 1` is read only under 'mixed' (with `rowSpan`, tried first in the centred band), `focal` only under 'organic'.
 */
export function looseLayouts(space: FillSpace, frames: readonly FillFrame[], req: FillRequest, obstacles: readonly Obstacle[], look: LooseLook): MosaicLayouts | { readonly unplaced: string } {
  const line = look === 'mixed' && req.options.maxRows === 1;
  const span = line ? req.options.rowSpan : undefined;
  if (span !== undefined && span < 1) {
    const w = Math.max(1, Math.floor(span * space.rect.w));
    const band: FillSpace = { id: space.id, rect: rect(space.rect.x + Math.floor((space.rect.w - w) / 2), space.rect.y, w, space.rect.h) };
    const within = tileSpace(space, band, frames, req, obstacles, look, line);
    if (within !== null) return within;
  }
  return tileSpace(space, space, frames, req, obstacles, look, line) ?? mosaicLayouts(space, frames, req, obstacles);
}
