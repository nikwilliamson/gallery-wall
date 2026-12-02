/**
 * Align and distribute for the selection (SNAP-3, SNAP-4): which pieces take part, what
 * they align to, and how far each moves. The math is `@salon/geometry`'s `alignDeltas` and
 * `distributeDeltas`; this decides what goes into it. Pure: the store actions apply a plan
 * as one commit, and the inspector asks the same functions what is possible.
 *
 * The rules:
 * - Only gallery items take part. Fixtures in the selection are ignored.
 * - A selected group is one piece here (GROUP-4): its bounding box is what aligns and is
 *   spaced, and its members all move by the same amount.
 * - A locked piece never moves (LOCK-1), nor does a group that a lock holds (LOCK-2). It
 *   still counts as a reference for align: it can be the key object, and it is part of
 *   the selection's bounds.
 * - Align, two or more pieces: with a key object, every other piece aligns to it and it
 *   stays put. Without one, every piece aligns to the bounding box of all the selected
 *   pieces, locked ones included.
 * - Align, one piece: against the wall or the layout area (the wall inside its margins and
 *   keep-out trim), whichever is chosen. A wall whose margins leave no layout area falls
 *   back to the wall.
 * - Distribute: the unlocked pieces only, and it needs three of them. Locked pieces are
 *   left out altogether: they neither move nor count as an end. The outermost two of the
 *   rest stay where they are.
 * - A shelf is one piece with what is on it (A-12): the shelf's own rect is what aligns and
 *   is spaced, and its children move by the same amount, locked or not. A child that is
 *   selected along with its shelf is not a piece of its own here: the shelf carries it.
 *   Selected without its shelf, it is, and moving it off the shelf releases it.
 * - Everything lands on the 1/8" grid where the pieces started on it. A center that
 *   cannot be matched exactly goes to the grid position to the left or below.
 */
import { alignDeltas, distributeDeltas, union, wallBounds, type AlignEdge, type Rect } from '@salon/geometry';
import { POSITION_QUANTUM } from '../doc/fixtures';
import { selectionUnits, type Unit } from '../doc/groups';
import { selectLayoutArea } from '../doc/selectors';
import { withCarried } from '../doc/shelves';
import { withoutCarried } from '../doc/toLayoutRequest';
import type { ItemId, WallDoc } from '../doc/types';

export type { AlignEdge } from '@salon/geometry';
export type AlignTarget = 'wall' | 'area';
export type DistributeAxis = 'x' | 'y';
export type DistributeBy = 'gaps' | 'centers';

export const ALIGN_EDGES: readonly AlignEdge[] = ['left', 'center-x', 'right', 'top', 'center-y', 'bottom'];

/** One piece's move. */
export interface ArrangeMove {
  readonly id: ItemId;
  readonly dx: number;
  readonly dy: number;
  /** The piece is on a shelf that is moving and goes with it, whatever its own lock says. */
  readonly carried?: true;
}

/** The selection as the pieces align and distribute work on: its units, less what a selected shelf carries. */
function arrangeUnits(doc: WallDoc, selection: readonly string[]): Unit[] {
  return withoutCarried(doc, selectionUnits(doc, selection));
}

export type ArrangePlan =
  /** `moves` lists only the pieces that actually move; it may be empty (already arranged). */
  | { readonly ok: true; readonly moves: readonly ArrangeMove[] }
  /** Not possible with this selection. `reason` is a sentence for a tooltip. */
  | { readonly ok: false; readonly reason: string };

/** What an align of this selection would align to. */
export type AlignReference = 'key' | 'bounds' | AlignTarget;

/** The key object, if `keyId` names a gallery item or group that is one of several selected. */
export function keyObject(doc: WallDoc, selection: readonly string[], keyId: string | null): Unit | null {
  if (keyId === null) return null;
  const units = arrangeUnits(doc, selection);
  return units.length > 1 ? (units.find((unit) => unit.id === keyId) ?? null) : null;
}

/** The rect a single piece aligns against: the wall, or the layout area where there is one. */
export function alignTargetRect(doc: WallDoc, target: AlignTarget): Rect {
  return (target === 'area' ? selectLayoutArea(doc) : null) ?? wallBounds(doc.wall);
}

/** What the selection aligns to, and the rect that is. Null when no gallery item is selected. */
export function alignReference(
  doc: WallDoc,
  selection: readonly string[],
  keyId: string | null,
  single: AlignTarget,
): { readonly kind: AlignReference; readonly rect: Rect } | null {
  const units = arrangeUnits(doc, selection);
  if (units.length === 0) return null;
  if (units.length === 1) return { kind: single, rect: alignTargetRect(doc, single) };
  const key = keyObject(doc, selection, keyId);
  if (key !== null) return { kind: 'key', rect: key.rect };
  const bounds = union(units.map((unit) => unit.rect));
  return bounds === null ? null : { kind: 'bounds', rect: bounds };
}

/** Each unit's move, given to every one of its leaves and to what their shelves carry. Units that stay where they are give nothing. */
const moved = (doc: WallDoc, units: readonly Unit[], deltas: ReadonlyArray<{ dx: number; dy: number }>): ArrangeMove[] =>
  units.flatMap((unit, i) => {
    const d = deltas[i];
    if (d === undefined || (d.dx === 0 && d.dy === 0)) return [];
    const own = new Set<string>(unit.leaves.map((leaf) => leaf.id));
    return withCarried(doc, unit.leaves).map((piece): ArrangeMove => ({ id: piece.id, dx: d.dx, dy: d.dy, ...(own.has(piece.id) ? {} : { carried: true }) }));
  });

/** How an align of the selection to `edge` would move each piece. */
export function alignPlan(doc: WallDoc, selection: readonly string[], keyId: string | null, edge: AlignEdge, single: AlignTarget): ArrangePlan {
  const reference = alignReference(doc, selection, keyId, single);
  if (reference === null) return { ok: false, reason: 'Select a gallery piece' };
  const key = reference.kind === 'key' ? keyObject(doc, selection, keyId) : null;
  const units = arrangeUnits(doc, selection);
  const movers = units.filter((unit) => !unit.pinned && unit.id !== key?.id);
  if (movers.length === 0) {
    const [only] = units;
    if (units.length > 1 || only === undefined) return { ok: false, reason: 'Every other piece is locked' };
    return { ok: false, reason: only.kind === 'group' ? 'Unlock the group and its pieces to move it' : 'Unlock the piece to move it' };
  }
  const deltas = alignDeltas(
    movers.map((unit) => unit.rect),
    edge,
    reference.rect,
    POSITION_QUANTUM as Rect['x'],
  );
  return { ok: true, moves: moved(doc, movers, deltas) };
}

/** How distributing the selection along `axis` would move each piece. */
export function distributePlan(doc: WallDoc, selection: readonly string[], axis: DistributeAxis, by: DistributeBy): ArrangePlan {
  const units = arrangeUnits(doc, selection);
  const movers = units.filter((unit) => !unit.pinned);
  if (movers.length < 3) {
    return { ok: false, reason: units.length >= 3 ? 'Select three or more unlocked pieces' : 'Select three or more pieces' };
  }
  const deltas = distributeDeltas(
    movers.map((unit) => unit.rect),
    axis,
    by,
    POSITION_QUANTUM as Rect['x'],
  );
  return { ok: true, moves: moved(doc, movers, deltas) };
}

/** How each align is named in an undo label and on its button. */
export const ALIGN_NAMES: Record<AlignEdge, string> = {
  left: 'left',
  'center-x': 'centre',
  right: 'right',
  top: 'top',
  'center-y': 'middle',
  bottom: 'bottom',
};
