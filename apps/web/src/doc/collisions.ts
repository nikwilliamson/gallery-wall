/**
 * Collision warnings for the doc's gallery items (UX-3, PLAT-5): which items are too close
 * to what, and how to say so. The geometry is `findCollisions`; this feeds it the doc and
 * turns its results into colours and sentences. Pure TS.
 */
import { findCollisions, keepOuts, wallBounds, type Collision } from '@salon/geometry';
import { formatDocLength } from './display';
import { itemList, itemName } from './items';
import { memoByParts, selectKeepOuts } from './selectors';
import type { Fixture, GalleryItem, ItemId, UnitSystem, WallDoc } from './types';

export type { Collision } from '@salon/geometry';
export type Severity = Collision['severity'];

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
  return findCollisions(items, obstacles, doc.constraints, wallBounds(doc.wall));
}

/**
 * Every collision on the wall as it stands. Remembered for as long as the parts of the doc
 * it reads are the same objects, so renaming the wall or moving the zone recomputes nothing.
 */
export const selectCollisions: (doc: WallDoc) => readonly Collision[] = memoByParts(
  (doc) => [doc.items, doc.itemOrder, doc.wall, doc.fixtures, doc.constraints] as const,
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
  const fixture = Object.values(doc.fixtures).find((f) => f.id === otherId);
  return fixture === undefined || fixture.label === '' ? 'a fixture' : fixture.label;
}

/**
 * A collision in plain words, for the inspector: `Overlaps Single switch`,
 * `Closer than 2" to Frame 3`. Distances are the doc's own rules, in its display unit.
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
    case 'item-gap':
      return closer(minGap, other);
    case 'fixture-clearance':
      return closer(fixtureClearance, other);
    case 'edge-margin':
      return closer(edgeMargin, c.otherId === undefined ? 'the edge of the wall' : other);
    case 'outside-wall':
      return 'Hangs past the edge of the wall';
  }
}
