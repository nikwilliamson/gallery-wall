/**
 * Where an owned piece goes when it is added: beside the one added before it. No layout engine
 * and nothing already on the wall moves. Pure functions over the doc.
 */
import { inches, rect, separation, sx, wallBounds } from '@salon/geometry';
import { POSITION_QUANTUM } from './fixtures';
import { gridCornerForCenter, itemList } from './items';
import { selectClearAreas, selectKeepOuts, selectLayoutArea } from './selectors';
import { gapFromTv } from './tv';
import type { GalleryItem, ItemId, Pt, Rect, Sx, WallDoc } from './types';

/**
 * How far apart (wall units, a quarter inch) two pieces' vertical centres may be and still be in
 * the same run. Pieces of different heights on one centre line differ by the grid's rounding at
 * most.
 */
export const RUN_CENTER_TOLERANCE: Sx = inches(0.25);

/** The id of the last piece on the wall (in `itemOrder`) that is owned, or null when none is: the piece a new one goes beside. */
export function lastOwnedId(doc: WallDoc): ItemId | null {
  const owned = itemList(doc).filter((item) => item.owned === true);
  return owned.at(-1)?.id ?? null;
}

/** `n` brought up to the grid, never down: so a gap measured from it is never less than asked for. */
const gridCeil = (n: number): Sx => sx(Math.ceil(n / POSITION_QUANTUM) * POSITION_QUANTUM);

/** `n` brought down to the grid, never up. */
const gridFloor = (n: number): Sx => sx(Math.floor(n / POSITION_QUANTUM) * POSITION_QUANTUM);

/** `n` held within `lo` and `hi`; `lo` when the range is empty (a piece bigger than the wall). */
const held = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/**
 * Where pieces may go: the layout area (the wall less `edgeMargin`, and at the foot the
 * baseboard or floor margin), or, when the margins leave none, the wall inset by `edgeMargin`
 * on the sides and from the floor up.
 */
function placementArea(doc: WallDoc): Rect {
  const area = selectLayoutArea(doc);
  if (area !== null) return area;
  const wall = wallBounds(doc.wall);
  const m = doc.constraints.edgeMargin;
  return rect(wall.x + m, wall.y, Math.max(0, wall.w - 2 * m), wall.h);
}

/**
 * What a spot must keep clear of, with the distance the collision warnings (`doc/collisions.ts`)
 * ask of a piece there: each wall feature and trim keep-out the layout area does not already
 * leave out (`selectKeepOuts`, at its own `clearance`), each keep-clear area (overlap only:
 * touching is clear), and each piece already on the wall (`minGap`, or `gapFromTv` from a TV).
 * Layout areas are not obstacles.
 */
interface Obstacle {
  readonly id: string;
  readonly rect: Rect;
  readonly clearance: number;
}

/** The trim keep-outs `placementArea` already keeps pieces off: the baseboard, the crown, and a wainscot. */
function leftOutByArea(doc: WallDoc, id: string): boolean {
  return id === 'trim:baseboard' || id === 'trim:crown' || (id === 'trim:chair-rail' && doc.wall.trim.chairRail?.mode === 'wainscot');
}

function obstaclesOf(doc: WallDoc, items: readonly GalleryItem[]): Obstacle[] {
  const { minGap } = doc.constraints;
  return [
    ...selectKeepOuts(doc).filter((o) => !leftOutByArea(doc, o.id)),
    ...selectClearAreas(doc).map((area) => ({ id: area.id, rect: area.rect, clearance: 0 })),
    ...items.map((item) => ({ id: item.id, rect: item.rect, clearance: item.type === 'tv' ? gapFromTv(minGap) : minGap })),
  ];
}

/**
 * The LEFT/BOTTOM corner (y measured up from the floor, as every item rect is stored, and as
 * `placeUnplaced` takes it) for a piece of `size` that is added after `after`:
 *
 * - With no `after` (or an id no longer on the wall), the piece's centre is on
 *   `constraints.centerlineHeight`, its left edge `edgeMargin` from the wall's left.
 * - Otherwise its left edge is `after`'s right edge plus `minGap`, on `after`'s centre line.
 * - A spot that would come closer to an obstacle than the warnings allow (a wall feature, a
 *   keep-clear area or another piece: `obstaclesOf`) moves right along its row to just past it
 *   (its right edge plus that distance, on the grid) and is tested again. Each obstacle is
 *   passed once per row at most.
 * - If its right edge would pass the wall's right edge less `edgeMargin`, a new run starts at the
 *   left margin on the row below (what a person sees): its top is the lowest bottom edge of the
 *   run `after` belongs to, less `minGap`. A run is the pieces whose vertical centre is within
 *   `RUN_CENTER_TOLERANCE` of `after`'s. Below the first run, rows step down. Once that would
 *   cross the floor margin, rows go above the first run instead, and keep stepping up. A new
 *   row's spot is tested against the obstacles the same way.
 * - A piece wider than the wall less both edge margins goes at the left margin on the current
 *   row, untested. Overlaps are allowed and flagged as any overlap is.
 * - When no row fits, there is no spot: null. Nothing is put over what is there.
 *
 * Positions are on the grid with the gap to the neighbour never less than `minGap`. A spot
 * is always finite and within the wall (a piece bigger than the wall sits at its corner).
 */
