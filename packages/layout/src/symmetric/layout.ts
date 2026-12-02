/**
 * Symmetric mode: pairs of equal pieces mirrored about a vertical axis, with
 * the unmatched pieces on the axis (PLAN A-18, LAYOUT-6).
 *
 * All positions are whole sixteenths on the quantum grid. Nothing reads a
 * clock or `Math.random`: the result depends only on the arguments.
 *
 *  1. Pair up (pairing.ts). Equal sizes are mirror partners; up to three
 *     unmatched pieces form a center column on the axis.
 *  2. Lattice (axis.ts). Find the axis positions that put every mirrored
 *     position on the grid.
 *  3. Axis candidates (axis.ts): Salon's own choice first (a TV or window on
 *     the wall's center becomes the centerpiece), then the middles of the
 *     clearest stretches of wall, then the middle of the zone.
 *  4. Recipes (columns.ts): the few ways of stacking one member of each pair
 *     in columns outward from the axis.
 *  5. Each recipe is laid out (arrange.ts), mirrored and checked with
 *     `validatePlacements` on each axis candidate in turn, and keeps the first
 *     axis where it is valid. So when a fixture breaks the mirror the axis
 *     moves first; a recipe that is valid nowhere drops out, which leaves the
 *     ones with shorter or more columns.
 *  6. The valid layouts are scored (score.ts) and ranked. `opts.seed` picks
 *     one, as in Salon: seed 0 is the best, and `variants` says which of how
 *     many this is, so Shuffle can step through them.
 *  7. If the pieces cannot be mirrored, or no recipe is valid on any axis, the
 *     result is Salon's (same seed) with a `symmetric-fallback` warning whose
 *     detail says why. If Salon cannot place the pieces either, the result is
 *     Salon's failure, with its reason and suggestions.
 *
 * A success without the warning is exactly mirror-symmetric: every piece is
 * centered on the axis or has a partner of the same size at the mirrored x and
 * the same y. `gapX`, `gapY` and `rowAlign` are not used.
 */
import { sx, type Rect } from '@salon/geometry';
import type { LayoutFn, LayoutItem, LayoutResult, Obstacle, Placement } from '../types';
import { validatePlacements, type Violation } from '../validate';
import { layoutSalon, variantIndex } from '../salon/layout';
import { makeEnv, type Env } from '../salon/plan';
import { arrange, type Frame } from './arrange';
import { axisCandidates, axisLattice, snapAxis, type AxisCandidate, type Lattice } from './axis';
import { columnRecipes, recipeKey, type Column } from './columns';
import { centerColumn, pairUp, stackHeight, type Pairing } from './pairing';
import { scoreArrangement } from './score';
import { MAX_CENTER_COLUMN, POOL_SIZE } from './tuning';

export interface Wall {
  readonly items: readonly LayoutItem[];
  readonly obstacles: readonly Obstacle[];
  readonly zone: Rect;
  readonly env: Env;
}

const toPlacements = (frames: readonly Frame[]): Placement[] => frames.map((f) => ({ id: f.item.id, x: sx(f.x), y: sx(f.y) }));

const check = (wall: Wall, placements: readonly Placement[]): Violation[] =>
  validatePlacements(wall.items, placements, wall.obstacles, wall.zone, sx(wall.env.gap));

/** The height side columns should be level with on this axis: the centerpiece's, or the center column's. Zero for neither. */
const referenceHeight = (env: Env, center: readonly LayoutItem[], axis: AxisCandidate): number =>
  axis.center === null ? stackHeight(center, env.gap) : axis.center.box.h;

/** The recipes for one axis candidate. */
function recipesFor(wall: Wall, pairing: Pairing, center: readonly LayoutItem[], axis: AxisCandidate): Column[][] {
  const { gap } = wall.env;
  const reference = referenceHeight(wall.env, center, axis);
  const centerpiece = axis.center === null ? 0 : axis.center.box.w * axis.center.box.h;
  const area = wall.items.reduce((sum, it) => sum + it.w * it.h, centerpiece);
  return columnRecipes(pairing.pairs, reference > 0 ? reference : null, gap, area);
}

/**
 * The valid mirrored layouts, best first, each as placements in the order the frames were laid.
 * A recipe is known by which pairs each of its columns holds; it keeps the first axis it is valid on.
 */
