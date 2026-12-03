/**
 * Mosaic panels: the clear rectangles of a space the mosaic tiles, one at a time.
 *
 * `clearRegions` returns maximal rectangles, which overlap (beside a door and above it share a
 * corner). A mosaic needs panels that do not overlap and sit at least the gap apart, so panels are
 * chosen greedily: the largest clear region, then the clear regions again with every chosen panel as
 * an obstacle kept `gap` away, and so on.
 */
import { sx, type Rect } from '@salon/geometry';
import { clearRegions } from '../regions';
import type { Obstacle } from '../types';
import { MOSAIC_MAX_PANELS } from './tuning';

/**
 * The panels of `space` a mosaic tiles, largest first. Each round takes the largest clear region whose
 * shorter side is at least `minSide`; the search stops when no region qualifies or MOSAIC_MAX_PANELS are
 * chosen. Panels are at least `gap` apart.
 *
 * A thin region is skipped, not a reason to stop: a long sliver under the ceiling can be larger by area
 * than a squarer panel beside a door, and stopping at it would lose that panel.
 */
export function choosePanels(space: Rect, obstacles: readonly Obstacle[], minSide: number, gap: number): Rect[] {
  const panels: Rect[] = [];
  const blocked: Obstacle[] = [...obstacles];
  while (panels.length < MOSAIC_MAX_PANELS) {
    const next = clearRegions(space, blocked).find((r) => Math.min(r.w, r.h) >= minSide);
    if (next === undefined) break;
    panels.push(next);
    blocked.push({ id: `panel-${panels.length}`, rect: next, clearance: sx(gap) });
  }
  return panels;
}