export function nextSpot(doc: WallDoc, size: { w: Sx; h: Sx }, after: ItemId | null): Pt | null {
  const { w, h } = size;
  const { minGap, centerlineHeight } = doc.constraints;
  const area = placementArea(doc);
  const wall = wallBounds(doc.wall);
  const items = itemList(doc);
  const obstacles = obstaclesOf(doc, items);
  const right = area.x + area.w;
  const prev = after === null ? undefined : doc.items[after];

  const result = (at: Pt): Pt => ({
    x: sx(held(Number.isFinite(at.x) ? at.x : area.x, wall.x, wall.x + wall.w - w)),
    y: sx(held(Number.isFinite(at.y) ? at.y : 0, wall.y, wall.y + wall.h - h)),
  });
  const atLeft = (y: number): Pt => ({ x: gridCeil(area.x), y: sx(y) });
  const firstRow = (): Pt => atLeft(gridCornerForCenter({ x: 0, y: centerlineHeight }, w, h).y);

  // A piece wider than the wall goes at the left margin, as it always has.
  if (w > area.w) return result(prev === undefined ? firstRow() : atLeft(gridCornerForCenter({ x: 0, y: prev.rect.y + prev.rect.h / 2 }, w, h).y));

  /** The spot on `start`'s row, from `start` rightwards past each obstacle in the way; null past the right limit. */
  const slide = (start: Pt): Pt | null => {
    const passed = new Set<string>();
    let x: number = start.x;
    for (;;) {
      if (x + w > right) return null;
      const at = result({ x: sx(x), y: start.y });
      const r = rect(at.x, at.y, w, h);
      const hit = obstacles.find((o) => separation(r, o.rect) < o.clearance);
      if (hit === undefined) return at;
      if (passed.has(hit.id)) return null;
      passed.add(hit.id);
      x = gridCeil(hit.rect.x + hit.rect.w + hit.clearance);
    }
  };

  /** Set once rows have started going up: they never come down again, so no row is tried twice. */
  let up = false;
  /** The first spot of the row after the one `from` stands on (below the first run, then above it), or null when there is none. */
  const nextRow = (from: Rect): Pt | null => {
    const centre = from.y + from.h / 2;
    // Rows above the first run are those whose centre is above the centre line.
    const goingUp = up || centre > centerlineHeight + RUN_CENTER_TOLERANCE;
    if (!goingUp) {
      const run = items.filter((item) => Math.abs(item.rect.y + item.rect.h / 2 - centre) <= RUN_CENTER_TOLERANCE);
      const rowBottom = Math.min(from.y, ...run.map((item) => item.rect.y));
      const y = gridFloor(rowBottom - minGap - h);
      if (y >= area.y) return atLeft(y);
    }
    const above = items.filter((item) => item.rect.y + item.rect.h / 2 > centerlineHeight - RUN_CENTER_TOLERANCE);
    const aboveTop = Math.max(from.y + from.h, ...above.map((item) => item.rect.y + item.rect.h));
    const y = gridCeil(aboveTop + minGap);
    up = true;
    return y + h <= area.y + area.h ? atLeft(y) : null;
  };

  // The row the piece starts on, and what its next row is measured from: `after`, or, once a
  // row has been tried and was full, the piece itself at that row's end.
  let start: Pt | null = prev === undefined ? firstRow() : { x: gridCeil(prev.rect.x + prev.rect.w + minGap), y: gridCornerForCenter({ x: 0, y: prev.rect.y + prev.rect.h / 2 }, w, h).y };
  let from: Rect | null = prev?.rect ?? null;
  // Rows step down, then up, never back, and stay inside the wall, so this ends; the count is a backstop.
  for (let rows = 0; start !== null && rows < 10_000; rows++) {
    const spot = slide(start);
    if (spot !== null) return spot;
    start = nextRow(from ?? rect(sx(right - w), start.y, w, h));
    from = null;
  }
  return null;
}
