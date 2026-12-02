/**
 * The wall as it would be if the drag in progress ended now: the moving pieces at their
 * preview positions, and the collisions that would result (UX-3). Pure.
 */
import { findCollisions, separation, wallBounds } from '@salon/geometry';
import { areaOf } from '../doc/areas';
import { collisionsWith, selectCollisions, severityByItem, type Severity } from '../doc/collisions';
import { fixtureList, fixtureMovedBy } from '../doc/fixtures';
import { itemList, itemMovedBy } from '../doc/items';
import { selectClearAreas, selectKeepOuts } from '../doc/selectors';
import { withItemRect } from '../doc/shelves';
import { gapFromTv } from '../doc/tv';
import type { AreaId, Fixture, FixtureId, GalleryItem, LayoutAreaDoc, Rect, WallDoc } from '../doc/types';

/** What is being dragged. Matches the transient store's `MoveSet`. */
export interface MovingPieces {
  readonly ids: readonly string[];
  /** An Alt-drag: the originals stay and copies of the items in `ids` move. */
  readonly copy: boolean;
}

export interface Delta {
  readonly x: number;
  readonly y: number;
}

/** The id a copy being dragged goes by until it is dropped and gets a real one. */
export const previewCopyId = (originalId: string): string => `copy:${originalId}`;

export interface MovePreviewPieces {
  /** Every item as it would be, back to front. A copy follows its original. */
  readonly items: GalleryItem[];
  readonly fixtures: Fixture[];
}

/**
 * The doc's pieces with the moving ones `delta` away. In a copy drag the originals stay
 * and each gets a stand-in copy (id `previewCopyId(original)`) at the moved position;
 * fixtures are never copied, so they stay put.
 */
export function previewPieces(doc: WallDoc, moving: MovingPieces, delta: Delta): MovePreviewPieces {
  const ids = new Set(moving.ids);
  const items: GalleryItem[] = [];
  for (const item of itemList(doc)) {
    if (!ids.has(item.id)) items.push(item);
    else if (!moving.copy) items.push(itemMovedBy(item, delta));
    else items.push(item, { ...itemMovedBy(item, delta), id: previewCopyId(item.id) as GalleryItem['id'], locked: false });
  }
  const fixtures = fixtureList(doc).map((f) => (ids.has(f.id) && !moving.copy ? fixtureMovedBy(f, delta) : f));
  return { items, fixtures };
}

/**
 * The worst collision of each item with the moving pieces `delta` away, by item id.
 * With nothing moving, or nothing moved yet, these are the doc's own collisions.
 */
export function previewCollisions(doc: WallDoc, moving: MovingPieces | null, delta: Delta): Map<string, Severity> {
  if (moving === null || moving.ids.length === 0) return severityByItem(selectCollisions(doc));
  return severityByItem(collisionsWith(doc, previewPieces(doc, moving, delta)));
}

/**
 * `previewCollisions` for one drag, made once when it starts and called on every frame.
 * It gives the same answer, but only does the part of the work that a frame can change:
 * collisions among the pieces that stay put are worked out once, and each frame adds the
 * moving pieces against them, against the fixtures and trim, and against each other. With
 * 200 pieces on the wall that is some 200 comparisons a frame in place of 20,000 (spike S3).
 *
 * A drag that moves a fixture moves a keep-out, which can change any item's warning, so
 * that case does the whole computation each time. So does a wall with a shelf on it: what
 * sits on a shelf is judged by the shelf rule (`doc/collisions.ts`), which the short cut
 * does not know.
 *
 * An area moves alone. A layout area changes no warning; a keep-clear area changes which
 * pieces are in it, so that drag works the whole wall out again with the area moved.
 */
export function collisionPreviewer(doc: WallDoc, moving: MovingPieces): (delta: Delta) => Map<string, Severity> {
  const clear = moving.copy ? [] : moving.ids.flatMap((id) => (areaOf(doc, id)?.kind === 'clear' ? [id as AreaId] : []));
  if (clear.length > 0) {
    return (delta) => severityByItem(collisionsWith(withAreaRects(doc, clear, (r) => ({ ...r, x: r.x + delta.x, y: r.y + delta.y }) as Rect), {}));
  }
  const ids = new Set(moving.ids);
  const movesFixture = !moving.copy && moving.ids.some((id) => doc.fixtures[id as FixtureId] !== undefined);
  if (moving.ids.length === 0 || movesFixture || hasShelf(doc)) return (delta) => previewCollisions(doc, moving, delta);

  const all = itemList(doc);
  const statics = moving.copy ? all : all.filter((item) => !ids.has(item.id));
  const movers = all
    .filter((item) => ids.has(item.id))
    .map((item): GalleryItem => (moving.copy ? { ...item, id: previewCopyId(item.id) as GalleryItem['id'], locked: false } : item));
  const against = collisionsAgainst(doc, statics);
  return (delta) => against(movers.map((item) => itemMovedBy(item, delta)));
}

