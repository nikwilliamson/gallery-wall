/**
 * Suggested layout areas: where on a wall a cluster of frames would sit well. Pure; the
 * store action `addSuggestedAreas` and the default room (`createDefaultWall`) build on it.
 *
 * The arrange area (`selectArrangeArea`: where automatic arranging may put pieces) is cut by OPENINGS ONLY: each door and window, grown
 * by its clearance. What is left are the stretches of wall between and beside them. Small
 * fixtures (a switch, a vent), the baseboard and gallery pieces, a locked TV included, do
 * not cut anything: they stay inside an area as obstacles that the arrangement goes round,
 * so a TV on a stretch of wall is something to hang beside, not the end of that stretch.
 *
 * Of the maximal clear rectangles (`clearRects`), a stretch is a candidate when it
 *  - spans the centerline (clamped into the layout area, as an area run's anchor is), so
 *    frames can hang at the usual height, and
 *  - is at least `MIN_SUGGESTED_SIDE` (24") wide and tall, on the 1/8" grid.
 * Candidates are ranked by `regionValue`, the engine's own worth of a clear rectangle, and
 * taken best first. The rank takes the 24" minimum as "the largest frame": suggestions
 * should not change as pieces come and go, so the doc's pieces are not consulted, and since
 * every candidate holds that square the rank comes down to the stretch's area. A candidate
 * that overlaps one already taken, or a layout area the doc already has, is dropped; at
 * most `MAX_SUGGESTED` are returned, ordered left to right.
 *
 * Each is named for where it is among the openings beside it: "Between the doors", "Between
 * the door and the window", "Left of the door", "Right of the window"; "Wall" where there
 * are none. A name already in use (by an area of the doc, or by an earlier suggestion) gets
 * " 2", " 3" and so on.
 */
import { clearRects, regionValue, type Box } from '@salon/layout';
import { inches, overlaps, rect, type Rect, type Sx } from '@salon/geometry';
import { layoutAreas } from './areas';
import { POSITION_QUANTUM } from './fixtures';
import { selectArrangeArea, selectKeepOuts } from './selectors';
import type { WallDoc } from './types';

/** A suggested area is at least this wide and this tall: 24". */
export const MIN_SUGGESTED_SIDE: Sx = inches(24);

/** At most this many areas are suggested at once. */
export const MAX_SUGGESTED = 4;

export interface SuggestedArea {
  readonly rect: Rect;
  readonly name: string;
}

/** An opening on the wall: its rect with its clearance, and whether it is a door or a window. */
interface Opening {
  readonly box: Box;
  readonly kind: 'door' | 'window';
}

/** `rect` with its edges moved inward to the 1/8" grid, so it never grows past where it was clear. */
function snappedIn(r: Box): Rect {
  const q = POSITION_QUANTUM;
  const x0 = Math.ceil(r.x / q) * q;
  const y0 = Math.ceil(r.y / q) * q;
  const x1 = Math.floor((r.x + r.w) / q) * q;
  const y1 = Math.floor((r.y + r.h) / q) * q;
  return rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
}

function openingsOf(doc: WallDoc): Opening[] {
  return selectKeepOuts(doc).flatMap((o) => {
    const fixture = doc.fixtures[o.id as keyof WallDoc['fixtures']];
    if (o.kind !== 'opening' || fixture === undefined || fixture.type === 'fixture') return [];
    const { x, y, w, h } = o.rect;
    const c = o.clearance;
    return [{ box: { x: x - c, y: y - c, w: w + 2 * c, h: h + 2 * c }, kind: fixture.type === 'door' ? 'door' : 'window' }];
  });
}

const THE: Record<Opening['kind'], string> = { door: 'the door', window: 'the window' };
const PLURAL: Record<Opening['kind'], string> = { door: 'the doors', window: 'the windows' };

/** Where a stretch of wall is among the openings: the nearest one on each side of it. */
function nameFor(area: Rect, openings: readonly Opening[]): string {
  const right = area.x + area.w;
  let before: Opening | null = null;
  let after: Opening | null = null;
  for (const o of openings) {
    const oRight = o.box.x + o.box.w;
    // An opening that overlaps the stretch's columns (above it, say) is neither beside nor beyond it.
    if (oRight <= area.x && (before === null || oRight > before.box.x + before.box.w)) before = o;
    else if (o.box.x >= right && (after === null || o.box.x < after.box.x)) after = o;
  }
  if (before !== null && after !== null) {
    return before.kind === after.kind ? `Between ${PLURAL[before.kind]}` : 'Between the door and the window';
  }
  if (after !== null) return `Left of ${THE[after.kind]}`;
  if (before !== null) return `Right of ${THE[before.kind]}`;
  return 'Wall';
}

/** `name`, or `name 2`, `name 3`... : the first not in `used`. */
function uniqueName(name: string, used: ReadonlySet<string>): string {
  if (!used.has(name)) return name;
  let n = 2;
  while (used.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}

/**
 * The layout areas worth adding to this wall, left to right. Empty when the wall has no
 * layout area, or no stretch that is big enough and free of the doc's layout areas.
 */
export function suggestAreas(doc: WallDoc): SuggestedArea[] {
  const zone = selectArrangeArea(doc);
  if (zone === null) return [];
  const openings = openingsOf(doc);
  const anchorY = Math.min(Math.max(doc.constraints.centerlineHeight, zone.y), zone.y + zone.h);
  const existing = layoutAreas(doc);

  const candidates = clearRects(
    zone,
    openings.map((o) => o.box),
  )
    .map(snappedIn)
    .filter((r) => r.w >= MIN_SUGGESTED_SIDE && r.h >= MIN_SUGGESTED_SIDE && anchorY >= r.y && anchorY <= r.y + r.h)
    .map((r) => ({ r, value: regionValue(r, anchorY, MIN_SUGGESTED_SIDE, MIN_SUGGESTED_SIDE) }))
    // Best first; where two are worth the same, the leftmost, then the lowest, so the answer never depends on the order found.
    .sort((a, b) => b.value - a.value || a.r.x - b.r.x || a.r.y - b.r.y);

  const taken: Rect[] = [];
  for (const { r } of candidates) {
    if (taken.length >= MAX_SUGGESTED) break;
    if (taken.some((t) => overlaps(t, r)) || existing.some((area) => overlaps(area.rect, r))) continue;
    taken.push(r);
  }

  const used = new Set<string>(doc.areaOrder.flatMap((id) => doc.areas[id]?.name ?? []));
  return taken
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((r) => {
      const name = uniqueName(nameFor(r, openings), used);
      used.add(name);
      return { rect: r, name };
    });
}
