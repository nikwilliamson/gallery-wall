/**
 * Reading and placing gallery items. Pure functions over the doc; the store actions, the
 * canvas and the panels all build on these.
 */
import { rect, separation, sx, wallBounds } from '@salon/geometry';
import { POSITION_QUANTUM, snapToQuantum } from './fixtures';
import { selectKeepOuts, selectLayoutArea } from './selectors';
import type { GalleryItem, ItemType, Pt, Rect, Sx, WallDoc } from './types';

/** What each type of item is called, in sentence case. Also the base of its default label. */
export const ITEM_TYPE_NAMES: Record<ItemType, string> = {
  frame: 'Frame',
  canvas: 'Canvas',
  mirror: 'Mirror',
  tv: 'TV',
  shelf: 'Shelf',
  object: 'Object',
};

/** The doc's items back to front (`itemOrder`), skipping any id with no item behind it. */
export function itemList(doc: WallDoc): GalleryItem[] {
  const out: GalleryItem[] = [];
  for (const id of doc.itemOrder) {
    const item = doc.items[id];
    if (item !== undefined) out.push(item);
  }
  return out;
}

/** The same item `delta` away (wall units, +y up). Locks are the caller's business. */
export function itemMovedBy<T extends GalleryItem>(item: T, delta: { readonly x: number; readonly y: number }): T {
  return { ...item, rect: { ...item.rect, x: sx(item.rect.x + delta.x), y: sx(item.rect.y + delta.y) } };
}

/** What to call an item: its label, or its type if the label is empty (an imported doc). */
export function itemName(item: Pick<GalleryItem, 'label' | 'type'>): string {
  return item.label === '' ? ITEM_TYPE_NAMES[item.type] : item.label;
}

/**
 * The label a new item gets: `Frame 1`, `Canvas 1`, `Mirror 1`…, numbered per type with the
 * lowest number no item of any type is already using.
 */
export function nextItemLabel(doc: WallDoc, type: ItemType): string {
  const used = new Set(Object.values(doc.items).map((item) => item.label));
  const base = ITEM_TYPE_NAMES[type];
  let n = 1;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** The left/bottom corner, on the 1/8" grid, that centres a `w` x `h` box on `center`. */
export function gridCornerForCenter(center: { readonly x: number; readonly y: number }, w: Sx, h: Sx): Pt {
  // `+ 0` turns a rounded -0 into 0, so a corner at the origin compares equal to one typed there.
  return { x: sx(snapToQuantum(center.x - w / 2) + 0), y: sx(snapToQuantum(center.y - h / 2) + 0) };
}

/** `r` resized to `w` x `h` about its centre, with the corner back on the 1/8" grid. */
export function resizedAboutCenter(r: Rect, w: Sx, h: Sx): Rect {
  const corner = gridCornerForCenter({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, w, h);
  return rect(corner.x, corner.y, w, h);
}

/** Width and height swapped about the centre: portrait to landscape and back. */
export function swappedOrientation(r: Rect): Rect {
  return resizedAboutCenter(r, r.h, r.w);
}

// ── Default placement for a piece added by clicking the library ────

/** How far each try moves along the wall while looking for a clear spot: 1", on the 1/8" grid. */
export const PLACEMENT_STEP = 16;

/** True when `a` would hide `b` or sit square on it: same centre, or same top-left corner. */
function coincides(a: Rect, b: Rect): boolean {
  const sameCenter = 2 * a.x + a.w === 2 * b.x + b.w && 2 * a.y + a.h === 2 * b.y + b.h;
  const sameTopLeft = a.x === b.x && a.y + a.h === b.y + b.h;
  return sameCenter || sameTopLeft;
}

const clampInto = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

/**
 * Where a piece added by a click goes. It starts centred on the layout area across the
 * wall and on `centerlineHeight` up it, held inside the layout area where it fits, on the
 * 1/8" grid. From there it looks along the wall for a clear spot, a step of 1" at a time:
 * right as far as the layout area goes, then from the area's left edge back up to where it
 * started. The first spot wins that is
 *   1. outside every door, window and fixture's clearance, and not square on top of a piece
 *      already there (same centre or same top-left corner); failing that,
 *   2. at least off every door, window and fixture, and not square on a piece.
 * If the whole row is taken, it goes at the starting spot: nothing ever refuses a piece (A-7).
 * Trim is left to the collision warnings, since no sideways step gets a piece off a band.
 */
export function defaultItemRect(doc: WallDoc, w: Sx, h: Sx): Rect {
  const wall = wallBounds(doc.wall);
  const area = selectLayoutArea(doc) ?? wall;
  const minX = area.x;
  const maxX = Math.max(area.x, area.x + area.w - w);
  const centred = gridCornerForCenter({ x: area.x + area.w / 2, y: doc.constraints.centerlineHeight }, w, h);
  const y = snapToQuantum(clampInto(centred.y, area.y, Math.max(area.y, area.y + area.h - h)));
  const startX = snapToQuantum(clampInto(centred.x, minX, maxX));

  // Right from the start to the end of the area, then from its left edge up to the start.
  const xs: number[] = [];
  for (let x: number = startX; x <= maxX; x += PLACEMENT_STEP) xs.push(x);
  for (let x = Math.ceil(minX / POSITION_QUANTUM) * POSITION_QUANTUM; x < startX; x += PLACEMENT_STEP) xs.push(x);

  const pieces = Object.values(doc.items).map((item) => item.rect);
  const blockers = selectKeepOuts(doc).filter((o) => o.kind !== 'trim');
  const offPieces = (r: Rect): boolean => !pieces.some((p) => coincides(r, p));
  const tests: Array<(r: Rect) => boolean> = [
    (r) => offPieces(r) && blockers.every((o) => separation(r, o.rect) >= o.clearance),
    (r) => offPieces(r) && blockers.every((o) => separation(r, o.rect) >= 0),
  ];
  for (const clear of tests) {
    for (const x of xs) {
      const here = rect(x, y, w, h);
      if (clear(here)) return here;
    }
  }
  return rect(startX, y, w, h);
}
