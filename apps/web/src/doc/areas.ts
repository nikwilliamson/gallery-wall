/**
 * Reading and editing layout areas and keep-clear areas. Pure functions over the doc, like
 * `doc/fixtures.ts`; the store actions (`store/actions/areas.ts`) build on them. An edit
 * that changes nothing returns the very doc it was given, so a caller can tell.
 */
import { inches, overlaps, rect, sx, wallBounds } from '@salon/geometry';
import { snapToQuantum } from './fixtures';
import { outermostGroup, unitOf, withoutPositionRef } from './groups';
import { newAreaId, type IdGenerator } from './ids';
import { MAX_LABEL_LENGTH } from './limits';
import { selectLayoutArea } from './selectors';
import { parentShelf } from './shelves';
import type { AreaId, ItemId, LayoutAreaDoc, LayoutMode, Pt, Rect, Sx, WallDoc } from './types';

/** An area is never narrower or shorter than this: 12". */
export const MIN_AREA_SIDE: Sx = inches(12);

/** A new area is this wide and tall where the wall has room: 48" x 36". */
const DEFAULT_AREA_WIDTH: Sx = inches(48);
const DEFAULT_AREA_HEIGHT: Sx = inches(36);

export type AreaKind = LayoutAreaDoc['kind'];

const BASE_NAMES: Record<AreaKind, string> = { layout: 'Area', clear: 'Keep clear' };

// ── Reading ───────────────────────────────────────────────────────

/** The doc's areas in `areaOrder`. */
export function areaList(doc: WallDoc): LayoutAreaDoc[] {
  return doc.areaOrder.flatMap((id) => {
    const area = areaOf(doc, id);
    return area === undefined ? [] : [area];
  });
}

/** The areas that gather pieces and are arranged, in order. */
export function layoutAreas(doc: WallDoc): LayoutAreaDoc[] {
  return areaList(doc).filter((area) => area.kind === 'layout');
}

/** The keep-clear areas, in order. */
export function clearAreas(doc: WallDoc): LayoutAreaDoc[] {
  return areaList(doc).filter((area) => area.kind === 'clear');
}

/** The area `id` names, or undefined (own properties only). */
export function areaOf(doc: WallDoc, id: string): LayoutAreaDoc | undefined {
  return Object.hasOwn(doc.areas, id) ? doc.areas[id as AreaId] : undefined;
}

/** `Area 1`, `Area 2`, ... (or `Keep clear 1`...): the first number no area uses yet. */
export function uniqueAreaName(doc: WallDoc, kind: AreaKind): string {
  const used = new Set(areaList(doc).map((area) => area.name));
  let n = 1;
  while (used.has(`${BASE_NAMES[kind]} ${n}`)) n++;
  return `${BASE_NAMES[kind]} ${n}`;
}

// ── Placing ───────────────────────────────────────────────────────

/** `r` with whole 1/8" values, at least `MIN_AREA_SIDE` each way and wholly on the wall. */
function onWall(doc: WallDoc, r: Rect): Rect {
  const wall = wallBounds(doc.wall);
  const fit = (start: number, length: number, lo: number, extent: number): [Sx, Sx] => {
    const min = Math.min(MIN_AREA_SIDE, extent);
    const from = Math.max(snapToQuantum(start), lo);
    const to = Math.min(snapToQuantum(start + length), lo + extent);
    const size = Math.max(to - from, min);
    return [sx(Math.min(from, lo + extent - size)), sx(size)];
  };
  const [x, w] = fit(r.x, r.w, wall.x, wall.w);
  const [y, h] = fit(r.y, r.h, wall.y, wall.h);
  return rect(x, y, w, h);
}

/**
 * Where a new area goes: 48" x 36", centered across the wall on the centerline height (to
 * the nearest 1/8": the middle of a wall an odd number of sixteenths wide is not a whole
 * sixteenth), moved and shrunk to lie inside the layout area (`selectLayoutArea`), or the
 * wall where that is empty.
 */
export function defaultAreaRect(doc: WallDoc): Rect {
  const bounds = selectLayoutArea(doc) ?? wallBounds(doc.wall);
  const w = Math.min(DEFAULT_AREA_WIDTH, bounds.w);
  const h = Math.min(DEFAULT_AREA_HEIGHT, bounds.h);
  const wall = wallBounds(doc.wall);
  const cx = wall.x + wall.w / 2;
  const cy = doc.constraints.centerlineHeight;
  const x = Math.min(Math.max(snapToQuantum(cx - w / 2), bounds.x), bounds.x + bounds.w - w);
  const y = Math.min(Math.max(snapToQuantum(cy - h / 2), bounds.y), bounds.y + bounds.h - h);
  return onWall(doc, rect(x, y, w, h));
}

/**
 * A new area of `kind`. The rect (default: `defaultAreaRect`) is put on the 1/8" grid and
 * kept on the wall. The name defaults to the first free "Area n" or "Keep clear n". It is
 * not in the doc yet: `withArea` adds it.
 */
export function createArea(
  doc: WallDoc,
  kind: AreaKind,
  area?: Rect,
  name?: string,
  generate?: IdGenerator,
): LayoutAreaDoc {
  const trimmed = name?.trim() ?? '';
  return {
    id: newAreaId(generate),
    name: trimmed === '' ? uniqueAreaName(doc, kind) : trimmed.slice(0, MAX_LABEL_LENGTH),
    rect: onWall(doc, area ?? defaultAreaRect(doc)),
    kind,
    layoutMode: null,
    layoutSeed: 1,
    gap: null,
  };
}

