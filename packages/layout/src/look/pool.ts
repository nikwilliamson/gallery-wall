/**
 * Walking a ranked pool: the order Shuffle shows its candidates. And a look's pool for a region, ranked and walked.
 */
import { SAME_FILL_TOLERANCE } from '../fill/tuning';
import type { Box } from '../salon/box';
import { canonicalKey, similarity } from '../salon/canonical';
import type { Env } from '../salon/plan';
import { SAME_LOOK, SAME_LOOK_GAPS } from '../salon/tuning';
import { scoreLook } from './score';
import type { Layout } from './stacks';
import { LOOK_POOL_SIZE } from './tuning';

/** How many of the best candidates not yet shown each Shuffle chooses among: more varies each step more, the later ones weaker sooner. */
export const POOL_WALK_FROM = 4;

/**
 * `ranked` (best first) in walk order: the best first, then after each, of the `among` best not yet walked, the one
 * that `moved` most from it (the better ranked of equals).
 */
export function walkPool<T>(ranked: readonly T[], moved: (from: T, to: T) => number, among: number = POOL_WALK_FROM): T[] {
  if (ranked.length === 0) return [];
  const walk: T[] = [ranked[0]!];
  const rest = ranked.slice(1);
  while (rest.length > 0) {
    const last = walk[walk.length - 1]!;
    // `rest` stays in rank order: of its best few, the one that moves most.
    let pick = 0;
    for (let i = 1; i < Math.min(rest.length, among); i++) if (moved(last, rest[i]!) > moved(last, rest[pick]!)) pick = i;
    walk.push(...rest.splice(pick, 1));
  }
  return walk;
}

/** How many of `b`'s pieces have no piece of the same size near the same spot in `a`: how much of it Shuffle moves. */
export function moved(a: Layout, b: Layout): number {
  return b.filter((f) => !a.some((g) => g.w === f.w && g.h === f.h && Math.abs(g.x - f.x) <= SAME_FILL_TOLERANCE && Math.abs(g.y - f.y) <= SAME_FILL_TOLERANCE)).length;
}

/**
 * A look's pool for one region from its candidates: scored (score.ts `scoreLook`, ties by canonical key), the best
 * `LOOK_POOL_SIZE` that do not look alike (salon/canonical.ts `similarity`) kept, and walked (`walkPool`). Empty when
 * there are no candidates.
 */
export function lookPool(found: readonly Layout[], region: Box, env: Env): Layout[] {
  const scored = found.map((lay) => ({ lay, score: scoreLook(lay, env.gap, env.anchorY, region), key: canonicalKey(lay) }));
  scored.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const tolerance = SAME_LOOK_GAPS * env.gap + env.q;
  const kept: Layout[] = [];
  for (const { lay } of scored) {
    if (kept.length === LOOK_POOL_SIZE) break;
    if (kept.every((k) => similarity(lay, k, tolerance) < SAME_LOOK)) kept.push(lay);
  }
  return walkPool(kept, moved);
}
