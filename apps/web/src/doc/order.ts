/**
 * Arithmetic for the rows of a list of the z-order. Nothing uses it now. The z-order itself
 * (`itemOrder`, back to front; A-26) is edited as a tree in `doc/groups.ts`.
 */

/**
 * The row a dragged layer would land on: the one the pointer is over, `offsetY` being its
 * distance below the top of the list. Held inside the list.
 */
export function layerRowAt(offsetY: number, rowHeight: number, count: number): number {
  if (count <= 0 || rowHeight <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor(offsetY / rowHeight)));
}
