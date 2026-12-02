import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { collisionsForItem, collisionsWith, describeCollision, restingShelves, selectCollisions, severityByItem, type Collision } from './collisions';
import { createEmptyDoc } from './defaults';
import { itemList } from './items';
import { itemId } from './layoutTesting';
import { frameAt, shelfAt, shelfWall, tvAt, withItems } from './shelfTesting';
import { withItemRect } from './shelves';
import type { GalleryItem, ShelfItem, WallDoc } from './types';

const empty = (): WallDoc => createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' });
const kinds = (cs: readonly Collision[]): string[] => cs.map((c) => `${c.itemId}:${c.severity}:${c.kind}:${c.otherId ?? ''}`);
const moved = (doc: WallDoc, id: string, x: number, bottom: number): WallDoc => {
  const item = doc.items[itemId(id)] as GalleryItem;
  return withItemRect(doc, id, rect(inches(x), inches(bottom), item.rect.w, item.rect.h));
};

describe('collisions with shelves', () => {
  it('a piece touching the shelf it sits on is not a collision', () => {
    // Shelf 50"..86", top at 40"; one 5 x 7 frame standing on it.
    const doc = withItems(empty(), [shelfAt('s', 50, 40), frameAt('a', 60, 40)]);
    expect(selectCollisions(doc)).toEqual([]);
  });

  it('the same two pieces, when the frame is not on the shelf, are too close', () => {
    // A TV never sits on a shelf: touching it is the ordinary gap warning.
    const tv = withItems(empty(), [shelfAt('s', 50, 40), tvAt('tv', 55, 40)]);
    expect(kinds(selectCollisions(tv))).toEqual(['s:amber:item-gap:tv', 'tv:amber:item-gap:s']);
    // A frame a sixteenth above the shelf is not on it either.
    const above = withItems(empty(), [shelfAt('s', 50, 40), frameAt('a', 60, 40 + 1 / 16)]);
    expect(kinds(selectCollisions(above))).toEqual(['a:amber:item-gap:s', 's:amber:item-gap:a']);
    // And one pushed down into the board overlaps it.
    const into = withItems(empty(), [shelfAt('s', 50, 40), frameAt('a', 60, 39.5)]);
    expect(kinds(selectCollisions(into))).toEqual(['a:red:item-overlap:s', 's:red:item-overlap:a']);
  });

  it('pieces on one shelf go by the shelf’s gap: closer is amber, overlapping red, at the gap clear', () => {
    // a at 52..57, b at 60..65, c at 70..75: gaps of 3" and 5", shelf gap 2".
    const doc = shelfWall();
    expect(selectCollisions(doc)).toEqual([]);
    // b 1" from a.
    const close = moved(doc, 'b', 58, 40);
    expect(kinds(selectCollisions(close))).toEqual(['a:amber:item-gap:b', 'b:amber:item-gap:a']);
    expect(selectCollisions(close)[0]?.separation).toBe(inches(1));
    // Exactly 2" apart: clear.
    expect(selectCollisions(moved(doc, 'b', 59, 40))).toEqual([]);
    // Overlapping by 1".
    expect(kinds(selectCollisions(moved(doc, 'b', 56, 40)))).toEqual(['a:red:item-overlap:b', 'b:red:item-overlap:a']);
  });

  it('uses the shelf’s gap in place of the wall’s, whichever is larger', () => {
    const doc = shelfWall();
    const setGap = (childGap: number): WallDoc => ({ ...doc, items: { ...doc.items, [itemId('s')]: { ...(doc.items[itemId('s')] as ShelfItem), childGap: sx(childGap) } } });
    // a and b are 3" apart. A 4" shelf gap flags them though the wall's minimum is 2"...
    expect(kinds(selectCollisions(setGap(inches(4))))).toEqual(['a:amber:item-gap:b', 'b:amber:item-gap:a']);
    // ...and a 1/2" shelf gap clears a pair 1" apart that the wall's 2" would flag.
    const tight = moved(setGap(8), 'b', 58, 40);
    expect(selectCollisions(tight)).toEqual([]);
    // With no gap at all, touching neighbours are fine and overlapping ones are still red.
    expect(selectCollisions(moved(setGap(0), 'b', 57, 40))).toEqual([]);
    expect(kinds(selectCollisions(moved(setGap(0), 'b', 56.5, 40)))).toEqual(['a:red:item-overlap:b', 'b:red:item-overlap:a']);
  });

  it('a piece on a shelf still collides with everything else by the wall’s rules', () => {
    // `loose` hangs 1" above `b`: not on the shelf, so the wall's 2" gap applies between them.
    const doc = moved(shelfWall(), 'loose', 60, 48);
    expect(kinds(selectCollisions(doc))).toEqual(['b:amber:item-gap:loose', 'loose:amber:item-gap:b']);
    // Pieces on two different shelves are judged by the wall's gap as well.
    const two = withItems(empty(), [shelfAt('l', 40, 40, 20), shelfAt('r', 61, 40, 20), frameAt('a', 55, 40), frameAt('b', 61, 40)]);
    const found = kinds(selectCollisions(two));
    expect(found).toContain('a:amber:item-gap:b');
    expect(found).toContain('l:amber:item-gap:r');
    // A shelf near the wall's edge, and the piece on it, both get the margin warning.
    const edge = withItems(empty(), [shelfAt('s', 1, 40), frameAt('a', 2, 40)]);
    expect(kinds(selectCollisions(edge))).toEqual(['a:amber:edge-margin:', 's:amber:edge-margin:']);
  });

  it('a piece past the end of its shelf overhangs it: amber, naming the shelf', () => {
    // c moved to 82..87 on a shelf that ends at 86".
    const doc = moved(shelfWall(), 'c', 82, 40);
    expect(selectCollisions(doc)).toEqual([{ itemId: 'c', severity: 'amber', kind: 'shelf-overhang', otherId: 's', separation: inches(1) }]);
    expect(severityByItem(selectCollisions(doc))).toEqual(new Map([['c', 'amber']]));
    expect(describeCollision(doc, selectCollisions(doc)[0] as Collision)).toBe('Overhangs Shelf s');
    // Flush with the end is not an overhang.
    expect(selectCollisions(moved(shelfWall(), 'c', 81, 40))).toEqual([]);
    // Off the left end too.
    expect(kinds(selectCollisions(moved(shelfWall(), 'a', 48, 40)))).toEqual(['a:amber:shelf-overhang:s']);
  });

  it('says the shelf’s gap for two pieces on it, and the wall’s for anything else', () => {
    const doc = shelfWall();
    const wide: WallDoc = { ...doc, items: { ...doc.items, [itemId('s')]: { ...(doc.items[itemId('s')] as ShelfItem), childGap: inches(4) } } };
    const [first] = collisionsForItem(selectCollisions(wide), 'a');
    expect(describeCollision(wide, first as Collision)).toBe('Closer than 4" to Frame b');
    const near = moved(doc, 'loose', 60, 48);
    expect(describeCollision(near, selectCollisions(near)[0] as Collision)).toBe('Closer than 2" to Frame loose');
  });

  it('judges a preview by where the pieces are held, not by what they were on', () => {
    const doc = shelfWall();
    const at = (id: string, x: number, bottom: number): GalleryItem[] =>
      itemList(doc).map((item) => (item.id === id ? { ...item, rect: { ...item.rect, x: inches(x), y: inches(bottom) } } : item));
    // `loose` held on the shelf's top edge between b and c: nothing to warn about, though it is not a child yet.
    expect(collisionsWith(doc, { items: at('loose', 65, 40) }).filter((c) => c.kind !== 'item-gap')).toEqual([]);
    expect(restingShelves(at('loose', 80, 40)).get('loose')?.id).toBe('s');
    expect(collisionsWith(doc, { items: at('loose', 80, 40) })).toEqual([]);
    // `b`, still a child in the doc, held half way down through the board: red against its own shelf.
    expect(kinds(collisionsWith(doc, { items: at('b', 60, 39.75) }))).toEqual(['b:red:item-overlap:s', 's:red:item-overlap:b']);
  });

  it('is the plain result on a wall with no shelf', () => {
    const doc = withItems(empty(), [frameAt('a', 20, 40), frameAt('b', 26, 40)]);
    expect(kinds(selectCollisions(doc))).toEqual(['a:amber:item-gap:b', 'b:amber:item-gap:a']);
    expect(restingShelves(itemList(doc)).size).toBe(0);
  });
});
