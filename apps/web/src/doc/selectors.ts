/** Read-only views of a doc. Pure functions; nothing here changes the doc. */
import { defaultZone, keepOuts, rect, wallBounds, type Obstacle } from '@salon/geometry';
import type { Rect, Wall, WallDoc } from './types';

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
function memoByParts<P extends readonly unknown[], R>(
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
 * The layout zone. A manual zone is the stored rect. An automatic one is the default zone
 * for the wall as it is now: it avoids trim and openings with their clearance, and leaves
 * small fixtures inside it as obstacles (A-6). Null when the wall has no clear space.
 */
export const selectZone: (doc: WallDoc) => Rect | null = memoByParts(
  (doc) => [doc.wall, doc.fixtures, doc.constraints, doc.zone] as const,
  (doc) => {
    if (doc.zone.source === 'manual') return doc.zone.rect;
    const blockers = selectKeepOuts(doc).filter((o) => o.kind !== 'fixture');
    return defaultZone(wallBounds(doc.wall), blockers, doc.constraints.centerlineHeight, doc.constraints.edgeMargin);
  },
);