/** The doc with `area` added at the end of `areaOrder`. An id already in use changes nothing. */
export function withArea(doc: WallDoc, area: LayoutAreaDoc): WallDoc {
  if (areaOf(doc, area.id) !== undefined) return doc;
  return { ...doc, areas: { ...doc.areas, [area.id]: area }, areaOrder: [...doc.areaOrder, area.id] };
}

const sameRect = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function withChanged(doc: WallDoc, id: string, change: (area: LayoutAreaDoc) => LayoutAreaDoc): WallDoc {
  const area = areaOf(doc, id);
  if (area === undefined) return doc;
  const next = change(area);
  const same = (Object.keys(next) as Array<keyof LayoutAreaDoc>).every((key) =>
    key === 'rect' ? sameRect(next.rect, area.rect) : next[key] === area[key],
  );
  return same ? doc : { ...doc, areas: { ...doc.areas, [area.id]: next } };
}

/** The area with its left/bottom corner at `origin` (on the 1/8" grid), kept on the wall. Its size does not change. */
export function areaMovedTo(doc: WallDoc, id: string, origin: Pt): WallDoc {
  return withChanged(doc, id, (area) => {
    const wall = wallBounds(doc.wall);
    const x = Math.min(Math.max(snapToQuantum(origin.x), wall.x), wall.x + wall.w - area.rect.w);
    const y = Math.min(Math.max(snapToQuantum(origin.y), wall.y), wall.y + wall.h - area.rect.h);
    return { ...area, rect: { ...area.rect, x: sx(x), y: sx(y) } };
  });
}

/** The area given a new rect: on the 1/8" grid, at least `MIN_AREA_SIDE` each way, kept on the wall. */
export function areaResized(doc: WallDoc, id: string, to: Rect): WallDoc {
  return withChanged(doc, id, (area) => ({ ...area, rect: onWall(doc, to) }));
}

/** The area with another name. An empty name, or the name it has, changes nothing. */
export function renameArea(doc: WallDoc, id: string, name: string): WallDoc {
  const trimmed = name.trim().slice(0, MAX_LABEL_LENGTH);
  return trimmed === '' ? doc : withChanged(doc, id, (area) => ({ ...area, name: trimmed }));
}

/** The area turned into a layout or keep-clear area. Its saved mode, seed and gap are kept for a change back. */
export function setAreaKind(doc: WallDoc, id: string, kind: AreaKind): WallDoc {
  return withChanged(doc, id, (area) => ({ ...area, kind }));
}

export interface AreaLayoutChange {
  mode?: LayoutMode | null;
  seed?: number;
  gap?: Sx | null;
}

/** The area's own mode (null: the run's), seed and gap (null: the run's). Fields left out stay as they are. */
export function setAreaLayout(doc: WallDoc, id: string, change: AreaLayoutChange): WallDoc {
  return withChanged(doc, id, (area) => ({
    ...area,
    layoutMode: change.mode === undefined ? area.layoutMode : change.mode,
    layoutSeed: change.seed === undefined ? area.layoutSeed : change.seed,
    gap: change.gap === undefined ? area.gap : change.gap,
  }));
}

/** The doc without the area, and without its position reference. */
export function removeArea(doc: WallDoc, id: string): WallDoc {
  const area = areaOf(doc, id);
  if (area === undefined) return doc;
  const areas = { ...doc.areas };
  delete areas[area.id];
  return withoutPositionRef({ ...doc, areas, areaOrder: doc.areaOrder.filter((other) => other !== area.id) }, area.id);
}

// ── Which pieces an area holds ────────────────────────────────────

/** Whether the center of `r` is inside `area`; the area's edges count as inside. Whole sixteenths, no rounding. */
function centerInside(r: Rect, area: Rect): boolean {
  const cx2 = 2 * r.x + r.w;
  const cy2 = 2 * r.y + r.h;
  return cx2 >= 2 * area.x && cx2 <= 2 * (area.x + area.w) && cy2 >= 2 * area.y && cy2 <= 2 * (area.y + area.h);
}

/**
 * The layout area a piece belongs to: the one holding the center of its outermost unit. A
 * piece on a shelf goes with the shelf, a piece in a group with the outermost group's
 * bounding box. Where layout areas overlap, the earlier in `areaOrder` wins. Keep-clear
 * areas own nothing. Null for a piece in no area, and for an id that is not a piece.
 */
export function areaOfItem(doc: WallDoc, itemId: string): AreaId | null {
  const item = Object.hasOwn(doc.items, itemId) ? doc.items[itemId as ItemId] : undefined;
  if (item === undefined) return null;
  const base = parentShelf(doc, item.id) ?? item;
  const group = outermostGroup(doc, base.id);
  const bounds = group === null ? base.rect : (unitOf(doc, group.id)?.rect ?? base.rect);
  return layoutAreas(doc).find((area) => centerInside(bounds, area.rect))?.id ?? null;
}

/** The pieces `areaOfItem` gives to this area, back to front. Empty for a keep-clear area or an unknown id. */
export function itemsInArea(doc: WallDoc, id: string): ItemId[] {
  const area = areaOf(doc, id);
  if (area === undefined || area.kind !== 'layout') return [];
  return doc.itemOrder.filter((itemId) => areaOfItem(doc, itemId) === area.id);
}

/** The layout areas that overlap another layout area; areas that only touch do not. In `areaOrder`. */
export function overlappingAreas(doc: WallDoc): AreaId[] {
  const areas = layoutAreas(doc);
  return areas
    .filter((area) => areas.some((other) => other.id !== area.id && overlaps(area.rect, other.rect)))
    .map((area) => area.id);
}
