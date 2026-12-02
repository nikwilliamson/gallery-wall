import type { Obstacle } from './keepout';
import { contains, type Rect } from './rect';
import { separation } from './separation';
import { sx, type Sx } from './units';
import type { Constraints } from './wall';

export type CollisionKind =
  | 'item-overlap'
  | 'item-gap'
  | 'fixture-overlap'
  | 'fixture-clearance'
  | 'trim-overlap'
  | 'edge-margin'
  | 'outside-wall';

export type Collision = {
  itemId: string;
  severity: 'red' | 'amber';
  kind: CollisionKind;
  /** The other item, or the obstacle. Absent for the wall itself. */
  otherId?: string;
  /** Distance between the two (negative when overlapping). Absent for 'outside-wall'. */
  separation?: Sx;
};

export interface CollisionOptions {
  /** The gap the items `a` and `b` must keep: a length, null for "not checked", undefined for `minGap`. */
  readonly pairGap?: (a: string, b: string) => number | null | undefined;
}

/**
 * Collision warnings for the UI (A-8). Nothing here ever blocks a drag (A-7).
 *
 * Red:   an item overlaps another item, a fixture/opening body or a trim obstacle,
 *        or is not fully inside the wall.
 * Amber: an item is closer than `minGap` to another item, closer than an obstacle's
 *        `clearance` to it, or closer than `edgeMargin` to the wall's left, right or top edge.
 *
 * Every distance is `separation()` (A-9), so touching (0) is never an overlap.
 * Being too close to trim is reported as 'edge-margin' with the trim id as `otherId`,
 * because `edgeMargin` is by definition the distance kept from trim (A-10).
 * An item outside the wall gets 'outside-wall' only, not an extra 'edge-margin'.
 * Each item-item pair yields one entry per item so both can be coloured.
 * Output is sorted by itemId, then kind, then otherId.
 *
 * `options.pairGap` lets the caller set the rule for one pair of items: the gap those two
 * must keep in place of `minGap` (pieces on one shelf keep the shelf's own gap), or null
 * when the pair is not checked against each other at all (a piece and the shelf it sits
 * on). Undefined, or no hook: `minGap`. It is asked once per unordered pair, in input order.
 */
export function findCollisions(
  items: ReadonlyArray<{ id: string; rect: Rect }>,
  obstacles: readonly Obstacle[],
  c: Constraints,
  wall: Rect,
  options: CollisionOptions = {},
): Collision[] {
  const out: Collision[] = [];
  const { pairGap } = options;

  items.forEach((a, i) => {
    // Item against item: each unordered pair once, reported for both.
    for (const b of items.slice(i + 1)) {
      const gap = pairGap?.(a.id, b.id);
      if (gap === null) continue;
      const s = separation(a.rect, b.rect);
      if (s >= (gap ?? c.minGap)) continue;
      const severity = s < 0 ? 'red' : 'amber';
      const kind = s < 0 ? 'item-overlap' : 'item-gap';
      out.push({ itemId: a.id, severity, kind, otherId: b.id, separation: s });
      out.push({ itemId: b.id, severity, kind, otherId: a.id, separation: s });
    }

    for (const o of obstacles) {
      const s = separation(a.rect, o.rect);
      if (s < 0) {
        const kind = o.kind === 'trim' ? 'trim-overlap' : 'fixture-overlap';
        out.push({ itemId: a.id, severity: 'red', kind, otherId: o.id, separation: s });
      } else if (s < o.clearance) {
        const kind = o.kind === 'trim' ? 'edge-margin' : 'fixture-clearance';
        out.push({ itemId: a.id, severity: 'amber', kind, otherId: o.id, separation: s });
      }
    }

    if (!contains(wall, a.rect)) {
      out.push({ itemId: a.id, severity: 'red', kind: 'outside-wall' });
    } else {
      // The floor is not an edge here: the baseboard obstacle covers the bottom.
      const toEdge = Math.min(
        a.rect.x - wall.x,
        wall.x + wall.w - (a.rect.x + a.rect.w),
        wall.y + wall.h - (a.rect.y + a.rect.h),
      );
      if (toEdge < c.edgeMargin) {
        out.push({ itemId: a.id, severity: 'amber', kind: 'edge-margin', separation: sx(toEdge) });
      }
    }
  });

  return out.sort(
    (p, q) =>
      compare(p.itemId, q.itemId) || compare(p.kind, q.kind) || compare(p.otherId ?? '', q.otherId ?? ''),
  );
}

/** Code-unit order, so the result does not depend on the locale. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
