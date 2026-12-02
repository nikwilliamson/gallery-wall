/**
 * Shelves as containers (ITEM-6, LAYOUT-12; docs/PLAN.md row A-12). Pure functions over the
 * doc: nothing here changes the doc it is given, and every doc these return passes
 * `parseDoc`.
 *
 * The model (no schema change): a piece on a shelf names the shelf in `parentId`, and the
 * shelf lists its pieces in `childIds`, left to right. A piece keeps its own absolute rect
 * whether it is on a shelf or not.
 *
 * THE RULE. A piece sits on a shelf when
 *   1. it is a frame, a canvas, a mirror or an object, and is in no group;
 *   2. its bottom edge is exactly on the shelf's top edge; and
 *   3. its horizontal span overlaps the shelf's by at least half the piece's own width.
 * A piece that meets the rule for a shelf is that shelf's child; a piece that meets it for
 * none is on the wall. `settleShelves` makes the doc say so, and every action that moves,
 * resizes, adds, copies or ungroups a piece runs it in the same commit: that is how
 * dropping a piece on a shelf adopts it, and dragging it off releases it. Where two
 * shelves both qualify (they meet end to end under the piece), the piece stays on the one
 * it is already on; otherwise it goes to the one it overlaps more, then the lower id.
 *
 * What follows from the rule:
 *  - a shelf's children move with it (`carriedIds`): by as much as the shelf moves, and up
 *    or down with its top surface when its thickness changes;
 *  - a locked piece is never moved, so a shelf with a locked piece on it stays where it is
 *    (`isEffectivelyLocked` in `doc/groups.ts`), as a group with a locked member does. That
 *    holds however the piece came to be on the shelf, a shelf slid under it included;
 *  - a shelf made shorter drops the pieces it no longer holds by half; one that still sits
 *    on it but pokes past its end "overhangs" (`shelfOverhang`), which is an amber warning;
 *  - a piece on a locked shelf is held by it (`isEffectivelyLocked` in `doc/groups.ts`);
 *  - TVs, shelves and grouped pieces never sit on a shelf. A shelf may be in a group; its
 *    children are not members of that group, they just go where the shelf goes.
 *
 * BRACKETS. Hang hardware is v1.1, but a shelf's bracket positions are a property of the
 * shelf (PRD) and the plan stores them as `hangPoints` of kind 'bracket' (section 5). This
 * is the ONLY use of `hangPoints` in v1: every other piece's list is empty.
 */
import { sx } from '@salon/geometry';
import { formatDocLength } from './display';
import type { GalleryItem, HangPoint, ItemId, Rect, ShelfItem, Sx, UnitSystem, WallDoc } from './types';

// ── Lookups ───────────────────────────────────────────────────────

function itemOf(doc: WallDoc, id: string): GalleryItem | undefined {
  return Object.hasOwn(doc.items, id) ? doc.items[id as ItemId] : undefined;
}

/** The shelf `id` names, or undefined. */
export function shelfOf(doc: WallDoc, id: string | null): ShelfItem | undefined {
  const item = id === null ? undefined : itemOf(doc, id);
  return item?.type === 'shelf' ? item : undefined;
}

/** The shelf the item `id` sits on, or undefined. */
export function parentShelf(doc: WallDoc, id: string): ShelfItem | undefined {
  return shelfOf(doc, itemOf(doc, id)?.parentId ?? null);
}

/** Every shelf on the wall, back to front. */
export function shelvesOf(items: readonly GalleryItem[]): ShelfItem[] {
  return items.filter((item): item is ShelfItem => item.type === 'shelf');
}

/** The pieces on the shelf, left to right (`childIds`). Empty for anything that is not a shelf. */
export function shelfChildren(doc: WallDoc, shelfId: string): GalleryItem[] {
  const shelf = shelfOf(doc, shelfId);
  if (shelf === undefined) return [];
  return shelf.childIds.flatMap((id) => {
    const child = itemOf(doc, id);
    return child === undefined ? [] : [child];
  });
}

/**
 * The ids of the pieces that go wherever the items `ids` go: the children of every shelf
 * among them, left out where they are in `ids` already. In shelf order.
 */
