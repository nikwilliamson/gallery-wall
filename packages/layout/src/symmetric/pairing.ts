/**
 * Pairing: which pieces mirror each other, and which sit on the axis.
 *
 * Two pieces can be mirror partners when they have the same as-hung width and
 * height (PLAN A-18). Pieces that carry a `pairKey` are matched only with
 * pieces of the same key, and still only when the sizes are equal: a mirror of
 * two different sizes is not a mirror. Pieces without a key are matched by size
 * alone.
 *
 * Within a set of n equal pieces, in input order, the first is paired with the
 * second, the third with the fourth, and so on: floor(n / 2) pairs. An odd one
 * out is a "single".
 *
 * Singles go on the axis, each centered on it:
 *   0  the axis runs through the gap between the two innermost columns;
 *   1  the anchor;
 *   2 or 3  a center column, stacked at the gap. Three are stacked with the
 *      largest in the middle; two with the larger on top;
 *   4 or more  not a mirror: the caller falls back to Salon.
 *
 * Pairs and singles are returned largest first (by area, then height), ties in
 * input order, so the result depends only on the items and their order.
 */
import type { LayoutItem } from '../types';

export interface Pair {
  /** The member that goes left of the axis: the earlier of the two in input order. */
  readonly left: LayoutItem;
  readonly right: LayoutItem;
  readonly w: number;
  readonly h: number;
}

export interface Pairing {
  readonly pairs: Pair[];
  /** Pieces with no partner, largest first. */
  readonly singles: LayoutItem[];
}

const largestFirst = (a: { w: number; h: number }, b: { w: number; h: number }): number => b.w * b.h - a.w * a.h || b.h - a.h;

export function pairUp(items: readonly LayoutItem[]): Pairing {
  const waiting = new Map<string, LayoutItem>();
  const pairs: Pair[] = [];
  for (const item of items) {
    const key = `${item.pairKey === undefined ? 'size' : `key ${item.pairKey}`} ${item.w}x${item.h}`;
    const partner = waiting.get(key);
    if (partner === undefined) {
      waiting.set(key, item);
    } else {
      waiting.delete(key);
      pairs.push({ left: partner, right: item, w: item.w, h: item.h });
    }
  }
  // A Map keeps insertion order and Array.sort is stable, so ties stay in input order.
  const left = new Set(waiting.values());
  return { pairs: pairs.sort(largestFirst), singles: items.filter((it) => left.has(it)).sort(largestFirst) };
}

/** The singles as a center column, top to bottom. `singles` is largest first, as `pairUp` returns it. */
export function centerColumn(singles: readonly LayoutItem[]): LayoutItem[] {
  const [a, b, ...rest] = singles;
  if (a === undefined) return [];
  if (b === undefined) return [a];
  // The largest goes in the middle of three (or more: the caller decides how many is too many).
  return rest.length === 0 ? [a, b] : [b, a, ...rest];
}

/** Height of pieces stacked with `gap` between them. Zero for none. */
export function stackHeight(pieces: ReadonlyArray<{ readonly h: number }>, gap: number): number {
  return pieces.reduce((sum, p) => sum + p.h, 0) + Math.max(0, pieces.length - 1) * gap;
}
