/**
 * Collision warnings for the doc's gallery items (UX-3, PLAT-5): which items are too close
 * to what, and how to say so. The geometry is `findCollisions`; this feeds it the doc and
 * turns its results into colours and sentences. Pure TS.
 *
 * Shelves (A-12) change three things, all decided by the shelf rule in `doc/shelves.ts`
 * (`restingShelf`: what a piece sits on where it is now, so a drag's preview is judged by
 * where the piece is being held, not by what it was on when the drag began):
 *  - a piece and the shelf it sits on touch, and that is not a collision;
 *  - two pieces on one shelf keep the shelf's own gap (`childGap`), not the wall's
 *    `minGap`: overlapping is red, closer than the shelf's gap is amber;
 *  - a piece that pokes past the end of its shelf is amber: 'shelf-overhang'.
 * A piece on a shelf still collides with everything else in the usual way.
 *
 * Keep-clear areas (`doc/areas.ts`): a piece that overlaps one, by any amount, gets ONE
 * amber 'keep-clear' entry for it, with the area as `otherId`. Touching the edge is clear.
 * The area is a wish, not an object, so it is never red and keeps no gap round it. Pieces
 * on a shelf are judged one by one, like any other piece.
 */
import { findCollisions, keepOuts, separation, wallBounds, type Collision as GeometryCollision } from '@salon/geometry';
import { areaOf } from './areas';
import { formatDocLength } from './display';
import { itemList, itemName } from './items';
import { memoByParts, selectClearAreas, selectKeepOuts } from './selectors';
import { restingShelf, shelfOverhang, shelvesOf } from './shelves';
import { gapFromTv } from './tv';
import type { Fixture, GalleryItem, ItemId, ShelfItem, UnitSystem, WallDoc } from './types';

/** A collision as the app reports it: geometry's kinds, a piece overhanging the end of its shelf, and a piece in a keep-clear area. */
export type Collision = Omit<GeometryCollision, 'kind'> & { kind: GeometryCollision['kind'] | 'shelf-overhang' | 'keep-clear' };
export type Severity = Collision['severity'];

/** Code-unit order, as `findCollisions` sorts. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The shelf each of `items` sits on where it is, by item id. Pieces on no shelf are absent. */
export function restingShelves(items: readonly GalleryItem[]): Map<string, ShelfItem> {
  const out = new Map<string, ShelfItem>();
  const shelves = shelvesOf(items);
  if (shelves.length === 0) return out;
  for (const item of items) {
    const shelf = restingShelf(item, shelves);
    if (shelf !== null) out.set(item.id, shelf);
  }
  return out;
}

/**
 * Collisions for the doc with some of it swapped out: a drag passes the items (or fixtures)
 * with the moving one at its preview position, so the warning colours follow the pointer.
 */
export function collisionsWith(
  doc: WallDoc,
  override: { items?: readonly GalleryItem[]; fixtures?: readonly Fixture[] },
): Collision[] {
  const items = override.items ?? itemList(doc);
  const obstacles =
    override.fixtures === undefined ? selectKeepOuts(doc) : keepOuts(doc.wall, override.fixtures, doc.constraints);
  const wall = wallBounds(doc.wall);
  const on = restingShelves(items);
  const tvs = new Set<string>(items.filter((item) => item.type === 'tv').map((item) => item.id));
  const clear = selectClearAreas(doc);
  const found: Collision[] =
    on.size === 0 && tvs.size === 0
      ? findCollisions(items, obstacles, doc.constraints, wall)
      : findCollisions(items, obstacles, doc.constraints, wall, {
          pairGap: (a, b) => {
            const shelfA = on.get(a);
            const shelfB = on.get(b);
            // A piece touches the shelf it is on.
            if (shelfA?.id === b || shelfB?.id === a) return null;
            // Neighbours on one shelf go by that shelf's gap.
            if (shelfA !== undefined && shelfA.id === shelfB?.id) return shelfA.childGap;
            // Anything beside a TV keeps the TV's clearance, as auto-arrange does.
            return tvs.has(a) || tvs.has(b) ? gapFromTv(doc.constraints.minGap) : undefined;
          },
        });
  if (on.size === 0 && clear.length === 0) return found;
  for (const item of items) {
    const shelf = on.get(item.id);
    if (shelf === undefined) continue;
    const over = shelfOverhang(item.rect, shelf.rect);
    if (over > 0) found.push({ itemId: item.id, severity: 'amber', kind: 'shelf-overhang', otherId: shelf.id, separation: over });
  }
  for (const item of items) {
    for (const area of clear) {
      const apart = separation(item.rect, area.rect);
      if (apart < 0) found.push({ itemId: item.id, severity: 'amber', kind: 'keep-clear', otherId: area.id, separation: apart });
    }
  }
  return found.sort((p, q) => compare(p.itemId, q.itemId) || compare(p.kind, q.kind) || compare(p.otherId ?? '', q.otherId ?? ''));
}