const hasShelf = (doc: WallDoc): boolean => Object.values(doc.items).some((item) => item.type === 'shelf');

/**
 * The collisions of the wall with `statics` where they are and some other items as given
 * on each call. What `statics` do to each other is worked out once; a call adds the given
 * items against them, against the fixtures and trim, and against each other.
 */
function collisionsAgainst(doc: WallDoc, statics: readonly GalleryItem[]): (changed: readonly GalleryItem[]) => Map<string, Severity> {
  const obstacles = selectKeepOuts(doc);
  const wall = wallBounds(doc.wall);
  const { minGap } = doc.constraints;
  const clear = selectClearAreas(doc);
  // The same rules as `collisionsWith`: anything beside a TV keeps the TV's clearance, and a piece in a keep-clear area is amber.
  const tvClearance = gapFromTv(minGap);
  const isTv = (item: GalleryItem): boolean => item.type === 'tv';
  const tvRule = (items: readonly GalleryItem[]): ((a: string, b: string) => number | undefined) => {
    const tvs = new Set<string>(items.filter(isTv).map((item) => item.id));
    return (a, b) => (tvs.has(a) || tvs.has(b) ? tvClearance : undefined);
  };
  /** A piece overlapping a keep-clear area, even by a sliver, is amber. */
  const inClear = (item: GalleryItem): boolean => clear.some((area) => separation(item.rect, area.rect) < 0);
  const mark = (out: Map<string, Severity>, id: string, severity: Severity): void => {
    if (severity === 'red' || !out.has(id)) out.set(id, severity);
  };
  const base = severityByItem(findCollisions(statics, obstacles, doc.constraints, wall, { pairGap: tvRule(statics) }));
  for (const item of statics) if (inClear(item)) mark(base, item.id, 'amber');

  return (changed) => {
    const out = new Map(base);
    const own = severityByItem(findCollisions(changed, obstacles, doc.constraints, wall, { pairGap: tvRule(changed) }));
    for (const [id, severity] of own) out.set(id, severity);
    for (const mover of changed) {
      if (inClear(mover)) mark(out, mover.id, 'amber');
      for (const other of statics) {
        const gap = separation(mover.rect, other.rect);
        if (gap >= (isTv(mover) || isTv(other) ? tvClearance : minGap)) continue;
        const severity: Severity = gap < 0 ? 'red' : 'amber';
        if (severity === 'red' || !out.has(mover.id)) out.set(mover.id, severity);
        if (severity === 'red' || !out.has(other.id)) out.set(other.id, severity);
      }
    }
    return out;
  };
}

/** The doc with each of the areas `ids` given the rect `to` makes of its own. */
function withAreaRects(doc: WallDoc, ids: readonly AreaId[], to: (rect: Rect) => Rect): WallDoc {
  const areas: Record<AreaId, LayoutAreaDoc> = { ...doc.areas };
  for (const id of ids) {
    const area = areas[id];
    if (area !== undefined) areas[id] = { ...area, rect: to(area.rect) };
  }
  return { ...doc, areas };
}

/**
 * The collisions of the wall with the item `id` at another rect, for a resize in flight:
 * made once when the drag starts and called with the preview rect on every frame. An
 * unknown id, or a layout area, gives the doc's own collisions; a keep-clear area being
 * resized changes which pieces are in it.
 */
export function resizeCollisionPreviewer(doc: WallDoc, id: string): (rect: Rect) => Map<string, Severity> {
  if (areaOf(doc, id)?.kind === 'clear') return (rect) => severityByItem(collisionsWith(withAreaRects(doc, [id as AreaId], () => rect), {}));
  const all = itemList(doc);
  const item = all.find((other) => other.id === id);
  if (item === undefined) return () => severityByItem(selectCollisions(doc));
  // With a shelf on the wall: the whole wall as the resize would leave it, a resized
  // shelf's pieces riding its top edge as they will when it is released.
  if (hasShelf(doc)) return (rect) => severityByItem(collisionsWith(doc, { items: itemList(withItemRect(doc, id, rect)) }));
  const against = collisionsAgainst(
    doc,
    all.filter((other) => other.id !== id),
  );
  return (rect) => against([{ ...item, rect }]);
}
