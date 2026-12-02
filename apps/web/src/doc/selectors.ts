/** Read-only views of a doc. Pure functions; nothing here changes the doc. */
import { keepOuts, rect, wallBounds, type Obstacle } from '@salon/geometry';
import type { LayoutAreaDoc, Rect, Wall, WallDoc } from './types';

export type TrimKind = 'baseboard' | 'chairRail' | 'wainscot' | 'crown';

export interface TrimBand {
  readonly kind: TrimKind;
  readonly rect: Rect;
}

/**
 * Where each piece of trim sits on the wall, for drawing. Unlike `keepOuts`, this ignores
 * the `keepOut` toggles: trim is drawn whether or not items may overlap it.
 * Order is back to front: wainscot or chair rail, baseboard, crown. Bands are clipped to the wall.
 */
export function trimBands(wall: Wall): TrimBand[] {
  const bounds = wallBounds(wall);
  const clip = (n: number): number => Math.min(Math.max(n, 0), bounds.h);
  const band = (kind: TrimKind, bottom: number, top: number): TrimBand => {
    const y0 = clip(bottom);
    return { kind, rect: rect(bounds.x, y0, bounds.w, clip(top) - y0) };
  };

  const { baseboard, chairRail, crown } = wall.trim;
  const out: TrimBand[] = [];
  if (chairRail !== null) {
    // 'rail': a band whose top is at `height`. 'wainscot': everything from the floor to `height`.
    out.push(
      chairRail.mode === 'wainscot'
        ? band('wainscot', 0, chairRail.height)
        : band('chairRail', chairRail.height - chairRail.thickness, chairRail.height),
    );
  }
  if (baseboard !== null) out.push(band('baseboard', 0, baseboard.height));
  if (crown !== null) out.push(band('crown', bounds.h - crown.depth, bounds.h));
  return out.filter((b) => b.rect.h > 0);
}

/** Whether `kind` of trim currently counts as a keep-out on this wall. */
export function trimIsKeepOut(wall: Wall, kind: TrimKind): boolean {
  const { baseboard, chairRail, crown } = wall.trim;
  if (kind === 'baseboard') return baseboard?.keepOut === true;
  if (kind === 'crown') return crown?.keepOut === true;
  return chairRail?.keepOut === true;
}

/**
 * Remembers the last result of `compute` for as long as the doc parts it reads are the same
 * objects. Commits share every untouched part of the doc (Immer), so renaming the wall or
 * moving an item does not recompute keep-outs or the zone.
 */
export function memoByParts<P extends readonly unknown[], R>(
  parts: (doc: WallDoc) => P,
  compute: (doc: WallDoc) => R,
): (doc: WallDoc) => R {
  let last: { parts: P; result: R } | null = null;
  return (doc) => {
    const now = parts(doc);
    if (last !== null && now.every((part, i) => part === last?.parts[i])) return last.result;
    const result = compute(doc);
    last = { parts: now, result };
    return result;
  };
}

/** Every keep-out on the wall: one per fixture, then the trim that counts as keep-out. */
export const selectKeepOuts: (doc: WallDoc) => readonly Obstacle[] = memoByParts(
  (doc) => [doc.wall, doc.fixtures, doc.constraints] as const,
  (doc) => keepOuts(doc.wall, Object.values(doc.fixtures), doc.constraints),
);

/**
 * The usable wall area: where gallery pieces may go without a margin warning. It is the
 * wall inset by `edgeMargin` on the left, right and top, and at the bottom by `edgeMargin`
 * from the floor or, where a baseboard or wainscot counts as a keep-out, from the top of
 * that. A crown keep-out lowers the top the same way. Doors, windows and small fixtures
 * are not cut out of it: pieces go around them, as obstacles (`selectKeepOuts`).
 * A chair rail in 'rail' mode is a band across the middle, so it is an obstacle too.
 * Null when the margins leave nothing.
 */
export const selectLayoutArea: (doc: WallDoc) => Rect | null = memoByParts(
  (doc) => [doc.wall, doc.fixtures, doc.constraints] as const,
  (doc) => {
    const wall = wallBounds(doc.wall);
    const { edgeMargin } = doc.constraints;
    let bottom: number = wall.y + edgeMargin;
    let top: number = wall.y + wall.h - edgeMargin;
    const wainscot = doc.wall.trim.chairRail?.mode === 'wainscot';
    for (const o of selectKeepOuts(doc)) {
      if (o.id === 'trim:baseboard' || (o.id === 'trim:chair-rail' && wainscot)) {
        bottom = Math.max(bottom, o.rect.y + o.rect.h + o.clearance);
      } else if (o.id === 'trim:crown') {
        top = Math.min(top, o.rect.y - o.clearance);
      }
    }
    const w = wall.w - 2 * edgeMargin;
    return w > 0 && top > bottom ? rect(wall.x + edgeMargin, bottom, w, top - bottom) : null;
  },
);

/**
 * Where automatic arranging may put pieces: the layout area with its top lowered to at most
 * `ceilingMargin` below the ceiling (never raised above the layout area's own top, which a
 * crown keep-out may already have lowered). The ceiling margin binds auto-arrange only;
 * default placement, snapping, readouts and the margin warning still use `selectLayoutArea`.
 * Null when nothing is left.
 */
export const selectArrangeArea: (doc: WallDoc) => Rect | null = memoByParts(
  (doc) => [doc.wall, doc.fixtures, doc.constraints] as const,
  (doc) => {
    const area = selectLayoutArea(doc);
    if (area === null) return null;
    const wall = wallBounds(doc.wall);
    const top = Math.min(area.y + area.h, wall.y + wall.h - doc.constraints.ceilingMargin);
    return top > area.y ? rect(area.x, area.y, area.w, top - area.y) : null;
  },
);

/**
 * The keep-clear areas, in `areaOrder`. Every auto-arrange request carries them as obstacles
 * (`doc/toLayoutRequest.ts`), so nothing is arranged into them. Remembered for as long as
 * the doc's areas are the same objects.
 */
export const selectClearAreas: (doc: WallDoc) => readonly LayoutAreaDoc[] = memoByParts(
  (doc) => [doc.areas, doc.areaOrder] as const,
  (doc) =>
    doc.areaOrder.flatMap((id) => {
      const area = Object.hasOwn(doc.areas, id) ? doc.areas[id] : undefined;
      return area !== undefined && area.kind === 'clear' ? [area] : [];
    }),
);
