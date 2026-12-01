/**
 * Variants: the K different ways one call tries to pack the same frames.
 *
 * A variant is everything the greedy packer needs besides the wall: the order
 * the pieces go down in, how small frames are blocked, the target box, the
 * distance norm and where the first piece starts. Variant i always has the
 * same settings for the same frames and wall: the random sequence is seeded
 * with a constant, never with the caller's seed, and the settings are taken in
 * turn from short lists. The first n variants of a longer run are the same as
 * a run of n, which the fit search relies on.
 *
 *  - order: area descending, each area scaled by 1 ± 35%. In a region plan the
 *    largest piece always goes first, so it lands in the middle;
 *  - blocking of small frames: rows, columns, rows, none, in turn;
 *  - target: see targets.ts. Region plans cycle through five proportions and
 *    three fill ratios. Around a centerpiece the side-column width cycles: the
 *    widest frame; beside a short obstacle with room above it (a TV) also
 *    widest + gap + narrowest; beside a tall one (a door) also two columns;
 *  - norm: 4, 2 or 8, drawn at random;
 *  - edge and low start: alternate by index.
 *
 * How many variants run is a rule on the frame count only, never on the clock:
 * 48 for up to 12 frames, then 576 / count, at least 6. One variant costs
 * roughly the square of the count, so the total grows about linearly.
 *
 * `fallbackVariants` are the last resort when no variant places every frame:
 * the whole zone as the target, then plain bottom-left packing in three orders.
 */
import type { LayoutItem } from '../types';
import { createRng, type Rng } from '../rng';
import { toPieces, type Pairing, type Piece } from './blocks';
import type { Box } from './box';
import type { Env, Plan } from './plan';
import { centerTargets, haloArea, regionTarget } from './targets';
import {
  ASPECT_JITTER,
  DISTANCE_NORMS,
  LOW_START_EVERY,
  ORDER_JITTER,
  TARGET_ASPECTS,
  TARGET_FILLS,
  VARIANT_SEED,
  VARIANT_WORK,
  VARIANTS_FULL_UNTIL,
  VARIANTS_MAX,
  VARIANTS_MIN,
} from './tuning';

export interface Variant {
  readonly order: readonly Piece[];
  /** The target box; around a centerpiece, the side box first and then the band above. */
  readonly targets: readonly Box[];
  /** Exponent of the distance norm, a power of two: larger grows a boxier cluster. */
  readonly norm: number;
  /** Last-resort packing: lowest, then leftmost. Ignores the target and skips the clean-up passes. */
  readonly bottomLeft: boolean;
  /** Which edge of the target the first piece starts from when it cannot usefully be centered. */
  readonly edge: -1 | 1;
  /** Start the first piece on the target's bottom edge instead of at its mid-height. */
  readonly low: boolean;
}

const PAIRINGS: readonly Pairing[] = ['row', 'column', 'row', 'none'];

/** How many variants to run for `n` frames. Depends on nothing else. */
export function variantCount(n: number): number {
  return n <= VARIANTS_FULL_UNTIL ? VARIANTS_MAX : Math.max(VARIANTS_MIN, Math.floor(VARIANT_WORK / n));
}

const areaOf = (p: { readonly w: number; readonly h: number }): number => p.w * p.h;

/** Largest area first after scaling each area by 1 ± `jitter`; ties keep input order. */
export function jitteredOrder(rng: Rng, pieces: readonly Piece[], jitter: number, largestFirst: boolean): Piece[] {
  const keyed = pieces.map((piece, i) => ({ piece, i, key: areaOf(piece) * (1 + jitter * (rng.next() * 2 - 1)) }));
  const largest = keyed.reduce<(typeof keyed)[number] | null>(
    (best, k) => (best === null || areaOf(k.piece) > areaOf(best.piece) ? k : best),
    null,
  );
  keyed.sort((a, b) => {
    if (largestFirst && a === largest) return -1;
    if (largestFirst && b === largest) return 1;
    return b.key - a.key || a.i - b.i;
  });
  return keyed.map((k) => k.piece);
}

/** Side-column widths to try around a centerpiece. */
function sideWidths(env: Env, plan: Plan, items: readonly LayoutItem[]): number[] {
  const c = plan.center;
  if (c === null) return [0];
  const widths = [...new Set(items.map((it) => it.w))].sort((a, b) => b - a);
  const widest = widths[0]!;
  const roomAbove = env.zone.y + env.zone.h - (c.box.y + c.box.h + c.clearance);
  const shortest = items.reduce((m, it) => Math.min(m, it.h), Infinity);
  const short = c.box.h < env.zone.h / 2 && roomAbove >= shortest;
  return short
    ? [...new Set([widest, widest + env.gap + widths[widths.length - 1]!])]
    : [...new Set([widest, widest + env.gap + widths[Math.min(2, widths.length - 1)]!, 2 * widest + env.gap])];
}

/** The first `k` variants for these frames on this wall. `items` must not be empty. */
export function makeVariants(env: Env, plan: Plan, items: readonly LayoutItem[], k: number): Variant[] {
  const rng = createRng(VARIANT_SEED);
  const pieces = {
    row: toPieces(items, 'row', env.gap, env.q),
    column: toPieces(items, 'column', env.gap, env.q),
    none: toPieces(items, 'none', env.gap, env.q),
  };
  const halo = haloArea(items, env.gap);
  const bySize = [...items].sort((a, b) => areaOf(b) - areaOf(a));
  const sides = sideWidths(env, plan, items);
  const out: Variant[] = [];
  for (let i = 0; i < k; i++) {
    const order = jitteredOrder(rng, pieces[PAIRINGS[i % PAIRINGS.length]!], ORDER_JITTER, plan.mode === 'region');
    const need = halo / TARGET_FILLS[(i >> 1) % TARGET_FILLS.length]!;
    const aspectJitter = 1 - ASPECT_JITTER + 2 * ASPECT_JITTER * rng.next();
    const norm = DISTANCE_NORMS[rng.int(DISTANCE_NORMS.length)]!;
    const targets =
      plan.center === null
        ? [regionTarget(env, plan, need, TARGET_ASPECTS[i % TARGET_ASPECTS.length]! * aspectJitter)]
        : centerTargets(env, plan.center, plan.anchorY, need, sides[i % sides.length]!, bySize);
    out.push({
      order,
      targets,
      norm,
      bottomLeft: false,
      edge: (i >> 1) % 2 === 0 ? -1 : 1,
      low: i % LOW_START_EVERY === LOW_START_EVERY - 1,
    });
  }
  return out;
}

/** For when nothing else fits: the whole zone as the target, then plain bottom-left packing. */
export function fallbackVariants(env: Env, items: readonly LayoutItem[]): Variant[] {
  const rng = createRng(VARIANT_SEED + 1);
  const pieces = toPieces(items, 'none', env.gap, env.q);
  const byHeight = [...pieces].sort((a, b) => b.h - a.h || b.w - a.w);
  const byWidth = [...pieces].sort((a, b) => b.w - a.w || b.h - a.h);
  const make = (order: readonly Piece[], norm: number, bottomLeft: boolean): Variant => ({
    order,
    targets: [env.zone],
    norm,
    bottomLeft,
    edge: -1,
    low: false,
  });
  return [
    make(jitteredOrder(rng, pieces, 0, true), 2, false),
    make(jitteredOrder(rng, pieces, ORDER_JITTER, true), 4, false),
    make(byHeight, 2, true),
    make(byWidth, 2, true),
    make(jitteredOrder(rng, pieces, 0, true), 2, true),
  ];
}
