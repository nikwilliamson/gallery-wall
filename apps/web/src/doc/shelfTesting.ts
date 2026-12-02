/** Test support for shelves: a wall with a shelf and pieces set on it. Not used by the app. */
import { inches, rect, sx } from '@salon/geometry';
import { createCanvas, createEmptyDoc, createFrame, createObject, createShelf, createTv } from './defaults';
import { itemId } from './layoutTesting';
import { parseDoc } from './schema';
import { settleShelves } from './shelves';
import type { GalleryItem, ShelfItem, WallDoc } from './types';

/** Sixteenths per inch, spelled out where a test works in wall units. */
export const IN = 16;

/** The doc with the items added, front-most last, and the shelf rule applied. */
export function withItems(doc: WallDoc, items: readonly GalleryItem[]): WallDoc {
  const next: WallDoc = { ...doc, items: { ...doc.items }, itemOrder: [...doc.itemOrder] };
  for (const item of items) {
    next.items[item.id] = item;
    next.itemOrder.push(item.id);
  }
  return settleShelves(next);
}

/** A shelf 36" long and 3/4" thick with its left end at `x` inches and its TOP at `top` inches. */
export function shelfAt(id: string, x: number, top: number, length = 36): ShelfItem {
  return createShelf(rect(inches(x), inches(top) - 12, inches(length), 12), { id: itemId(id), label: `Shelf ${id}` });
}

/** A frame `w` x `h` inches with its left edge at `x` and its bottom edge at `bottom`, in inches. */
export function frameAt(id: string, x: number, bottom: number, w = 5, h = 7): GalleryItem {
  return createFrame(rect(inches(x), inches(bottom), inches(w), inches(h)), { id: itemId(id), label: `Frame ${id}`, frameWidth: sx(8) });
}

export const canvasAt = (id: string, x: number, bottom: number, w = 8, h = 8): GalleryItem =>
  createCanvas(rect(inches(x), inches(bottom), inches(w), inches(h)), { id: itemId(id), label: `Canvas ${id}` });

export const objectAt = (id: string, x: number, bottom: number, w = 6, h = 6): GalleryItem =>
  createObject(rect(inches(x), inches(bottom), inches(w), inches(h)), { id: itemId(id), label: `Object ${id}`, shape: 'circle' });

export const tvAt = (id: string, x: number, bottom: number): GalleryItem => createTv(rect(inches(x), inches(bottom), inches(20), inches(12)), { id: itemId(id), label: `TV ${id}` });

/**
 * A bare 144" x 96" wall with shelf `s` (36" long, top at 40", from 50" to 86") and three
 * 5 x 7 frames standing on it: `a` at 52", `b` at 60", `c` at 70". A fourth, `loose`, hangs
 * well clear at 20", 60".
 */
export function shelfWall(): WallDoc {
  return withItems(createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' }), [shelfAt('s', 50, 40), frameAt('a', 52, 40), frameAt('b', 60, 40), frameAt('c', 70, 40), frameAt('loose', 20, 60)]);
}

/** Fails the test with the schema's own messages when the doc is not one `parseDoc` accepts. */
export function expectValid(doc: WallDoc): void {
  const parsed = parseDoc(JSON.parse(JSON.stringify(doc)));
  if (!parsed.ok) throw new Error(`invalid doc:\n${parsed.errors.join('\n')}`);
}

/** Every shelf's `childIds`, by shelf id. */
export function childIdsOf(doc: WallDoc): Record<string, string[]> {
  return Object.fromEntries(
    Object.values(doc.items)
      .filter((item): item is ShelfItem => item.type === 'shelf')
      .map((shelf) => [shelf.id, [...shelf.childIds]]),
  );
}

/** Each named item's `parentId`. */
export function parentsOf(doc: WallDoc, ids: readonly string[]): Array<string | null> {
  return ids.map((id) => doc.items[itemId(id)]?.parentId ?? null);
}
