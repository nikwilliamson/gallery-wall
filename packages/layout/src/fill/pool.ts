/**
 * A fill's pool: the best distinct candidates for one space, in the order Shuffle walks them.
 */
import type { Placement } from '../types';
import type { FillBox, FillTerms } from './score';
import { walkPool } from '../look/pool';
import { FILL_POOL_SIZE, SAME_FILL_TOLERANCE } from './tuning';
import type { FillAddition } from './types';

export interface FillCandidate {
  /** Must-use frames in request order, then the additions in reading order (the order the score saw). */
  readonly frames: readonly FillBox[];
  readonly placements: readonly Placement[];
  /** In reading order: top row first, left to right. */
  readonly additions: readonly Omit<FillAddition, 'id' | 'spaceId'>[];
  readonly costCents: number;
  readonly unpriced: number;
  readonly terms: FillTerms;
  readonly score: number;
  /** The caps that trimmed this candidate. */
  readonly limitedBy: readonly ('items' | 'budget')[];
  /** Per frame (as `frames`), the band it sits in, as `${y}:${h}`. */
  readonly bands: readonly string[];
}

/**
 * Whether two fills look the same: as many boxes, and every box of `a` within `tol` (both axes) of a
 * distinct box of `b` of the same size. Boxes of one fill are at least a gap apart, so with `tol` under
 * half a gap the first match is the only one.
 */
export function sameFill(a: readonly FillBox[], b: readonly FillBox[], tol: number = SAME_FILL_TOLERANCE): boolean {
  if (a.length !== b.length) return false;
  const { a: restA, b: restB } = unmatched(a, b, tol);
  return restA.length === 0 && restB.length === 0;
}

/** Which boxes of `a` and of `b` have no match in the other (same size, within `tol` on both axes), by index. */
function unmatched(a: readonly FillBox[], b: readonly FillBox[], tol: number): { readonly a: number[]; readonly b: number[] } {
  const used = b.map(() => false);
  const restA: number[] = [];
  a.forEach((x, i) => {
    const j = b.findIndex((y, k) => !used[k] && y.w === x.w && y.h === x.h && Math.abs(y.x - x.x) <= tol && Math.abs(y.y - x.y) <= tol);
    if (j < 0) restA.push(i);
    else used[j] = true;
  });
  return { a: restA, b: used.flatMap((u, k) => (u ? [] : [k])) };
}

/**
 * Whether Shuffle would show two candidates as the same fill: `sameFill`, or every frame that differs sits in
 * one band (the same band line in both), so only one row changed. Where two preferences produce the same pool
 * (an 18" strip holds one band, so 'medium' and 'larger' pick from the same sizes), the pool is short; that is
 * acceptable, since entries that differ in one row read as the same fill.
 */
export function lookAlike(a: FillCandidate, b: FillCandidate, tol: number = SAME_FILL_TOLERANCE): boolean {
  const rest = unmatched(a.frames, b.frames, tol);
  const keys = new Set([...rest.a.map((i) => a.bands[i]!), ...rest.b.map((k) => b.bands[k]!)]);
  return keys.size <= 1;
}

/** The boxes as sorted text: the same fill always has the same key. */
const keyOf = (frames: readonly FillBox[]): string =>
  frames
    .map((f) => `${f.x},${f.y},${f.w},${f.h}`)
    .sort()
    .join(';');

/** How many of `b`'s boxes have no match in `a`: how much of the wall changes going from one to the other. */
const changed = (a: FillCandidate, b: FillCandidate): number => unmatched(a.frames, b.frames, SAME_FILL_TOLERANCE).b.length;

/**
 * The pool: score descending, ties by the canonical key; a candidate that looks like one already kept is dropped; at most
 * FILL_POOL_SIZE. Then the order Shuffle walks it: the best first, and after each, of the POOL_WALK_FROM (look/pool.ts) best not yet
 * walked, the one that changes most of the wall from it (the better score of equals), so a Shuffle seldom shows a fill
 * that differs from the last in a corner only.
 */
export function rankPool(candidates: readonly FillCandidate[]): FillCandidate[] {
  const keyed = candidates.map((c) => ({ c, k: keyOf(c.frames) }));
  keyed.sort((p, q) => q.c.score - p.c.score || (p.k < q.k ? -1 : p.k > q.k ? 1 : 0));
  const kept: FillCandidate[] = [];
  for (const { c } of keyed) {
    if (kept.length === FILL_POOL_SIZE) break;
    if (!kept.some((other) => lookAlike(other, c))) kept.push(c);
  }
  if (kept.length === 0) return kept;
  return walkPool(kept, changed);
}
