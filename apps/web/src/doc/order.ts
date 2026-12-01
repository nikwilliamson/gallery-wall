/**
 * Edits to a z-order (`itemOrder`, back to front; A-26). Pure array functions: each returns
 * a new array holding the same ids, so the caller can commit it as one undo step.
 */

/** `ids` moved to the front (the end of the array), keeping their order among themselves. */
export function bringToFront<T>(order: readonly T[], ids: readonly T[]): T[] {
  const moving = new Set(ids);
  return [...order.filter((id) => !moving.has(id)), ...order.filter((id) => moving.has(id))];
}

/** `ids` moved to the back (the start of the array), keeping their order among themselves. */
export function sendToBack<T>(order: readonly T[], ids: readonly T[]): T[] {
  const moving = new Set(ids);
  return [...order.filter((id) => moving.has(id)), ...order.filter((id) => !moving.has(id))];
}

/**
 * `id` moved so that it ends up at `toIndex` in the result. An index past either end is
 * held at that end; an id that is not in the order changes nothing.
 */
export function moveInOrder<T>(order: readonly T[], id: T, toIndex: number): T[] {
  if (!order.includes(id)) return [...order];
  const rest = order.filter((other) => other !== id);
  const at = Math.max(0, Math.min(rest.length, Math.trunc(toIndex)));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * The same move as the Layers panel sees it. The panel lists pieces front to back, the
 * reverse of the z-order, so row 0 is the front: `id` ends up on row `toRow`.
 */
export function moveToLayerRow<T>(order: readonly T[], id: T, toRow: number): T[] {
  const last = order.length - 1;
  const row = Math.max(0, Math.min(last, Math.trunc(toRow)));
  return moveInOrder(order, id, last - row);
}

/**
 * The row a dragged layer would land on: the one the pointer is over, `offsetY` being its
 * distance below the top of the list. Held inside the list.
 */
export function layerRowAt(offsetY: number, rowHeight: number, count: number): number {
  if (count <= 0 || rowHeight <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor(offsetY / rowHeight)));
}
