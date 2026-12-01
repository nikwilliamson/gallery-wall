/**
 * One variant, start to finish: the greedy pass, then the clean-up passes,
 * then blocks of small frames turned back into frames.
 *
 * A variant either places every frame or is abandoned; `unplaced` says which
 * frames the greedy pass could not seat. Bottom-left fallback variants skip
 * the clean-up: they are for walls so tight that being valid is the whole job.
 */
import type { LayoutItem } from '../types';
import { framesOf, type PlacedItem } from './blocks';
import { createBoard } from './board';
import { justify, pocketFill, recenter } from './cleanup';
import { placeAll } from './place';
import type { Env, Plan } from './plan';
import type { Variant } from './variants';

export interface Packed {
  /** Every frame at its position, or empty when the variant was abandoned. */
  readonly frames: PlacedItem[];
  readonly unplaced: LayoutItem[];
  /** Candidate positions weighed, for the caller's budget. */
  readonly evaluations: number;
}

export function pack(env: Env, plan: Plan, variant: Variant, budget: number): Packed {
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
