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
 * variant's `lift`) shifted by what is left over. The second packing is kept only when it scores
 * strictly higher and its `fill` (compactness) is no more than
 * `REPACK_FILL_SLACK` lower; otherwise the first. Never more than one re-pack; the second packing
 * spends what the first left of the budget, and the evaluations of both count.
 */
import type { LayoutItem } from '../types';
import { framesOf, type PlacedItem } from './blocks';
import { createBoard } from './board';
import { roundQ } from './box';
import { centreTarget, compositionCentreY } from './centre';
import { justify, pocketFill, recenter } from './cleanup';
import { placeAll } from './place';
import type { Env, Plan } from './plan';
import { scoreLayout } from './score';
import { REPACK_FILL_SLACK, REPACK_OFF } from './tuning';
import type { Variant } from './variants';

export interface Packed {
  /** Every frame at its position, or empty when the variant was abandoned. */
  readonly frames: PlacedItem[];
  readonly unplaced: LayoutItem[];
  /** Candidate positions weighed, for the caller's budget. */
  readonly evaluations: number;
}

/** How far the frames' visual centre is from the plan's target height, signed (above positive). */
const offTarget = (env: Env, plan: Plan, frames: readonly PlacedItem[]): number => compositionCentreY(frames, null) - centreTarget(env, plan);

export function pack(env: Env, plan: Plan, variant: Variant, budget: number): Packed {
  const first = packOnce(env, plan, variant, budget);
  if (plan.mode !== 'region' || variant.bottomLeft || first.frames.length === 0) return first;
  const off = offTarget(env, plan, first.frames);
  if (Math.abs(off) <= REPACK_OFF) return first;
  const dy = roundQ(off, env.q);
  const shifted: Variant = { ...variant, targets: variant.targets.map((t) => ({ ...t, y: t.y - dy })), lift: variant.lift - dy };
  const second = packOnce(env, plan, shifted, budget - first.evaluations);
  const evaluations = first.evaluations + second.evaluations;
  if (second.frames.length === 0) return { ...first, evaluations };
  const was = scoreLayout(first.frames, env, plan);
  const now = scoreLayout(second.frames, env, plan);
  // Better by the pool's score, and barely less compact: a re-pack that loosens the cluster round the fixture is not kept.
  const better = now.total > was.total && now.fill >= was.fill - REPACK_FILL_SLACK;
  return { ...(better ? second : first), evaluations };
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
