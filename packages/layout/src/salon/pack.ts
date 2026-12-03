/**
 * One variant, start to finish: the greedy pass, then the clean-up passes,
 * then blocks of small frames turned back into frames.
 *
 * A variant either places every frame or is abandoned; `unplaced` says which
 * frames the greedy pass could not seat. Bottom-left fallback variants skip
 * the clean-up: they are for walls so tight that being valid is the whole job.
 *
 * Re-pack (region plans). `recenter` slides a finished cluster rigidly, so a
 * cluster that wraps a small fixture (a switch) often cannot move at all. When
 * the visual centre (centre.ts) ends more than `REPACK_OFF` off its target, the
 * variant is packed once more with its target boxes and its focal point (the
 * variant's `lift`) shifted by what is left over. A re-pack is kept only when it scores strictly
 * higher than the best packing so far and its `fill` (compactness) is no more than
 * `REPACK_FILL_SLACK` lower. Under gravity a re-pack grows upward from its lowered start too and
 * often only half-corrects, so a kept re-pack still more than `REPACK_OFF` off is re-packed once more,
 * shifted by its own leftover: at most `REPACKS` (2) re-packs. A re-pack that is not kept ends the
 * re-packing, so a variant spends a third packing only where the first re-pack helped.
 * Each packing spends what the ones before left of the budget, and the evaluations of all count.
 */
import type { LayoutItem } from '../types';
import { framesOf, type PlacedItem } from './blocks';
import { createBoard } from './board';
import { roundQ } from './box';
import { centreTarget, compositionCentreY } from './centre';
import { justify, pocketFill, recenter } from './cleanup';
import { placeAll } from './place';
import type { Env, Plan } from './plan';
import { scoreLayout, type Score } from './score';
import { REPACK_FILL_SLACK, REPACK_OFF, REPACKS } from './tuning';
import type { Variant } from './variants';

export interface Packed {
  /** Every frame at its position, or empty when the variant was abandoned. */
  readonly frames: PlacedItem[];
  readonly unplaced: LayoutItem[];
  /** Candidate positions weighed, for the caller's budget. */
  readonly evaluations: number;
  /** The frames' score, when `pack` computed it (region plans, to compare re-packs), so the pool need not score them again. */
  readonly score?: Score;
}

/** How far the frames' visual centre is from the plan's target height, signed (above positive). */
const offTarget = (env: Env, plan: Plan, frames: readonly PlacedItem[]): number => compositionCentreY(frames) - centreTarget(env, plan);

export function pack(env: Env, plan: Plan, variant: Variant, budget: number): Packed {
  const first = packOnce(env, plan, variant, budget);
  if (plan.mode !== 'region' || variant.bottomLeft || first.frames.length === 0) return first;
  let evaluations = first.evaluations;
  let best = first;
  let bestScore = scoreLayout(first.frames, env, plan);
  let last = first;
  let tried = variant;
  for (let k = 0; k < REPACKS; k++) {
    const off = offTarget(env, plan, last.frames);
    // Another re-pack only after one that was kept: one that scored no better says the shift is not what the
    // cluster needs, and a further one would only spend a packing.
    if (Math.abs(off) <= REPACK_OFF || last !== best) break;
    // Each re-pack is shifted by what the packing before it was left off the line.
    const dy = roundQ(off, env.q);
    tried = { ...tried, targets: tried.targets.map((t) => ({ ...t, y: t.y - dy })), lift: tried.lift - dy };
    const again = packOnce(env, plan, tried, budget - evaluations);
    evaluations += again.evaluations;
    if (again.frames.length === 0) break;
    const now = scoreLayout(again.frames, env, plan);
    // Better by the pool's score, and barely less compact: a re-pack that loosens the cluster round the fixture is not kept.
    if (now.total > bestScore.total && now.fill >= bestScore.fill - REPACK_FILL_SLACK) {
      best = again;
      bestScore = now;
    }
    last = again;
  }
  return { ...best, evaluations, score: bestScore };
}

/** The greedy pass and the clean-up passes, once. */
export function packOnce(env: Env, plan: Plan, variant: Variant, budget: number): Packed {
  const board = createBoard(env, plan, variant, budget);
  const left = placeAll(board);
  if (left.length > 0) {
    return {
      frames: [],
      unplaced: left.flatMap((p) => p.members.map((m) => m.item)),
      evaluations: budget - board.evaluations,
    };
  }
  if (!variant.bottomLeft) {
    pocketFill(board);
    justify(board);
    if (plan.mode === 'region') recenter(env, plan, board.placed);
  }
  return {
    frames: board.placed.flatMap((b) => framesOf(b.piece, b.x, b.y)),
    unplaced: [],
    evaluations: budget - board.evaluations,
  };
}
