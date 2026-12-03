/**
 * How good a fill is, as seven terms in 0..1 and their weighted sum. Only + - * / in the terms (no sqrt
 * needed: distances are compared squared), so a score is the same on every machine.
 */
import { boundsOf, right, separation, top, type Box } from '../salon/box';
import { lines } from '../salon/shape';
import { GAPS_NEAR } from '../salon/tuning';
import {
  CEILING_SPAN,
  CENTRE_REACH,
  FILL_WEIGHTS,
  LOOK_GRID_WEIGHT,
  LOOSE_ALIKE,
  LOW_LARGE_SIDE,
  LOW_REACH,
  OFFERS_PLENTY,
  PREFERENCE_WEIGHTS,
  SIZE_BAND_LARGE_ABOVE,
  SIZE_BAND_SMALL_BELOW,
  STRETCH_MAX,
  TARGET_COVERAGE,
} from './tuning';
import type { FillLook, FillStyle, MenuSize, SizeBand, SizePreference } from './types';
import type { Rect } from '@salon/geometry';

export interface FillBox extends Box {
  readonly added: boolean;
  readonly sizeId: string | null;
  /** Extra gap, sixteenths, above and to the right (a mosaic's stretched gaps). */
  readonly stretch: number;
}

export interface FillContext {
  readonly space: Rect;
  /** `roomOf(space, keepOuts(obstacles)).capacity`. */
  readonly capacity: number;
  readonly anchorY: number;
  readonly gap: number;
  readonly quantum: number;
  readonly style: FillStyle;
  readonly preference: SizePreference;
  readonly budgetCents: number | null;
  readonly costCents: number;
  readonly menu: ReadonlyMap<string, MenuSize>;
}

/** Each 0..1, higher is better. */
export interface FillTerms {
  readonly coverage: number;
  readonly gapEven: number;
  readonly composition: number;
  readonly lines: number;
  readonly preference: number;
  readonly cost: number;
  readonly offers: number;
}

const TERMS: readonly (keyof FillTerms)[] = ['coverage', 'gapEven', 'composition', 'lines', 'preference', 'cost', 'offers'];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const area = (b: Box): number => b.w * b.h;
const sum = (vs: readonly number[]): number => vs.reduce((s, v) => s + v, 0);
const mean = (vs: readonly number[]): number => (vs.length === 0 ? 1 : sum(vs) / vs.length);

/** The largest frame by area; the first of equals. */
function largest(frames: readonly FillBox[]): FillBox | null {
  let best: FillBox | null = null;
  for (const f of frames) if (best === null || area(f) > area(best)) best = f;
  return best;
}

/** Squared distance between the centres of a and b, times 4 (centres doubled, so odd sizes stay whole). */
function centreDistance4(a: Box, b: Box): number {
  const dx = 2 * a.x + a.w - (2 * b.x + b.w);
  const dy = 2 * a.y + a.h - (2 * b.y + b.h);
  return dx * dx + dy * dy;
}

/**
 * The four parts of `composition`. `centre`: the largest frame's centre near the centerline. `graded`: the share of
 * frames with no larger frame further from the largest frame's centre. `low`: the share of area not in large frames
 * centred below the low line. `ceiling` (Salon only): the share of frames not jammed against the space top, counted
 * only for a cluster shorter than `CEILING_SPAN` of the space. Each 1 with no frames.
 */
