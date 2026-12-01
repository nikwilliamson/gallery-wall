/** Read-only views of a doc. Pure functions; nothing here changes the doc. */
import { rect, wallBounds } from '@salon/geometry';
import type { Rect, Wall } from './types';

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
