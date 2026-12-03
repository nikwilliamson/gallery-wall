/**
 * A fill's pool: the best distinct candidates for one space, in the order Shuffle walks them.
 */
import type { Placement } from '../types';
import type { FillBox, FillTerms } from './score';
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
}

/**
 * Whether two fills look the same: as many boxes, and every box of `a` within `tol` (both axes) of a
 * distinct box of `b` of the same size. Boxes of one fill are at least a gap apart, so with `tol` under
 * half a gap the first match is the only one.
 */
export function sameFill(a: readonly FillBox[], b: readonly FillBox[], tol: number = SAME_FILL_TOLERANCE): boolean {
  if (a.length !== b.length) return false;
  const used = b.map(() => false);
  return a.every((x) => {
    const j = b.findIndex((y, k) => !used[k] && y.w === x.w && y.h === x.h && Math.abs(y.x - x.x) <= tol && Math.abs(y.y - x.y) <= tol);
    if (j < 0) return false;
    used[j] = true;
    return true;
  });
}

/** The boxes as sorted text: the same fill always has the same key. */
const keyOf = (frames: readonly FillBox[]): string =>
  frames
    .map((f) => `${f.x},${f.y},${f.w},${f.h}`)
    .sort()
    .join(';');

/** Score descending, ties by the canonical key; a candidate like one already kept is dropped; at most FILL_POOL_SIZE. */
export function rankPool(candidates: readonly FillCandidate[]): FillCandidate[] {
  const keyed = candidates.map((c) => ({ c, k: keyOf(c.frames) }));
  keyed.sort((p, q) => q.c.score - p.c.score || (p.k < q.k ? -1 : p.k > q.k ? 1 : 0));
  const pool: FillCandidate[] = [];
  for (const { c } of keyed) {
    if (pool.length === FILL_POOL_SIZE) break;
    if (!pool.some((kept) => sameFill(kept.frames, c.frames))) pool.push(c);
  }
  return pool;
}
