/**
 * How good an arrangement in a look is, as five terms in 0..1 and their weighted sum (look/tuning.ts `LOOK_WEIGHTS`).
 * Shared by Mixed, Organic and Grid's pool. The terms are the fill's where they apply (fill/score.ts): `lines` and
 * `gridness` count against, since a look is not a table.
 */
import { gridness } from '../fill/score';
import { CENTRE_REACH } from '../fill/tuning';
import { boundsOf, right, separation, top, type Box } from '../salon/box';
import { lines } from '../salon/shape';
import { GAPS_NEAR } from '../salon/tuning';
import { LOOK_GAP_EVEN, LOOK_WEIGHTS } from './tuning';

/** The quantum `lines` matches edges to: placements are on it, so edges a quantum apart read as one line. */
const LINE_QUANTUM = 2;

/** Each 0..1, higher is better. */
export interface LookTerms {
  /** Share of facing pairs (no more than `GAPS_NEAR` gaps apart) whose gap is within `LOOK_GAP_EVEN` of the gap. */
  readonly gapEven: number;
  /** 1 - `lines`: few edges or middles running through the arrangement. */
  readonly lines: number;
  /** 1 - `gridness`: few neighbours that are the same size and in line. */
  readonly twins: number;
  /** The largest piece's centre near `anchorY`, 0 at `CENTRE_REACH` or further. */
  readonly centre: number;
  /** The share of the region the arrangement's bounding box spans. */
  readonly coverage: number;
}

const area = (b: Box): number => b.w * b.h;

function gapEvenness(placed: readonly Box[], gap: number): number {
  const near = GAPS_NEAR * gap;
  let pairs = 0;
  let even = 0;
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i]!;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j]!;
      const gx = Math.max(a.x - right(b), b.x - right(a));
      const gy = Math.max(a.y - top(b), b.y - top(a));
      const facing = (gy < 0 && gx >= 0 && gx <= near) || (gx < 0 && gy >= 0 && gy <= near);
      if (!facing) continue;
      pairs++;
      if (separation(a, b) <= gap + LOOK_GAP_EVEN) even++;
    }
  }
  return pairs === 0 ? 1 : even / pairs;
}

/** The terms for `placed` in `region`. Takes geometry `Rect`s and `Sx` lengths, or Salon's plain-number boxes. */
export function lookTerms(placed: readonly Box[], gap: number, anchorY: number, region: Box): LookTerms {
  const bb = boundsOf(placed);
  if (bb === null) return { gapEven: 1, lines: 1, twins: 1, centre: 1, coverage: 0 };
  let big = placed[0]!;
  for (const p of placed) if (area(p) > area(big)) big = p;
  const w = Math.max(0, Math.min(right(bb), right(region)) - Math.max(bb.x, region.x));
  const h = Math.max(0, Math.min(top(bb), top(region)) - Math.max(bb.y, region.y));
  return {
    gapEven: gapEvenness(placed, gap),
    lines: 1 - lines(placed, gap, LINE_QUANTUM),
    twins: 1 - gridness(placed, gap),
    centre: Math.max(0, 1 - Math.abs(big.y + big.h / 2 - anchorY) / CENTRE_REACH),
    coverage: area(region) > 0 ? (w * h) / area(region) : 0,
  };
}

/** Σ LOOK_WEIGHTS[k] × lookTerms[k]: higher is better. */
export function scoreLook(placed: readonly Box[], gap: number, anchorY: number, region: Box): number {
  const t = lookTerms(placed, gap, anchorY, region);
  return (
    LOOK_WEIGHTS.gapEven * t.gapEven +
    LOOK_WEIGHTS.lines * t.lines +
    LOOK_WEIGHTS.twins * t.twins +
    LOOK_WEIGHTS.centre * t.centre +
    LOOK_WEIGHTS.coverage * t.coverage
  );
}
