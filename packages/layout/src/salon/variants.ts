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
 *    largest piece always goes first: it is the focal piece (focal.ts), and
 *    lands on the centerline at the plan's axis;
 *  - blocking of small frames: rows, columns, rows, none, in turn;
 *  - target: see targets.ts. Region plans cycle through five proportions and
 *    three fill ratios. Around a centerpiece the side-column width cycles: the
 *    widest frame; beside a short obstacle with room above it (a TV) also
 *    widest + gap + narrowest; beside a tall one (a door) also two columns.
 *    Beside a staying piece the same widths, for the one column on its open side;
 *  - norm: 4, 2 or 8, drawn at random;
 *  - edge: alternates by index. (There are no low starts: every region
 *    variant grows from the focal piece on the centerline.)
 *  - swing: one region variant in `FOCAL_SWING_EVERY` starts its focal
 *    frame off the axis, to its edge's side, for variety under gravity.
 *
 * How many variants run is a rule on the frame count only, never on the clock:
 * 48 for up to 12 frames, then 576 / count, at least 6. One variant costs
 * roughly the square of the count, so the total grows about linearly. A thin
 * pool may run as many again (`extensionCount`, pool.ts).
 *
 * `fallbackVariants` are the last resort when no variant places every frame:
 * the whole zone as the target, then plain bottom-left packing in three orders.
 */
import type { LayoutItem } from '../types';
import { createRng, type Rng } from '../rng';
import { toPieces, type Pairing, type Piece } from './blocks';
import type { Box } from './box';
import { isShortCenter, type Env, type Plan } from './plan';
import { centerTargets, haloArea, regionTarget } from './targets';
import {
  ASPECT_JITTER,
  DISTANCE_NORMS,
  EXTEND_UNTIL,
  FOCAL_SWING_EVERY,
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
  /**
   * How far the focal point sits above the plan's anchor height (focal.ts). 0, except in the re-pack
   * (pack.ts), which lowers it with the target boxes by what the first packing was left off the line.
   */
  readonly lift: number;
  /** -1 or 1: the focal frame starts off the plan's axis to that side (`FOCAL_SWING`); 0 on it. Region plans only. */
  readonly swing: -1 | 0 | 1;
}

const PAIRINGS: readonly Pairing[] = ['row', 'column', 'row', 'none'];

/** How many variants to run for `n` frames. Depends on nothing else. */
export function variantCount(n: number): number {
  return n <= VARIANTS_FULL_UNTIL ? VARIANTS_MAX : Math.max(VARIANTS_MIN, Math.floor(VARIANT_WORK / n));
}

/**
 * How many more variants a thin pool may pack (pool.ts): as many again as `variantCount(n)` up to `EXTEND_UNTIL` frames,
 * none above. The extra variants are variants `variantCount(n)` onward of the same fixed sequence, so they are the same
 * for the same frames and wall.
 */
export function extensionCount(n: number): number {
  return n <= EXTEND_UNTIL ? variantCount(n) : 0;
}

const areaOf = (p: { readonly w: number; readonly h: number }): number => p.w * p.h;

/**
 * Largest area first after scaling each area by 1 ± `jitter`; ties keep input order. With `largestFirst` the
 * largest single frame goes first, whatever the jitter: it is the focal frame (focal.ts), and a block of small
 * frames, however large its box, is never the base. (Only when every piece is a block does the largest block go
 * first.)
 */
export function jitteredOrder(rng: Rng, pieces: readonly Piece[], jitter: number, largestFirst: boolean): Piece[] {
  const keyed = pieces.map((piece, i) => ({ piece, i, key: areaOf(piece) * (1 + jitter * (rng.next() * 2 - 1)) }));
  const singles = keyed.some((k) => k.piece.members.length === 1);
  const largest = keyed.reduce<(typeof keyed)[number] | null>(
    (best, k) =>
      (singles && k.piece.members.length !== 1) || (best !== null && areaOf(k.piece) <= areaOf(best.piece)) ? best : k,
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
  return isShortCenter(env, c, items)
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
        : centerTargets(env, plan.center, plan.anchorY, need, sides[i % sides.length]!, bySize, plan.side ?? 0);
    const edge = (i >> 1) % 2 === 0 ? -1 : 1;
    out.push({
      order,
      targets,
      norm,
      bottomLeft: false,
      edge,
      lift: 0,
      swing: plan.mode === 'region' && i % FOCAL_SWING_EVERY === FOCAL_SWING_EVERY - 1 ? edge : 0,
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
    lift: 0,
    swing: 0,
  });
  return [
    make(jitteredOrder(rng, pieces, 0, true), 2, false),
    make(jitteredOrder(rng, pieces, ORDER_JITTER, true), 4, false),
    make(byHeight, 2, true),
    make(byWidth, 2, true),
    make(jitteredOrder(rng, pieces, 0, true), 2, true),
  ];
}
