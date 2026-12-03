/**
 * Shuffle over several layout areas walks the combinations of the areas' layouts, so "Layout 2 of 6"
 * is true: every combination shows once before the first comes back. Each area has a pool of
 * layouts (its size in `pools`, at least 1, in area order) and sits at one index in it.
 *
 * A combination number k is read as mixed-radix digits d (the first area the least significant).
 * The first area is at d_1; each later area is at (d_a + the previous area's index) mod its pool, so
 * a step to k + 1 never leaves two areas moving in lockstep, and the map from k to indices is a
 * bijection (`comboIndex` is its inverse).
 */
import type { LayoutMode } from './types';

/** How many combinations: the product of the pools, each counted as at least 1. */
export function comboCount(pools: readonly number[]): number {
  return pools.reduce((n, pool) => n * Math.max(1, pool), 1);
}

/** The index each area is at in combination `k` (0 <= k < comboCount). */
export function comboSeeds(k: number, pools: readonly number[]): number[] {
  const seeds: number[] = [];
  let rest = k;
  let previous = 0;
  for (const pool of pools) {
    const p = Math.max(1, pool);
    const digit = rest % p;
    rest = Math.floor(rest / p);
    previous = (digit + previous) % p;
    seeds.push(previous);
  }
  return seeds;
}

/** The combination number whose indices are `indices`: the inverse of `comboSeeds`. */
export function comboIndex(indices: readonly number[], pools: readonly number[]): number {
  let k = 0;
  let weight = 1;
  let previous = 0;
  pools.forEach((pool, a) => {
    const p = Math.max(1, pool);
    const here = (indices[a] ?? 0) % p;
    k += ((((here - previous) % p) + p) % p) * weight;
    weight *= p;
    previous = here;
  });
  return k;
}

/** What a result says of one area: enough to tell its pool and where it sits. */
export interface AreaShown {
  readonly pieces: number;
  readonly mode?: LayoutMode;
  readonly variants?: { readonly index: number; readonly count: number };
}

/**
 * The pools and current indices of all areas from a result on show, or null when any pool is not
 * known (then no count may be claimed). An area with no pieces, or one in Grid or Row, has a pool of 1.
 */
export function areaCombo(areas: readonly AreaShown[], runMode: LayoutMode | null): { pools: number[]; indices: number[] } | null {
  const pools: number[] = [];
  const indices: number[] = [];
  for (const area of areas) {
    const mode = area.mode ?? runMode;
    if (area.pieces === 0) {
      pools.push(1);
      indices.push(0);
    } else if (area.variants !== undefined && area.variants.count > 0) {
      pools.push(area.variants.count);
      indices.push(area.variants.index);
    } else if (mode === 'grid' || mode === 'row') {
      pools.push(1);
      indices.push(0);
    } else {
      return null;
    }
  }
  return pools.length === 0 ? null : { pools, indices };
}
