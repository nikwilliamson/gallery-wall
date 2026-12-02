/**
 * The axis: the vertical line the arrangement is mirrored about.
 *
 * WHICH x VALUES CAN BE AN AXIS. Positions are multiples of the quantum q. Write
 * the axis as A = 2 * x (twice its x, so a half-unit axis is still a whole
 * number). A pair of width w with its right member at x has its left member at
 * A - x - w, which is on the grid exactly when A - w is a multiple of q. A
 * single of width w centered on the axis sits at (A - w) / 2, on the grid
 * exactly when A - w is a multiple of 2q. So A must have the right remainder
 * modulo 2q for every piece at once: the "lattice". With no singles there are
 * two such remainders (the axis may sit on a half quantum), and the one that
 * puts the two innermost columns exactly the gap apart is taken when there is
 * one. With widths that disagree (an odd and an even number of sixteenths on a
 * 1/8" grid, say) no axis works and the caller falls back to Salon.
 *
 * WHERE THE AXIS GOES. Candidates, in the order they are tried:
 *
 *  1. Salon's plan (salon/plan.ts): the center line of a large obstacle sitting
 *     on the wall's natural center (a TV, a window, a door in mid-wall), which
 *     then is the centerpiece of the arrangement; otherwise the middle of the
 *     largest clear rectangle among the large obstacles, or of a sofa under it.
 *  2. The middles of the best clear rectangles among ALL the obstacles, small
 *     ones included (the stretch beside a light switch), that span the anchor
 *     height, ranked by Salon's region value times how central the rectangle
 *     is. A rectangle wholly above or below the anchor height is not tried:
 *     it would put the arrangement under the TV or over the door.
 *  3. The middle of the zone.
 *
 * Each is snapped to the nearest lattice value, so a centerpiece can end up
 * less than a quantum off the axis. A candidate also carries its rectangle:
 * the arrangement is slid up or down to sit inside it when it can.
 */
import type { LayoutItem } from '../types';
import { clearRects, grow, overlapArea, type Box } from '../salon/box';
import { basePlan, regionValue, type Env, type Fixture } from '../salon/plan';
import type { Pairing } from './pairing';
import { MAX_REGION_BLOCKS, REGION_AT_EDGE, REGION_CANDIDATES } from './tuning';

/** The remainder of v modulo m, never negative. */
export const mod = (v: number, m: number): number => ((v % m) + m) % m;

/** Values A (twice an axis x) with `A mod step` in `residues`. */
export interface Lattice {
  readonly step: number;
  readonly residues: readonly number[];
}

/** The lattice for these pieces, or null when no axis puts every mirrored position on the grid. */
export function axisLattice(pairing: Pairing, q: number, gap: number): Lattice | null {
  const step = 2 * q;
  let residues: number[] = [];
  for (let r = 0; r < step; r++) {
    const pairsFit = pairing.pairs.every((p) => mod(r - p.w, q) === 0);
    if (pairsFit && pairing.singles.every((s) => mod(r - s.w, step) === 0)) residues.push(r);
  }
  // No singles: the innermost right piece sits at (A + gap) / 2. Prefer the axis that puts that on the grid.
  const exact = mod(-gap, step);
  if (pairing.singles.length === 0 && residues.includes(exact)) residues = [exact];
  return residues.length === 0 ? null : { step, residues };
}

/** The lattice value nearest to `a2`; the lower one on a tie. */
export function snapAxis(a2: number, lattice: Lattice): number {
  let best = Infinity;
  for (const r of lattice.residues) {
    // Math.round takes a tie upward, so the tie is checked by hand.
    const below = r + Math.floor((a2 - r) / lattice.step) * lattice.step;
    const near = a2 - below <= below + lattice.step - a2 ? below : below + lattice.step;
    if (Math.abs(near - a2) < Math.abs(best - a2) || (Math.abs(near - a2) === Math.abs(best - a2) && near < best)) best = near;
  }
  return best + 0;
}

/** Where a piece of width `w` at `x` lands when mirrored about the axis `a2 / 2`. */
export const mirrorX = (a2: number, x: number, w: number): number => a2 - x - w;

export interface AxisCandidate {
  /** Twice the axis x: a whole number on the lattice. */
  readonly a2: number;
  /** The clear rectangle the arrangement should sit in, vertically. */
  readonly region: Box;
  /** The obstacle the arrangement is built around, if any. */
  readonly center: Fixture | null;
}

export function axisCandidates(env: Env, items: readonly LayoutItem[], lattice: Lattice): AxisCandidate[] {
  const { zone, anchorY } = env;
  const out: AxisCandidate[] = [];
  const add = (x: number, region: Box, center: Fixture | null): void => {
    const a2 = snapAxis(2 * x, lattice);
    const same = (c: AxisCandidate): boolean =>
      c.a2 === a2 && c.center === center && c.region.y === region.y && c.region.h === region.h;
    if (!out.some(same)) out.push({ a2, region, center });
  };

  // The plan without Salon's rules for staying pieces: Symmetric mirrors about an axis, never stands beside a piece.
  const plan = basePlan(env, items);
  add(plan.axisX, plan.region, plan.center);

  const maxW = items.reduce((m, it) => Math.max(m, it.w), 0);
  const maxH = items.reduce((m, it) => Math.max(m, it.h), 0);
  const inZone = env.fixtures.filter((f) => overlapArea(grow(f.box, f.clearance), zone) > 0);
  const blocks = (inZone.length > MAX_REGION_BLOCKS ? inZone.filter((f) => f.large) : inZone).map((f) => grow(f.box, f.clearance));
  const middle = zone.x + zone.w / 2;
  const central = (r: Box): number => 1 - (1 - REGION_AT_EDGE) * Math.min(1, Math.abs(r.x + r.w / 2 - middle) / Math.max(1, zone.w / 2));
  const ranked = clearRects(zone, blocks)
    .filter((r) => anchorY >= r.y && anchorY <= r.y + r.h)
    .map((r) => ({ r, value: regionValue(r, anchorY, maxW, maxH) * central(r) }))
    // Stable, so equal values keep the order `clearRects` found them in.
    .sort((a, b) => b.value - a.value);
  for (const { r } of ranked.slice(0, REGION_CANDIDATES)) add(r.x + r.w / 2, r, null);

  add(middle, zone, null);
  return out;
}
