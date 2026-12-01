import { contains, separation, sx, type Rect, type Sx } from '@salon/geometry';
import type { LayoutItem, Obstacle, Placement } from './types';

export type Violation =
  | { readonly kind: 'missing'; readonly id: string }
  | { readonly kind: 'unknown'; readonly id: string }
  | { readonly kind: 'duplicate'; readonly id: string }
  | { readonly kind: 'outside-zone'; readonly id: string }
  | { readonly kind: 'item-gap'; readonly a: string; readonly b: string; readonly separation: Sx }
  | { readonly kind: 'obstacle-clearance'; readonly id: string; readonly obstacle: string; readonly separation: Sx };

/**
 * The engine's contract, checked independently of any layout algorithm.
 * An empty result means: every item is placed once, inside the zone, at least
 * `gap` from every other item and at least `clearance` from every obstacle.
 */
export function validatePlacements(
  items: readonly LayoutItem[],
  placements: readonly Placement[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  gap: Sx,
): Violation[] {
  const violations: Violation[] = [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const placed = new Map<string, Rect>();

  for (const p of placements) {
    const item = byId.get(p.id);
    if (item === undefined) {
      violations.push({ kind: 'unknown', id: p.id });
    } else if (placed.has(p.id)) {
      violations.push({ kind: 'duplicate', id: p.id });
    } else {
      placed.set(p.id, { x: sx(p.x), y: sx(p.y), w: item.w, h: item.h });
    }
  }
  for (const item of items) {
    if (!placed.has(item.id)) violations.push({ kind: 'missing', id: item.id });
  }

  const rects = [...placed.entries()];
  for (const [id, r] of rects) {
    if (!contains(zone, r)) violations.push({ kind: 'outside-zone', id });
    for (const o of obstacles) {
      const s = separation(r, o.rect);
      if (s < o.clearance) violations.push({ kind: 'obstacle-clearance', id, obstacle: o.id, separation: s });
    }
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const [a, ra] = rects[i]!;
      const [b, rb] = rects[j]!;
      const s = separation(ra, rb);
      if (s < gap) violations.push({ kind: 'item-gap', a, b, separation: s });
    }
  }
  return violations;
}
