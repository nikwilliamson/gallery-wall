/**
 * Keyboard movement between the rows of the Layers panel, which is the keyboard's way to
 * the pieces on the wall. Pure: which row a key goes to, given where focus is.
 *
 * The arrow keys are shared with nudging. A row that is selected hands them to the wall:
 * the arrows move the piece. A row that is not selected keeps them: Up and Down move
 * focus from row to row. So Enter picks a piece up, the arrows move it, Escape lets go, and
 * the arrows walk the list again. Home and End always go to the first and last row.
 */
export type RowKey = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

const ROW_KEYS: readonly string[] = ['ArrowUp', 'ArrowDown', 'Home', 'End'];

export function isRowKey(key: string): key is RowKey {
  return ROW_KEYS.includes(key);
}

/**
 * The index of the row `key` moves focus to from row `index` of `count`, or null when the
 * key is not the list's to use here: the row is selected and the key is an arrow (it
 * nudges), there are no rows, or focus is on the end already.
 */
export function rowKeyTarget(key: RowKey, index: number, count: number, selected: boolean): number | null {
  if (count <= 0 || index < 0 || index >= count) return null;
  if (selected && (key === 'ArrowUp' || key === 'ArrowDown')) return null;
  const to = key === 'Home' ? 0 : key === 'End' ? count - 1 : key === 'ArrowUp' ? index - 1 : index + 1;
  return to < 0 || to >= count || to === index ? null : to;
}

/** Where focus goes when the row it was on has gone (its piece was deleted): the row now at that place, or the last one. Null with no rows left. */
export function rowAfterRemoval(index: number, count: number): number | null {
  return count <= 0 ? null : Math.max(0, Math.min(index, count - 1));
}