export function carriedIds(doc: WallDoc, ids: readonly string[]): ItemId[] {
  const named = new Set(ids);
  const out: ItemId[] = [];
  for (const id of ids) {
    for (const child of shelfChildren(doc, id)) {
      if (named.has(child.id)) continue;
      named.add(child.id);
      out.push(child.id);
    }
  }
  return out;
}

/** The items with the pieces their shelves carry added after them. No item twice. */
export function withCarried(doc: WallDoc, items: readonly GalleryItem[]): GalleryItem[] {
  const ids = items.map((item) => item.id);
  return [...items, ...carriedIds(doc, ids).flatMap((id) => doc.items[id] ?? [])];
}

// ── The rule ──────────────────────────────────────────────────────

/** Rule 1: the kinds of piece a shelf holds, and never one that is in a group. */
export function canSitOnShelf(item: Pick<GalleryItem, 'type' | 'groupId'>): boolean {
  return item.groupId === null && (item.type === 'frame' || item.type === 'canvas' || item.type === 'mirror' || item.type === 'object');
}

/** How much of the piece's width is over the shelf. */
export function shelfOverlap(piece: Rect, shelf: Rect): number {
  return Math.max(0, Math.min(piece.x + piece.w, shelf.x + shelf.w) - Math.max(piece.x, shelf.x));
}

/** Rules 2 and 3: the bottom edge is on the shelf's top, and at least half the piece's width is over the shelf. */
export function sitsOn(piece: Rect, shelf: Rect): boolean {
  if (piece.y !== shelf.y + shelf.h) return false;
  const overlap = shelfOverlap(piece, shelf);
  return overlap > 0 && 2 * overlap >= piece.w;
}

/**
 * The shelf this piece sits on by the rule, or null: the one it is already on if that
 * still holds it, else the one it overlaps most, else the lower id.
 */
export function restingShelf(item: GalleryItem, shelves: readonly ShelfItem[]): ShelfItem | null {
  if (!canSitOnShelf(item)) return null;
  let best: ShelfItem | null = null;
  let bestOverlap = 0;
  for (const shelf of shelves) {
    if (shelf.id === item.id || !sitsOn(item.rect, shelf.rect)) continue;
    if (shelf.id === item.parentId) return shelf;
    const overlap = shelfOverlap(item.rect, shelf.rect);
    if (best === null || overlap > bestOverlap || (overlap === bestOverlap && shelf.id < best.id)) {
      best = shelf;
      bestOverlap = overlap;
    }
  }
  return best;
}

/** How far a piece pokes past the end of the shelf it is on: the larger of the two ends, 0 when it is within the shelf. */
export function shelfOverhang(piece: Rect, shelf: Rect): Sx {
  return sx(Math.max(0, shelf.x - piece.x, piece.x + piece.w - (shelf.x + shelf.w)));
}

const sameIds = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * The doc with `parentId` and `childIds` saying what the rule says: every piece that sits
 * on a shelf is its child, no other piece is anyone's, and each shelf lists its children
 * left to right (by left edge, then center, then id). A piece that comes onto a shelf
 * gives up its hang points (A-12). Nothing moves. The same doc back when it already agrees.
 */
