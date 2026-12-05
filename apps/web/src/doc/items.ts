/**
 * Reading and placing gallery items. Pure functions over the doc; the store actions, the
 * canvas and the panels all build on these.
 */
import { rect, separation, sx, wallBounds } from '@salon/geometry';
import { POSITION_QUANTUM, snapToQuantum } from './fixtures';
import { rotatedPoints } from './objects';
import { selectKeepOuts, selectLayoutArea } from './selectors';
import { gapFromTv } from './tv';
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

/** Every label in use: the pieces on the wall and those in My frames, not placed. */
const labelsInUse = (doc: WallDoc): Set<string> =>
  new Set([...Object.values(doc.items), ...Object.values(doc.unplaced)].map((item) => item.label));

/**
 * The label a new item gets: `Frame 1`, `Canvas 1`, `Mirror 1`…, numbered per type with the
 * lowest number no item of any type is already using, on the wall or in My frames.
 */
export function nextItemLabel(doc: WallDoc, type: ItemType): string {
  const used = labelsInUse(doc);
  const base = ITEM_TYPE_NAMES[type];
  let n = 1;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** `name` when no item (on the wall or in My frames) has that label, else `name 2`, `name 3` and so on. */
export function nextNamedLabel(doc: WallDoc, name: string): string {
  const used = labelsInUse(doc);
  if (!used.has(name)) return name;
  let n = 2;
  while (used.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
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

/**
 * `r` turned a quarter turn about its centre: width and height swapped. The exact corner
 * is a whole number of sixteenths whenever the two sides differ by an even number of
 * them, and then it is kept as it is, even where that is off the 1/8" grid (a piece at an
 * odd sixteenth, or sides 1/8" apart): rounding it to the grid is what used to leave a
 * piece 1/16" from where it started after two turns. Only when the sides differ by an odd
 * sixteenth is the exact corner half a sixteenth out, and only then is it rounded: left
 * and down on the way `to` 90°, right and up on the way back to 0°. So a second rotation
 * always puts the piece exactly where it started.
 */
export function rotatedRect(r: Rect, to: 0 | 90): Rect {
  const corner = (pos: number, size: number, turned: number): number => {
    // Twice the exact corner, so half-units stay whole.
    const target2 = 2 * pos + size - turned;
    // `+ 0` turns a -0 into 0.
    return (to === 90 ? Math.floor(target2 / 2) : Math.ceil(target2 / 2)) + 0;
  };
  return rect(corner(r.x, r.w, r.h), corner(r.y, r.h, r.w), r.h, r.w);
}

/** An item can be rotated unless it is a shelf, which only hangs one way, or a TV, which stays landscape. */
export function canRotate(item: Pick<GalleryItem, 'type'>): boolean {
  return item.type !== 'shelf' && item.type !== 'tv';
}

/**
 * The item turned a quarter turn (ITEM-1): its rect swapped about its centre and
 * `rotation` flipped between 0 and 90, so the renderers turn its content with it. A
 * frame's size preset names the same size either way up, so it stays. An object's polygon
 * points turn with it.
 */
export function rotatedItem<T extends GalleryItem>(item: T): T {
  const rotation = item.rotation === 0 ? 90 : 0;
  const turned = { ...item, rect: rotatedRect(item.rect, rotation), rotation };
  if (turned.type === 'object' && turned.points !== null) return { ...turned, points: rotatedPoints(turned.points, rotation) };
  return turned;
}

// ── Default placement for a piece added by clicking the library ────

/** How far each try of the fallback search moves along the wall: 1", on the 1/8" grid. */
export const PLACEMENT_STEP = 16;

/** True when `a` would hide `b` or sit square on it: same centre, or same top-left corner. */
function coincides(a: Rect, b: Rect): boolean {
  const sameCenter = 2 * a.x + a.w === 2 * b.x + b.w && 2 * a.y + a.h === 2 * b.y + b.h;
  const sameTopLeft = a.x === b.x && a.y + a.h === b.y + b.h;
  return sameCenter || sameTopLeft;
}

const clampInto = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

/** Something a new piece keeps `clearance` away from. */
interface Blocker {
  readonly rect: Rect;
  readonly clearance: number;
}

/**
 * The left edge nearest `startX`, from `minX` to `maxX` on the 1/8" grid, at which a `w` x `h`
 * piece with its bottom at `rowY` is at least its clearance from every blocker; null when
 * the row has no such place. A tie goes to the right.
 *
 * Each blocker that reaches into the row's band rules out one open stretch of left edges, so
 * the nearest free one is `startX` itself or the end of one of those stretches: only those
 * are tried, nearest first. That is what lands a piece at exactly the gap from its neighbor,
 * and it costs a few comparisons per piece on the wall, not a walk along it.
 */
function nearestClearX(startX: number, minX: number, maxX: number, rowY: number, w: number, h: number, blockers: readonly Blocker[]): number | null {
  // `separation` is the larger of the two axis gaps: a blocker far enough above or below never matters.
  const stretches: Array<readonly [number, number]> = [];
  for (const { rect: o, clearance } of blockers) {
    if (rowY < o.y + o.h + clearance && o.y < rowY + h + clearance) stretches.push([o.x - clearance - w, o.x + o.w + clearance]);
  }
  const free = (x: number): boolean => stretches.every(([from, to]) => x <= from || x >= to);
  if (free(startX)) return startX;
  const ends: number[] = [];
  for (const [from, to] of stretches) {
    const left = Math.floor(from / POSITION_QUANTUM) * POSITION_QUANTUM;
    const right = Math.ceil(to / POSITION_QUANTUM) * POSITION_QUANTUM;
    if (left >= minX && left <= maxX) ends.push(left);
    if (right >= minX && right <= maxX) ends.push(right);
  }
  ends.sort((a, b) => Math.abs(a - startX) - Math.abs(b - startX) || b - a);
  for (const x of ends) if (free(x)) return x + 0;
  return null;
}

/**
 * Where a piece added by a click goes. It starts centred on the layout area across the
 * wall and on `centerlineHeight` up it, held inside the layout area where it fits, on the
 * 1/8" grid. The spot it gets is the first of these that exists:
 *   1. the nearest spot to the start, along the row, that is outside every door, window and
 *      fixture's clearance AND at least the minimum gap from every piece already on the
 *      wall, locked or not, and from every TV, locked or not, the larger `TV_CLEARANCE`. So
 *      pieces added one after another tile outward from the middle at the minimum gap (the
 *      second beside the first, the third on its other side), and a new piece does not start
 *      out with a collision mark;
 *   2. failing that (the wall is full), the old rule: outside every wall feature's clearance,
 *      the minimum gap from every LOCKED piece (one that is already hanging, like a mounted
 *      TV; from a TV, `TV_CLEARANCE`), and not square on top of a piece already there (same
 *      centre or same top-left corner);
 *   3. failing that, at least off every door, window, fixture and locked piece, and not
 *      square on a piece.
 * When the row along the centerline has no such spot (a busy wall: doors, a window and a
 * TV can take all of it), the same search goes on along the rows above and below it, nearest
 * first, each one the piece's height plus the minimum gap from the last, as far as the
 * layout area goes. Each rule is tried on every row before the next is tried on any. Rules 2
 * and 3 look along a row a step of 1" at a time: right as far as the layout area goes, then
 * from the area's left edge back up to the start.
 * If every row is taken, it goes at the starting spot: nothing ever refuses a piece (A-7).
 * Trim is left to the collision warnings, since no sideways step gets a piece off a band. Stairs
 * are kept clear like any feature, though their keep-outs are kind 'trim': a step sideways does
 * get a piece off a flight.
 */
export function defaultItemRect(doc: WallDoc, w: Sx, h: Sx): Rect {
  const wall = wallBounds(doc.wall);
  const area = selectLayoutArea(doc) ?? wall;
  const minX = area.x;
  const maxX = Math.max(area.x, area.x + area.w - w);
  const centred = gridCornerForCenter({ x: area.x + area.w / 2, y: doc.constraints.centerlineHeight }, w, h);
  const minY = area.y;
  const maxY = Math.max(area.y, area.y + area.h - h);
  const y = snapToQuantum(clampInto(centred.y, minY, maxY));
  const startX = snapToQuantum(clampInto(centred.x, minX, maxX));

  const items = Object.values(doc.items);
  const pieces = items.map((item) => item.rect);
  const { minGap } = doc.constraints;
  // The centerline row, then the rows above and below it, nearest first.
  const rowStep = h + minGap;
  const ys: number[] = [y];
  for (let k = 1; rowStep > 0 && (y + k * rowStep <= maxY || y - k * rowStep >= minY); k++) {
    if (y + k * rowStep <= maxY) ys.push(y + k * rowStep);
    if (y - k * rowStep >= minY) ys.push(y - k * rowStep);
  }
  const features: Blocker[] = selectKeepOuts(doc)
    .filter((o) => o.kind !== 'trim' || o.id.startsWith('stairs:'))
    .map((o) => ({ rect: o.rect, clearance: o.clearance }));

  // What a piece keeps from one already there: the minimum gap, or from a TV its larger clearance.
  const pieceBlocker = (item: GalleryItem): Blocker => ({ rect: item.rect, clearance: item.type === 'tv' ? gapFromTv(minGap) : minGap });

  // 1. Clear of every wall feature and the minimum gap (from a TV, its clearance) from every piece.
  const everything: Blocker[] = [...features, ...items.map(pieceBlocker)];
  for (const rowY of ys) {
    const x = nearestClearX(startX, minX, maxX, rowY, w, h, everything);
    if (x !== null) return rect(sx(x), sx(rowY), w, h);
  }

  // 2 and 3. Right from the start to the end of the area, then from its left edge up to the start.
  const xs: number[] = [];
  for (let x: number = startX; x <= maxX; x += PLACEMENT_STEP) xs.push(x);
  for (let x = Math.ceil(minX / POSITION_QUANTUM) * POSITION_QUANTUM; x < startX; x += PLACEMENT_STEP) xs.push(x);
  const blockers: Blocker[] = [...features, ...items.filter((item) => item.locked).map(pieceBlocker)];
  const offPieces = (r: Rect): boolean => !pieces.some((p) => coincides(r, p));
  const tests: Array<(r: Rect) => boolean> = [
    (r) => offPieces(r) && blockers.every((o) => separation(r, o.rect) >= o.clearance),
    (r) => offPieces(r) && blockers.every((o) => separation(r, o.rect) >= 0),
  ];
  for (const clear of tests) {
    for (const rowY of ys) {
      for (const x of xs) {
        const here = rect(sx(x), sx(rowY), w, h);
        if (clear(here)) return here;
      }
    }
  }
  return rect(startX, y, w, h);
}
