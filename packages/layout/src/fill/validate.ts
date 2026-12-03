/**
 * The fill's contract, checked independently of how a fill was made: every space's frames pass the arrange
 * check, frames in different spaces keep the gap, every addition is a menu size, the cost keeps to the
 * budget, the additions keep to the cap and above the floor line, and every position is on the grid.
 */
import { sx, type Rect } from '@salon/geometry';
import { separation } from '../salon/box';
import type { LayoutItem, Placement } from '../types';
import { validatePlacements, type Violation } from '../validate';
import type { FillRequest, FillSuccess } from './types';

export type FillViolation =
  | Violation
  | { readonly kind: 'not-on-menu'; readonly id: string }
  | { readonly kind: 'over-budget'; readonly costCents: number }
  | { readonly kind: 'too-many'; readonly count: number }
  /** The result's `costCents` is not the sum of its additions' menu prices (`costCents` here is that sum). */
  | { readonly kind: 'cost-mismatch'; readonly costCents: number; readonly reported: number }
  | { readonly kind: 'off-grid'; readonly id: string }
  /** An addition whose bottom edge is lower than the request's `floorY`. Owned frames are never held to it. */
  | { readonly kind: 'below-floor'; readonly id: string };

/** Every frame the fill hangs, as layout items: the must-use frames, then the additions. */
export function fillItems(req: FillRequest, result: FillSuccess): LayoutItem[] {
  return [
    ...req.mustUse.map((f) => ({ id: f.id, w: f.w, h: f.h })),
    ...result.additions.map((a) => ({ id: a.id, w: a.w, h: a.h })),
  ];
}

export function validateFill(req: FillRequest, result: FillSuccess): FillViolation[] {
  const { gap, budgetCents, maxAdditions } = req.options;
  const quantum = req.options.quantum ?? 2;
  const violations: FillViolation[] = [];
  const items = new Map(fillItems(req, result).map((i) => [i.id, i]));
  const placements: Placement[] = [...result.placements, ...result.additions.map((a) => ({ id: a.id, x: a.x, y: a.y }))];

  // Which space each frame belongs to: the must-use frames as the result's summaries list them, additions by spaceId.
  const spaceOf = new Map<string, string>();
  for (const s of result.spaces) for (const id of s.mustUse) spaceOf.set(id, s.id);
  for (const a of result.additions) spaceOf.set(a.id, a.spaceId);
  const spaceIds = new Set(req.spaces.map((s) => s.id));
  for (const f of req.mustUse) {
    if (!spaceIds.has(spaceOf.get(f.id) ?? '')) violations.push({ kind: 'missing', id: f.id });
  }
  // A placement in a known space is checked there (an unknown id included); one in no space is reported here.
  for (const p of placements) {
    if (!spaceIds.has(spaceOf.get(p.id) ?? '')) violations.push({ kind: 'unknown', id: p.id });
  }

  for (const s of req.spaces) {
    const inSpace = (id: string): boolean => spaceOf.get(id) === s.id;
    const own = [...items.values()].filter((i) => inSpace(i.id));
    violations.push(...validatePlacements(own, placements.filter((p) => inSpace(p.id)), req.obstacles, s.rect, gap));
  }

  // Across spaces: the gap still holds between frames in different spaces.
  const rects: { id: string; space: string; r: Rect }[] = [];
  for (const p of placements) {
    const it = items.get(p.id);
    const space = spaceOf.get(p.id);
    if (it !== undefined && space !== undefined && spaceIds.has(space)) rects.push({ id: p.id, space, r: { x: p.x, y: p.y, w: it.w, h: it.h } });
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!;
      const b = rects[j]!;
      if (a.space === b.space) continue;
      const s = separation(a.r, b.r);
      if (s < gap) violations.push({ kind: 'item-gap', a: a.id, b: b.id, separation: sx(s) });
    }
  }

  // The cost is recomputed from the menu, never taken from the result. Under a budget only priced sizes are
  // on the menu (checkFillRequest refuses a request with any other), so an unpriced addition is 'not-on-menu'.
  const menu = new Map(req.menu.map((m) => [m.id, m]));
  let costCents = 0;
  for (const a of result.additions) {
    const size = menu.get(a.sizeId);
    const upright = size !== undefined && a.w === size.w && a.h === size.h;
    const turned = size !== undefined && size.turnable && a.w === size.h && a.h === size.w;
    const unpricedUnderBudget = size !== undefined && budgetCents !== null && size.priceCents === null;
    if ((!upright && !turned) || unpricedUnderBudget) violations.push({ kind: 'not-on-menu', id: a.id });
    costCents += size?.priceCents ?? 0;
  }
  if (costCents !== result.costCents) violations.push({ kind: 'cost-mismatch', costCents, reported: result.costCents });
  if (budgetCents !== null && costCents > budgetCents) violations.push({ kind: 'over-budget', costCents });
  if (result.additions.length > maxAdditions) violations.push({ kind: 'too-many', count: result.additions.length });
  for (const p of placements) {
    if (p.x % quantum !== 0 || p.y % quantum !== 0) violations.push({ kind: 'off-grid', id: p.id });
  }
  const { floorY } = req.options;
  if (floorY !== undefined) for (const a of result.additions) if (a.y < floorY) violations.push({ kind: 'below-floor', id: a.id });
  return violations;
}
