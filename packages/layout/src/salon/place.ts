/**
 * The greedy pass: put the pieces down one at a time, in the variant's order,
 * each at its cheapest valid candidate position.
 *
 * For each piece the near candidates (candidates.ts) are probed (board.ts) and
 * the valid ones costed (cost.ts). If none is valid, the wider net is tried.
 * If that fails too, the piece and every piece after it are reported unplaced
 * and the variant is abandoned: a layout with a frame missing is of no use.
 * The very first piece of a region plan has nothing to sit against, so it goes
 * straight to the wider net and lands as near the start point as it can.
 *
 * Ties go to the leftmost, then lowest, position, so the result does not
 * depend on the order candidates were generated in.
 *
 * The board carries a budget of candidate evaluations. When it runs out the
 * remaining pieces are unplaced: that is the hard bound on a variant's cost.
 */
import type { Piece } from './blocks';
import { place, probe, type Board } from './board';
import { candidates } from './candidates';
import { contactBonus, positionCost } from './cost';

/** The cheapest valid position for the piece, or null. */
export function bestPosition(board: Board, piece: Piece): { x: number; y: number } | null {
  const { w, h } = piece;
  const first = board.placed.length === 0 && board.plan.center === null;
  let bx = 0;
  let by = 0;
  let best = Infinity;
  for (const all of first ? [true] : [false, true]) {
    const list = candidates(board, w, h, -1, all);
    for (let i = 0; i < list.length; i += 2) {
      if (board.evaluations <= 0) return null;
      board.evaluations--;
      const x = list[i]!;
      const y = list[i + 1]!;
      // Validity first: most candidates fail it, and it is cheaper than the cost.
      if (!probe(board, x, y, w, h, -1)) continue;
      const cost = positionCost(board, x, y, w, h, piece.members) - contactBonus(board);
      if (cost < best || (cost === best && (x < bx || (x === bx && y < by)))) {
        best = cost;
        bx = x;
        by = y;
      }
    }
    if (best < Infinity) return { x: bx, y: by };
  }
  return null;
}

/** Places every piece of the board's variant. Returns the pieces that could not be placed; empty on success. */
export function placeAll(board: Board): Piece[] {
  const order = board.variant.order;
  for (let i = 0; i < order.length; i++) {
    const piece = order[i]!;
    const at = bestPosition(board, piece);
    if (at === null) return order.slice(i);
    place(board, piece, at.x, at.y);
  }
  return [];
}
