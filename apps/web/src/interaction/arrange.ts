/**
 * Align and distribute for the selection (SNAP-3, SNAP-4): which pieces take part, what
 * they align to, and how far each moves. The math is `@salon/geometry`'s `alignDeltas` and
 * `distributeDeltas`; this decides what goes into it. Pure: the store actions apply a plan
 * as one commit, and the inspector asks the same functions what is possible.
 *
 * The rules:
 * - Only gallery items take part. Fixtures in the selection are ignored.
 * - A locked piece never moves (LOCK-1). It still counts as a reference for align: it can
 *   be the key object, and it is part of the selection's bounds.
 * - Align, two or more pieces: with a key object, every other piece aligns to it and it
 *   stays put. Without one, every piece aligns to the bounding box of all the selected
 *   pieces, locked ones included.
 * - Align, one piece: against the wall or the layout area (the wall inside its margins and
 *   keep-out trim), whichever is chosen. A wall whose margins leave no layout area falls
 *   back to the wall.
 * - Distribute: the unlocked pieces only, and it needs three of them. Locked pieces are
 *   left out altogether: they neither move nor count as an end. The outermost two of the
 *   rest stay where they are.
 * - Everything lands on the 1/8" grid where the pieces started on it. A center that
 *   cannot be matched exactly goes to the grid position to the left or below.
 */
import { alignDeltas, distributeDeltas, union, wallBounds, type AlignEdge, type Rect } from '@salon/geometry';
import { POSITION_QUANTUM } from '../doc/fixtures';
import { selectLayoutArea } from '../doc/selectors';
import type { GalleryItem, ItemId, WallDoc } from '../doc/types';
import { selectedItems } from './selection';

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
}

export type ArrangePlan =
  /** `moves` lists only the pieces that actually move; it may be empty (already arranged). */
  | { readonly ok: true; readonly moves: readonly ArrangeMove[] }
  /** Not possible with this selection. `reason` is a sentence for a tooltip. */
  | { readonly ok: false; readonly reason: string };

/** What an align of this selection would align to. */
export type AlignReference = 'key' | 'bounds' | AlignTarget;

/** The key object, if `keyId` names a gallery item that is one of several selected. */
export function keyObject(doc: WallDoc, selection: readonly string[], keyId: string | null): GalleryItem | null {
  if (keyId === null) return null;
  const items = selectedItems(doc, selection);
  return items.length > 1 ? (items.find((item) => item.id === keyId) ?? null) : null;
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
  const items = selectedItems(doc, selection);
  if (items.length === 0) return null;
  if (items.length === 1) return { kind: single, rect: alignTargetRect(doc, single) };
  const key = keyObject(doc, selection, keyId);
  if (key !== null) return { kind: 'key', rect: key.rect };
  const bounds = union(items.map((item) => item.rect));
  return bounds === null ? null : { kind: 'bounds', rect: bounds };
}

const moved = (items: readonly GalleryItem[], deltas: ReadonlyArray<{ dx: number; dy: number }>): ArrangeMove[] =>
  items.flatMap((item, i) => {
    const d = deltas[i];
    return d === undefined || (d.dx === 0 && d.dy === 0) ? [] : [{ id: item.id, dx: d.dx, dy: d.dy }];
  });

/** How an align of the selection to `edge` would move each piece. */
export function alignPlan(doc: WallDoc, selection: readonly string[], keyId: string | null, edge: AlignEdge, single: AlignTarget): ArrangePlan {
  const reference = alignReference(doc, selection, keyId, single);
  if (reference === null) return { ok: false, reason: 'Select a gallery piece' };
  const key = reference.kind === 'key' ? keyObject(doc, selection, keyId) : null;
  const movers = selectedItems(doc, selection).filter((item) => !item.locked && item.id !== key?.id);
  if (movers.length === 0) {
    return { ok: false, reason: selectedItems(doc, selection).length === 1 ? 'Unlock the piece to move it' : 'Every other piece is locked' };
  }
  const deltas = alignDeltas(
    movers.map((item) => item.rect),
    edge,
    reference.rect,
    POSITION_QUANTUM as Rect['x'],
  );
  return { ok: true, moves: moved(movers, deltas) };
}

/** How distributing the selection along `axis` would move each piece. */
export function distributePlan(doc: WallDoc, selection: readonly string[], axis: DistributeAxis, by: DistributeBy): ArrangePlan {
  const items = selectedItems(doc, selection);
  const movers = items.filter((item) => !item.locked);
  if (movers.length < 3) {
    return { ok: false, reason: items.length >= 3 ? 'Select three or more unlocked pieces' : 'Select three or more pieces' };
  }
  const deltas = distributeDeltas(
    movers.map((item) => item.rect),
    axis,
    by,
    POSITION_QUANTUM as Rect['x'],
  );
  return { ok: true, moves: moved(movers, deltas) };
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