function mirroredLayouts(wall: Wall, pairing: Pairing, center: readonly LayoutItem[], lattice: Lattice): Placement[][] {
  const { env } = wall;
  const found: Array<{ placements: Placement[]; score: number; key: string }> = [];
  const done = new Set<string>();
  axisCandidates(env, wall.items, lattice).forEach((axis, rank) => {
    for (const columns of recipesFor(wall, pairing, center, axis)) {
      const recipe = recipeKey(columns, pairing.pairs);
      if (done.has(recipe)) continue;
      const frames = arrange(env, axis, center, columns);
      if (frames === null) continue;
      const placements = toPlacements(frames);
      if (check(wall, placements).length > 0) continue;
      done.add(recipe);
      const tallest = columns.reduce((m, c) => Math.max(m, c.h), 0);
      found.push({
        placements,
        score: scoreArrangement(frames, env, axis, rank, referenceHeight(env, center, axis), tallest),
        key: frames.map((f) => `${f.x},${f.y},${f.w},${f.h}`).sort().join(' '),
      });
    }
  });
  // Stable: equal scores keep the order they were found in. Then drop look-alikes (equal pieces swapped).
  found.sort((a, b) => b.score - a.score);
  const kept = found.filter((layout, i) => found.findIndex((other) => other.key === layout.key) === i);
  return kept.slice(0, POOL_SIZE).map((layout) => layout.placements);
}

/**
 * Why nothing was valid, in plain words. The recipes are tried once more on the middle of the
 * zone: one that only obstacles stop would be fine on an empty wall, so a fixture is to blame,
 * and the first obstacle it runs into says on which side. Otherwise there is not enough room.
 */
function whyNot(wall: Wall, pairing: Pairing, center: readonly LayoutItem[], lattice: Lattice): string {
  const { zone, env } = wall;
  const axis: AxisCandidate = { a2: snapAxis(2 * zone.x + zone.w, lattice), region: zone, center: null };
  for (const columns of recipesFor(wall, pairing, center, axis)) {
    const frames = arrange(env, axis, center, columns);
    if (frames === null) continue;
    const violations = check(wall, toPlacements(frames));
    if (violations.some((v) => v.kind !== 'obstacle-clearance')) continue;
    // Every violation is an obstacle's, and there is at least one, or this layout would have been found.
    const blockers = wall.obstacles.filter((o) => violations.some((v) => v.kind === 'obstacle-clearance' && v.obstacle === o.id));
    for (const blocker of blockers) {
      const middle2 = 2 * blocker.rect.x + blocker.rect.w;
      const where = middle2 < axis.a2 ? 'on the left' : middle2 > axis.a2 ? 'on the right' : 'in the middle';
      return `A fixture ${where} breaks the mirror.`;
    }
  }
  return 'Not enough room for a mirrored layout.';
}

/** The mirrored layouts, or the reason there are none. `items` must not be empty. */
export function mirrorOrReason(wall: Wall): Placement[][] | string {
  const { env, zone } = wall;
  const pairing = pairUp(wall.items);
  const unmatched = pairing.singles.length;
  const center = centerColumn(pairing.singles);
  // Two or three unmatched pieces are a center column, if it fits the zone's height. One is the anchor.
  if (unmatched > MAX_CENTER_COLUMN || (unmatched > 1 && stackHeight(center, env.gap) > zone.h)) {
    return `${unmatched} pieces have no matching partner.`;
  }
  const lattice = axisLattice(pairing, env.q, env.gap);
  if (lattice === null) return 'The pieces’ widths cannot share one center line on the placement grid.';
  const layouts = mirroredLayouts(wall, pairing, center, lattice);
  return layouts.length > 0 ? layouts : whyNot(wall, pairing, center, lattice);
}

export const layoutSymmetric: LayoutFn = (items, obstacles, zone, opts): LayoutResult => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [], variants: { index: 0, count: 1 } };
  const layouts = mirrorOrReason({ items, obstacles, zone, env: makeEnv(obstacles, zone, opts) });
  if (typeof layouts === 'string') {
    const salon = layoutSalon(items, obstacles, zone, opts);
    return salon.ok ? { ...salon, warnings: [...salon.warnings, { code: 'symmetric-fallback', detail: layouts }] } : salon;
  }
  const index = variantIndex(opts.seed, layouts.length);
  const at = new Map(layouts[index]!.map((p) => [p.id, p]));
  return { ok: true, placements: items.map((item) => at.get(item.id)!), warnings: [], variants: { index, count: layouts.length } };
};
