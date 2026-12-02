/**
 * Align and distribute the selection (SNAP-3, SNAP-4). Each is one `commit`, so one undo
 * step, however many pieces move. Which pieces take part and where they go is decided in
 * `interaction/arrange.ts`; this applies the plan.
 */
import { isEffectivelyLocked, piecesName } from '../../doc/groups';
import type { ItemId, WallDoc } from '../../doc/types';
import {
  ALIGN_NAMES,
  alignPlan,
  distributePlan,
  type AlignEdge,
  type ArrangeMove,
  type ArrangePlan,
  type DistributeAxis,
  type DistributeBy,
} from '../../interaction/arrange';
import type { DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { settleDraft } from './commitDoc';

/** `Frame 2`, `Group 1` when the moves are exactly one group's pieces, `4 pieces` otherwise. */
function describe(doc: WallDoc, moves: readonly ArrangeMove[]): string {
  // Named for what was picked: a shelf's children go along without being counted.
  return piecesName(
    doc,
    moves.filter((move) => move.carried !== true).map((move) => move.id),
  );
}

/** Applies a plan as one commit. True when the command applied to this selection, even if nothing had to move. */
function apply(store: DocStore, plan: ArrangePlan, label: (pieces: string) => string): boolean {
  if (!plan.ok) return false;
  const { moves } = plan;
  if (moves.length === 0) return true;
  const { doc } = store.getState();
  store.getState().commit(label(describe(doc, moves)), (draft) => {
    for (const move of moves) {
      const item = draft.items[move.id as ItemId];
      // The plan left locked pieces out already; this is the last line of defence (LOCK-1, LOCK-2).
      // A piece its shelf carries goes with the shelf whatever its own lock says (A-12).
      if (item === undefined || (move.carried !== true && isEffectivelyLocked(doc, move.id))) continue;
      item.rect.x = (item.rect.x + move.dx) as typeof item.rect.x;
      item.rect.y = (item.rect.y + move.dy) as typeof item.rect.y;
    }
    // A piece aligned onto a shelf is adopted, one aligned off it released, in this same step.
    settleDraft(draft);
  });
  return true;
}

/**
 * Aligns the selected gallery items by `edge`: to the key object if there is one, else to
 * the selection's bounds; a single piece aligns to the wall or the layout area, as the UI
 * store says. "Align 3 pieces left". False when this selection cannot be aligned.
 */
export function alignSelection(store: DocStore, ui: UiStore, edge: AlignEdge): boolean {
  const { selection, keyObjectId, alignTarget } = ui.getState();
  const plan = alignPlan(store.getState().doc, selection, keyObjectId, edge, alignTarget);
  return apply(store, plan, (pieces) => `Align ${pieces} ${ALIGN_NAMES[edge]}`);
}

/**
 * Distributes the selected unlocked gallery items along `axis`, by equal gaps or equal
 * center spacing (the UI store's choice unless `by` is given). "Distribute 4 pieces
 * horizontally". False when there are fewer than three of them.
 */
export function distributeSelection(store: DocStore, ui: UiStore, axis: DistributeAxis, by: DistributeBy = ui.getState().distributeBy): boolean {
  const plan = distributePlan(store.getState().doc, ui.getState().selection, axis, by);
  return apply(store, plan, (pieces) => `Distribute ${pieces} ${axis === 'x' ? 'horizontally' : 'vertically'}`);
}
