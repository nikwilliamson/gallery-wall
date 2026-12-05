/**
 * Sharing a zone's pieces over its panels: a few pieces stay together in the largest clear panel; pieces that
 * need the whole wall are spread over its panels in proportion to their clear area.
 */
import type { Rect, Sx } from '@salon/geometry';
import { choosePanels } from '../fill/panels';
import type { LayoutItem, Obstacle } from '../types';

export type Share =
  | { readonly kind: 'one'; readonly region: Rect }
  | { readonly kind: 'spread'; readonly panels: readonly Rect[]; readonly shares: readonly (readonly LayoutItem[])[] };

const area = (r: { readonly w: number; readonly h: number }): number => r.w * r.h;
const fits = (p: Rect, i: LayoutItem): boolean => i.w <= p.w && i.h <= p.h;

/** Largest piece first; ties by shape then id, so the order of `items` never matters. */
const largestFirst = (a: LayoutItem, b: LayoutItem): number =>
  area(b) - area(a) || b.w - a.w || b.h - a.h || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * How `items` share `zone` (around `obstacles`, `gap` apart). One panel that holds them all (its area covers each
 * piece with a gap around it, and the largest piece fits) keeps them together as 'one'. Otherwise, largest first,
 * each piece goes to the panel with the most unclaimed clear area that it fits; a piece that fits none goes to a
 * share whose panel is the whole zone, so no piece is left unshared.
 */
export function sharePieces(items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone: Rect, gap: Sx): Share {
  if (items.length === 0) return { kind: 'one', region: zone };
  const sorted = [...items].sort(largestFirst);
  const minSide = Math.min(...sorted.map((i) => Math.min(i.w, i.h)));
  const panels = choosePanels(zone, obstacles, minSide, gap);
  if (panels.length === 0) return { kind: 'one', region: zone };
  const need = sorted.reduce((sum, i) => sum + (i.w + gap) * (i.h + gap), 0);
  const best = panels[0]!;
  if (area(best) >= need && fits(best, sorted[0]!)) return { kind: 'one', region: best };

  const unclaimed = panels.map(area);
  const shares: LayoutItem[][] = panels.map(() => []);
  const overflow: LayoutItem[] = [];
  for (const item of sorted) {
    let pick = -1;
    panels.forEach((p, k) => {
      if (fits(p, item) && (pick < 0 || unclaimed[k]! > unclaimed[pick]!)) pick = k;
    });
    if (pick < 0) overflow.push(item);
    else {
      shares[pick]!.push(item);
      unclaimed[pick]! -= (item.w + gap) * (item.h + gap);
    }
  }
  if (overflow.length === 0) return { kind: 'spread', panels, shares };
  return { kind: 'spread', panels: [...panels, zone], shares: [...shares, overflow] };
}