export function compositionParts(
  frames: readonly FillBox[],
  ctx: FillContext,
): { readonly centre: number; readonly graded: number; readonly low: number; readonly ceiling: number } {
  const big = largest(frames);
  if (big === null) return { centre: 1, graded: 1, low: 1, ceiling: 1 };

  const centre = Math.max(0, 1 - Math.abs(big.y + big.h / 2 - ctx.anchorY) / CENTRE_REACH);

  const reach = frames.map((f) => centreDistance4(f, big));
  const gradedCount = frames.filter((f, i) => frames.every((g, j) => !(area(g) > area(f)) || reach[j]! <= reach[i]!)).length;
  const graded = gradedCount / frames.length;

  const lowLine = ctx.anchorY - LOW_REACH;
  const total = sum(frames.map(area));
  const lowArea = sum(frames.filter((f) => Math.max(f.w, f.h) >= LOW_LARGE_SIDE && f.y + f.h / 2 < lowLine).map(area));
  const low = total > 0 ? 1 - lowArea / total : 1;

  let ceiling = 1;
  if (ctx.style === 'salon') {
    const bb = boundsOf(frames)!;
    if (bb.h < CEILING_SPAN * ctx.space.h) {
      const ceilingLine = top(ctx.space) - ctx.gap;
      ceiling = 1 - frames.filter((f) => top(f) >= ceilingLine).length / frames.length;
    }
  }
  return { centre, graded, low, ceiling };
}

/** Mosaic: how little the added frames' gaps stretched. Salon: the share of facing pairs exactly at the gap. */
function gapEvenness(frames: readonly FillBox[], ctx: FillContext): number {
  if (ctx.style === 'mosaic') {
    const added = frames.filter((f) => f.added);
    return added.length === 0 ? 1 : clamp01(1 - mean(added.map((f) => f.stretch)) / STRETCH_MAX);
  }
  const near = GAPS_NEAR * ctx.gap;
  let pairs = 0;
  let even = 0;
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i]!;
    for (let j = i + 1; j < frames.length; j++) {
      const b = frames[j]!;
      const gx = Math.max(a.x - right(b), b.x - right(a));
      const gy = Math.max(a.y - top(b), b.y - top(a));
      // Facing: overlapping on one axis, apart on the other by at most `near`.
      const facing = (gy < 0 && gx >= 0 && gx <= near) || (gx < 0 && gy >= 0 && gy <= near);
      if (!facing) continue;
      pairs++;
      const s = separation(a, b);
      if (s >= ctx.gap && s <= ctx.gap + ctx.quantum) even++;
    }
  }
  return pairs === 0 ? 1 : even / pairs;
}

/** The band of an outer long side by the thresholds: what a size that carries no band of its own falls in. */
export function bandOfLongSide(longSide: number): SizeBand {
  if (longSide < SIZE_BAND_SMALL_BELOW) return 'small';
  if (longSide > SIZE_BAND_LARGE_ABOVE) return 'large';
  return 'medium';
}

const BANDS_BY_LONG_SIDE = new WeakMap<readonly MenuSize[], ReadonlyMap<number, SizeBand>>();

/**
 * The band each long side of `menu` counts in, for the builders that weigh a length rather than a size: the band most
 * of the sizes with that long side carry (`MenuSize.band`), a tie going to the thresholds' band. Long sides whose sizes
 * carry none are left out, and the map is empty when no size carries one, so the thresholds decide as before.
 */
export function menuBands(menu: readonly MenuSize[]): ReadonlyMap<number, SizeBand> {
  const known = BANDS_BY_LONG_SIDE.get(menu);
  if (known !== undefined) return known;
  const votes = new Map<number, Map<SizeBand, number>>();
  for (const m of menu) {
    if (m.band === undefined) continue;
    const long = Math.max(m.w, m.h);
    const tally = votes.get(long) ?? new Map<SizeBand, number>();
    tally.set(m.band, (tally.get(m.band) ?? 0) + 1);
    votes.set(long, tally);
  }
  const out = new Map<number, SizeBand>();
  for (const [long, tally] of votes) {
    const most = Math.max(...tally.values());
    const leaders = [...tally].filter(([, n]) => n === most).map(([b]) => b);
    out.set(long, leaders.length === 1 ? leaders[0]! : bandOfLongSide(long));
  }
  BANDS_BY_LONG_SIDE.set(menu, out);
  return out;
}

