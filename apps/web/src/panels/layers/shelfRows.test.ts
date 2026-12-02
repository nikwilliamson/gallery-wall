import { describe, expect, it } from 'vitest';
import { groupItems, moveUnitToRow, orderTree } from '../../doc/groups';
import { createEmptyDoc } from '../../doc/defaults';
import { frameAt, shelfAt, shelfWall, withItems } from '../../doc/shelfTesting';
import type { WallDoc } from '../../doc/types';
import { shelfRows, siblingRowAt, visibleRows } from './ItemLayers';

const rowsOf = (doc: WallDoc, folded: string[] = []) => visibleRows(orderTree(doc), new Set(folded), 0, null, shelfRows(doc));
const brief = (doc: WallDoc, folded: string[] = []): string[] => rowsOf(doc, folded).map((row) => `${'  '.repeat(row.depth)}${row.id}${row.shelf === undefined ? '' : ` on ${row.shelf}`}`);

describe('the Layers rows with a shelf', () => {
  // z-order, back to front: s, a, b, c, loose.
  it('lists a shelf’s pieces under it, one step in, left to right, wherever they are in the z-order', () => {
    const doc = shelfWall();
    expect(brief(doc)).toEqual(['loose', 's', '  a on s', '  b on s', '  c on s']);
    // Whatever the z-order of the children, their rows follow the shelf in shelf order.
    const shuffled: WallDoc = { ...doc, itemOrder: ['c', 'loose', 's', 'a', 'b'] as WallDoc['itemOrder'] };
    expect(brief(shuffled)).toEqual(['s', '  a on s', '  b on s', '  c on s', 'loose']);
  });

  it('gives the shelf’s row the span of its children, and keeps real sibling rows for the rest', () => {
    const rows = rowsOf(shelfWall());
    expect(rows.map((row) => [row.id, row.siblingRow, row.span, row.parent])).toEqual([
      ['loose', 0, 1, null],
      // c, b and a are rows 1 to 3 of the z-order; they are listed under the shelf, which is row 4.
      ['s', 4, 4, null],
      ['a', 0, 1, 's'],
      ['b', 1, 1, 's'],
      ['c', 2, 1, 's'],
    ]);
    // Dragging `loose` down onto the shelf's rows lands it on the shelf's own z-order row: the back.
    expect(siblingRowAt(rows, 'loose', 3)).toEqual({ toRow: 4, line: 5 });
    expect(moveUnitToRow(shelfWall(), 'loose', 4)).toEqual(['loose', 's', 'a', 'b', 'c']);
  });

  it('is the plain list on a wall whose shelf is empty', () => {
    const empty = withItems(createEmptyDoc(), [shelfAt('s', 50, 40), frameAt('loose', 20, 60)]);
    expect(shelfRows(empty).size).toBe(0);
    expect(brief(empty)).toEqual(['loose', 's']);
  });

  it('nests a shelf in a group one level more, and hides its pieces when the group is folded', () => {
    const grouped = groupItems(withItems(shelfWall(), [frameAt('y', 100, 60)]), ['s', 'y'], () => 'g');
    if (!grouped.ok) throw new Error(grouped.message);
    expect(brief(grouped.doc)).toEqual(['g', '  y', '  s', '    a on s', '    b on s', '    c on s', 'loose']);
    expect(rowsOf(grouped.doc).find((row) => row.id === 'g')?.span).toBe(6);
    expect(brief(grouped.doc, ['g'])).toEqual(['g', 'loose']);
  });
});