/**
 * Every collision on the wall as it stands. Remembered for as long as the parts of the doc
 * it reads are the same objects, so renaming the wall or moving the zone recomputes nothing.
 */
export const selectCollisions: (doc: WallDoc) => readonly Collision[] = memoByParts(
  (doc) => [doc.items, doc.itemOrder, doc.wall, doc.fixtures, doc.constraints, doc.areas, doc.areaOrder] as const,
  (doc) => collisionsWith(doc, {}),
);

/** The worst collision each item has: red beats amber. Items with none are absent. */
export function severityByItem(collisions: readonly Collision[]): Map<string, Severity> {
  const out = new Map<string, Severity>();
  for (const c of collisions) {
    if (c.severity === 'red' || !out.has(c.itemId)) out.set(c.itemId, c.severity);
  }
  return out;
}

/** One item's collisions, red first, otherwise in the order `findCollisions` gives. */
export function collisionsForItem(collisions: readonly Collision[], id: string): Collision[] {
  const own = collisions.filter((c) => c.itemId === id);
  return [...own.filter((c) => c.severity === 'red'), ...own.filter((c) => c.severity === 'amber')];
}

const TRIM_NAMES: Record<string, string> = {
  'trim:baseboard': 'the baseboard',
  'trim:crown': 'the crown',
};

/** What the other side of a collision is called: an item, a fixture or a piece of trim. */
function otherName(doc: WallDoc, otherId: string | undefined): string {
  if (otherId === undefined) return 'the wall';
  if (otherId === 'trim:chair-rail') {
    return doc.wall.trim.chairRail?.mode === 'wainscot' ? 'the wainscot' : 'the chair rail';
  }
  const trim = TRIM_NAMES[otherId];
  if (trim !== undefined) return trim;
  const item = doc.items[otherId as ItemId];
  if (item !== undefined) return itemName(item);
  const area = areaOf(doc, otherId);
  if (area !== undefined) return area.name;
  // A flight of stairs keeps out with one column per step, `stairs:<fixtureId>:<n>`: each is called by the flight's name.
  const fixtureId = /^stairs:(.+):\d+$/.exec(otherId)?.[1] ?? otherId;
  const fixture = Object.values(doc.fixtures).find((f) => f.id === fixtureId);
  return fixture === undefined || fixture.label === '' ? 'a fixture' : fixture.label;
}

/**
 * A collision in plain words, for the inspector: `Overlaps Single switch`,
 * `Closer than 2" to Frame 3`, `Overhangs Shelf 1`, `In Keep clear 1, which is kept clear`. Distances are the doc's own rules
 * (the shelf's own gap between two pieces on it), in its display unit.
 */
export function describeCollision(doc: WallDoc, c: Collision, unit: UnitSystem = doc.displayUnit): string {
  const other = otherName(doc, c.otherId);
  const { minGap, fixtureClearance, edgeMargin } = doc.constraints;
  const closer = (limit: typeof minGap, to: string): string => `Closer than ${formatDocLength(limit, unit)} to ${to}`;
  switch (c.kind) {
    case 'item-overlap':
    case 'fixture-overlap':
    case 'trim-overlap':
      return `Overlaps ${other}`;
    case 'item-gap': {
      // Two pieces on one shelf are judged by the shelf's gap.
      const on = restingShelves(itemList(doc));
      const shelf = on.get(c.itemId);
      const shared = shelf !== undefined && c.otherId !== undefined && on.get(c.otherId)?.id === shelf.id;
      const involvesTv = [c.itemId, c.otherId].some((id) => id !== undefined && doc.items[id as ItemId]?.type === 'tv');
      return closer(shared ? shelf.childGap : involvesTv ? gapFromTv(minGap) : minGap, other);
    }
    case 'shelf-overhang':
      return `Overhangs ${other}`;
    case 'keep-clear':
      return `In ${other}, which is kept clear`;
    case 'fixture-clearance':
      return closer(fixtureClearance, other);
    case 'edge-margin':
      return closer(edgeMargin, c.otherId === undefined ? 'the edge of the wall' : other);
    case 'outside-wall':
      return 'Hangs past the edge of the wall';
  }
}
