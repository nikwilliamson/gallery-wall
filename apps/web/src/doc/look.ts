/**
 * The wall's look: Style, Layout, Size and Density, saved on the doc so Fill and Arrange follow
 * the same settings. A density is a preset gap; any other gap leaves density null.
 */
import { inches } from '@salon/geometry';
import type { LayoutMode, Sx, WallDensity, WallDoc, WallLayout, WallLook } from './types';

/** The gap each density stands for. Same values as `FILL_DENSITY_GAP` in `toFillRequest.ts`. */
const DENSITY_GAP: Readonly<Record<WallDensity, Sx>> = { airy: inches(6), balanced: inches(4), packed: inches(2) };

export const DEFAULT_LOOK: WallLook = { styleId: null, layout: 'mixed', size: 'larger', density: 'balanced', gap: inches(4) };

export function densityGap(d: WallDensity): Sx {
  return DENSITY_GAP[d];
}

/** The density whose preset gap is `gap`, or null when it is none of them. */
export function densityOf(gap: Sx): WallDensity | null {
  for (const d of ['airy', 'balanced', 'packed'] as const) if (DENSITY_GAP[d] === gap) return d;
  return null;
}

/** The look's gap, never under the wall's minimum gap. */
export function lookGap(look: WallLook, minGap: Sx): Sx {
  return look.gap < minGap ? minGap : look.gap;
}

/** The mode a run is made in: a stored Salon (an older doc, or an area or group saved in it) runs as Organic. */
export function runMode(mode: LayoutMode): LayoutMode;
export function runMode(mode: LayoutMode | null): LayoutMode | null;
export function runMode(mode: LayoutMode | null): LayoutMode | null {
  return mode === 'salon' ? 'organic' : mode;
}

const WALL_LAYOUTS: readonly WallLayout[] = ['grid', 'mixed', 'organic', 'row', 'symmetric'];

/**
 * Whether the wall's look is still the one the 7 → 8 migration gave it (`addWallLook`): no style, the zone's last
 * mode as the layout (else Mixed), size Larger, and the wall's minimum gap. Such a look was never chosen, so Fill's
 * answers kept before the look moved onto the wall may still give it theirs (`adoptFillLook`).
 */
export function isMigratedLook(doc: WallDoc): boolean {
  const { look } = doc;
  const last = runMode(doc.zone.lastMode);
  const layout = WALL_LAYOUTS.find((l) => l === last) ?? 'mixed';
  const { minGap } = doc.constraints;
  return look.styleId === null && look.layout === layout && look.size === 'larger' && look.gap === minGap && look.density === densityOf(minGap);
}