export function settleShelves(doc: WallDoc): WallDoc {
  const all = Object.values(doc.items);
  const shelves = shelvesOf(all);
  let items: Record<ItemId, GalleryItem> | null = null;
  const put = (item: GalleryItem): void => {
    items ??= { ...doc.items };
    items[item.id] = item;
  };

  const children = new Map<string, GalleryItem[]>(shelves.map((shelf) => [shelf.id, []]));
  for (const item of all) {
    const parentId = restingShelf(item, shelves)?.id ?? null;
    let next = item;
    if (item.parentId !== parentId) {
      next = parentId !== null && item.type !== 'shelf' ? { ...item, parentId, hangPoints: [] } : { ...item, parentId };
      put(next);
    }
    if (parentId !== null) children.get(parentId)?.push(next);
  }
  for (const shelf of shelves) {
    const order = (children.get(shelf.id) ?? [])
      .sort((a, b) => a.rect.x - b.rect.x || 2 * a.rect.x + a.rect.w - (2 * b.rect.x + b.rect.w) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((child) => child.id);
    if (sameIds(order, shelf.childIds)) continue;
    // The shelf itself may have been replaced above (a shelf never has a parent).
    const current = (items?.[shelf.id] ?? shelf) as ShelfItem;
    put({ ...current, childIds: order });
  }
  return items === null ? doc : { ...doc, items };
}

/**
 * The doc with the item `id` at `rect`, and everything that follows from that:
 *  - a shelf takes its children along: across by as far as it moved (when its length did
 *    not change: making a shelf longer or shorter leaves the pieces on it where they are),
 *    and up or down by as far as its top surface moved;
 *  - a shelf whose length changed has its brackets moved in proportion, and one whose
 *    thickness changed has their drop follow it;
 *  - then the rule is applied, so a piece moved onto a shelf is adopted, one moved off is
 *    released, and a shorter shelf lets go of what it no longer holds.
 * Locks are the caller's business (`isEffectivelyLocked` holds a shelf that has a locked
 * piece on it), with one exception kept here as the last line of defence: a locked child
 * is never carried. A shelf moved out from under one leaves it on the wall.
 */
export function withItemRect(doc: WallDoc, id: string, rect: Rect): WallDoc {
  const item = itemOf(doc, id);
  if (item === undefined) return doc;
  const from = item.rect;
  if (from.x === rect.x && from.y === rect.y && from.w === rect.w && from.h === rect.h) return doc;
  const items = { ...doc.items };
  if (item.type !== 'shelf') {
    items[item.id] = { ...item, rect: { ...rect } };
    return settleShelves({ ...doc, items });
  }
  const dx = rect.w === from.w ? rect.x - from.x : 0;
  const dy = rect.y + rect.h - (from.y + from.h);
  items[item.id] = { ...item, rect: { ...rect }, hangPoints: resizedBrackets(item.hangPoints, from, rect) };
  if (dx !== 0 || dy !== 0) {
    for (const child of shelfChildren(doc, item.id)) {
      if (child.locked) continue;
      items[child.id] = { ...child, rect: { ...child.rect, x: sx(child.rect.x + dx), y: sx(child.rect.y + dy) } };
    }
  }
  return settleShelves({ ...doc, items });
}

/** The doc with every item in `ids` moved by `delta`, once each, and then settled. Carrying is the caller's business. */
export function withItemsMoved(doc: WallDoc, ids: readonly string[], delta: { readonly x: number; readonly y: number }): WallDoc {
  if (delta.x === 0 && delta.y === 0) return doc;
  const items = { ...doc.items };
  let moved = false;
  for (const id of new Set(ids)) {
    const item = itemOf(doc, id);
    if (item === undefined) continue;
    items[item.id] = { ...item, rect: { ...item.rect, x: sx(item.rect.x + delta.x), y: sx(item.rect.y + delta.y) } };
    moved = true;
  }
  return moved ? settleShelves({ ...doc, items }) : doc;
}

// ── Brackets ──────────────────────────────────────────────────────

export const MIN_BRACKETS = 2;
export const MAX_BRACKETS = 4;
/** How far in from each end the outer brackets start: 4". */
export const DEFAULT_BRACKET_INSET: Sx = sx(64);
/** From this length up a new shelf gets a third bracket, in the middle: 48". */
export const THREE_BRACKET_LENGTH: Sx = sx(768);

/** How many brackets a new shelf of this length gets: two, or three from 48" up. */
export function defaultBracketCount(length: number): number {
  return length >= THREE_BRACKET_LENGTH ? 3 : 2;
}

/** The largest end inset a shelf of this length takes: the two outer brackets must not meet. */
export function maxBracketInset(length: number): Sx {
  return sx(Math.max(0, Math.ceil(length / 2) - 1));
}

/**
 * Where `count` brackets go along a shelf `length` long: the outer two `inset` from each
 * end, the rest evenly between them, each to the nearest sixteenth, measured from the
 * shelf's left end. `count` is held to 2..4 and `inset` to what the shelf allows.
 */
export function bracketPositions(length: number, count: number, inset: number): Sx[] {
  const n = Math.min(MAX_BRACKETS, Math.max(MIN_BRACKETS, Math.round(count)));
  const from = Math.min(Math.max(0, inset), maxBracketInset(length));
  const span = length - 2 * from;
  return Array.from({ length: n }, (_, i) => sx(from + Math.round((span * i) / (n - 1))));
}

/**
 * A shelf's brackets as hang points (A-3): `x` from the shelf's left end, `drop` the
 * shelf's thickness (a bracket bears on the underside), and no nail rise.
 */
export function shelfBrackets(length: number, thickness: number, count: number, inset: number): HangPoint[] {
  return bracketPositions(length, count, inset).map((x) => ({ kind: 'bracket', x, drop: sx(thickness), nailRise: sx(0) }));
}

/** The brackets a new shelf of this size gets. */
export function defaultBrackets(length: number, thickness: number): HangPoint[] {
  return shelfBrackets(length, thickness, defaultBracketCount(length), DEFAULT_BRACKET_INSET);
}

/** The shelf's bracket positions from its left end, left to right. */
export function bracketXs(shelf: Pick<ShelfItem, 'hangPoints'>): Sx[] {
  return shelf.hangPoints
    .filter((point) => point.kind === 'bracket')
    .map((point) => point.x)
    .sort((a, b) => a - b);
}

/** How many brackets the shelf has, and how far in from its left end the first is. */
export function bracketSpec(shelf: Pick<ShelfItem, 'hangPoints'>): { count: number; inset: Sx } {
  const xs = bracketXs(shelf);
  return { count: xs.length, inset: xs[0] ?? DEFAULT_BRACKET_INSET };
}

/**
 * The hang points of a shelf that went from `from` to `to`: bracket positions keep their
 * proportion along a length that changed (to the nearest sixteenth), and a drop that was
 * the old thickness becomes the new one. Other kinds are passed through.
 */
export function resizedBrackets(points: readonly HangPoint[], from: Pick<Rect, 'w' | 'h'>, to: Pick<Rect, 'w' | 'h'>): HangPoint[] {
  if (from.w === to.w && from.h === to.h) return points as HangPoint[];
  return points.map((point) => {
    if (point.kind !== 'bracket') return point;
    const x = from.w === to.w || from.w === 0 ? point.x : sx(Math.round((point.x * to.w) / from.w));
    const drop = point.drop === from.h ? sx(to.h) : point.drop;
    return { ...point, x, drop };
  });
}

// ── Row along the shelf ───────────────────────────────────────────

/** Why "Arrange pieces along the shelf" cannot run right now, as a sentence, or null when it can. */
export function shelfArrangeBlocked(doc: WallDoc, shelfId: string, locked: boolean): string | null {
  const children = shelfChildren(doc, shelfId);
  if (children.length === 0) return 'Nothing is on this shelf yet. Drag a piece onto its top edge.';
  if (locked) return 'This shelf is locked, so its pieces stay where they are.';
  if (children.every((child) => child.locked)) return 'Every piece on this shelf is locked.';
  return null;
}

export interface ShelfFitMessage {
  readonly text: string;
  /** The label of the button that arranges with the gap that fits, when there is one. */
  readonly gapAction: string | null;
}

/** A run along the shelf that did not fit, in plain words. */
export function describeShelfFit(
  failure: { readonly reason: 'overflow' | 'blocked'; readonly overflowW: Sx; readonly pieces: number; readonly gap: Sx; readonly gapThatFits: Sx | null },
  unit: UnitSystem,
): ShelfFitMessage {
  const gapAction = failure.gapThatFits === null ? null : `Use a ${formatDocLength(failure.gapThatFits, unit)} gap`;
  if (failure.reason === 'blocked') {
    return { text: 'The pieces would fit the shelf, but something above it is in the way.', gapAction };
  }
  const these = failure.pieces === 1 ? 'This piece needs' : 'These pieces need';
  return {
    text: `${these} ${formatDocLength(failure.overflowW, unit)} more length than the shelf has at a ${formatDocLength(failure.gap, unit)} gap.`,
    gapAction,
  };
}