export function measureFill(frames: readonly FillBox[], ctx: FillContext): FillTerms {
  const covered = sum(frames.map(area));
  const target = TARGET_COVERAGE[ctx.style] * ctx.capacity;
  const coverage = target > 0 ? Math.min(1, covered / target) : 0;

  const parts = compositionParts(frames, ctx);
  const composition = (parts.centre + parts.graded + parts.low + parts.ceiling) / 4;

  const added = frames.filter((f) => f.added);
  const addedArea = sum(added.map(area));
  const weights = PREFERENCE_WEIGHTS[ctx.preference];
  const bandOf = (f: FillBox): SizeBand => (f.sizeId === null ? undefined : ctx.menu.get(f.sizeId)?.band) ?? bandOfLongSide(Math.max(f.w, f.h));
  const preference = addedArea > 0 ? sum(added.map((f) => area(f) * weights[bandOf(f)])) / addedArea : 1;

  const { budgetCents, costCents } = ctx;
  const cost = budgetCents === null ? 1 : budgetCents > 0 ? clamp01(1 - costCents / budgetCents) : costCents > 0 ? 0 : 1;

  const offers = mean(added.map((f) => {
    const size = f.sizeId === null ? undefined : ctx.menu.get(f.sizeId);
    return size === undefined ? 0 : Math.min(1, size.offers / OFFERS_PLENTY);
  }));

  return {
    coverage,
    gapEven: gapEvenness(frames, ctx),
    composition,
    lines: lines(frames, ctx.gap, ctx.quantum),
    preference,
    cost,
    offers,
  };
}

/** Σ FILL_WEIGHTS[style][k] × terms[k], over the terms in a fixed order. */
export function fillScore(terms: FillTerms, style: FillStyle): number {
  const weights = FILL_WEIGHTS[style];
  let score = 0;
  for (const k of TERMS) score += weights[k] * terms[k];
  return score;
}

/**
 * The pairs of neighbours among `frames` (side by side or one above the other, no more than two gaps apart), and how
 * many of them are twins in line: the same size the same way up (to within LOOSE_ALIKE, which the eye does not see),
 * on one row line or one column line.
 */
export function twinPairs(frames: readonly Box[], gap: number): { readonly pairs: number; readonly twins: number } {
  const like = (u: number, v: number): boolean => Math.abs(u - v) <= LOOSE_ALIKE;
  let pairs = 0;
  let twins = 0;
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i]!;
    for (let j = i + 1; j < frames.length; j++) {
      const b = frames[j]!;
      const gx = Math.max(a.x - right(b), b.x - right(a));
      const gy = Math.max(a.y - top(b), b.y - top(a));
      const beside = gy < 0 && gx >= 0 && gx <= 2 * gap;
      const stacked = gx < 0 && gy >= 0 && gy <= 2 * gap;
      if (!beside && !stacked) continue;
      pairs++;
      if (like(a.w, b.w) && like(a.h, b.h) && (beside ? like(a.y, b.y) : like(a.x, b.x))) twins++;
    }
  }
  return { pairs, twins };
}

/** How much of a grid a hang is, 0..1: the share of its pairs of neighbours that are twins in line (`twinPairs`). A table of one size scores 1; a hang where no frame sits beside its double scores 0. */
export function gridness(frames: readonly Box[], gap: number): number {
  const { pairs, twins } = twinPairs(frames, gap);
  return pairs === 0 ? 0 : twins / pairs;
}

/**
 * What a look adds to a candidate's score. 'grid' (or none) adds nothing. The looser looks take back what shared
 * lines earned and charge for `gridness`, so the pool leads with the hangs that read least like a table.
 */
export function lookScore(look: FillLook | undefined, terms: FillTerms, frames: readonly Box[], gap: number): number {
  if (look === undefined || look === 'grid') return 0;
  return -FILL_WEIGHTS.mosaic.lines * terms.lines - LOOK_GRID_WEIGHT[look] * gridness(frames, gap);
}
