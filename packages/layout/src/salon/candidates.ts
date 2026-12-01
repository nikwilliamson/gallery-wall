/**
 * Candidate positions: where the greedy packer may put the next piece.
 *
 * Trying every grid position would be far too slow and would never produce a
 * clean layout by luck. A good position sits exactly the gap from a neighbour,
 * so candidates are built from the things already on the wall ("refs": placed
 * pieces, friends, obstacles). For each ref the piece is put exactly `need`
 * (the gap, or the obstacle's clearance) off one of its four sides. That fixes
 * one axis. On the other axis the piece is:
 *
 *  - aligned with the ref: same left or right edge (or bottom or top), which is
 *    what makes rows and columns; or centered on it;
 *  - flush with an edge of a target box, or of the cluster's bounding box;
 *  - pushed up against a second ref, exactly `need` from it: the corner where
 *    two neighbours meet.
 *
 * Plain obstacles do not attract alignment, only avoidance, so a frame does not
 * line up with a vent.
 *
 * `all` is the wider net for when none of those is valid, and the only mode
 * for the very first piece: every x of interest (the start point, the zone and
 * target edges, `need` off either side of each ref, aligned with each friendly
 * ref) crossed with every y of interest.
 *
 * Candidates are on the quantum grid and inside the zone, but are otherwise
 * not checked here: the caller probes them. They are returned as a flat list
 * x0, y0, x1, y1, ... with duplicates removed. The list stops growing once it is longer than the
 * board's remaining budget, which keeps one call bounded on absurd inputs.
 */
import type { Board, Ref } from './board';
import { ceilQ, floorQ, right, roundQ, top } from './box';

/** Positions for a `w` x `h` piece. `skip` is the index in `board.placed` of the piece being moved, or -1. */
export function candidates(board: Board, w: number, h: number, skip: number, all: boolean): number[] {
  const { zone, gap, q } = board.env;
  const { placed, variant } = board;
  const refs: Ref[] = [];
  for (let i = 0; i < placed.length; i++) if (i !== skip) refs.push({ box: placed[i]!, need: gap, friendly: true });
  for (const f of board.friends) refs.push(f);
  for (const o of board.plain) refs.push(o);
  const n = refs.length;

  const out: number[] = [];
  // No point listing more positions than the board's budget lets the caller weigh.
  const limit = 2 * board.evaluations;
  // Positions outside the zone are dropped here, which also lets a position be keyed by one
  // small integer (its grid column and row within the zone) for the duplicate check.
  const xMin = zone.x;
  const yMin = zone.y;
  const xMax = right(zone) - w;
  const yMax = top(zone) - h;
  const column0 = Math.floor(xMin / q);
  const row0 = Math.floor(yMin / q);
  const rows = Math.floor(zone.h / q) + 2;
  const seen = new Set<number>();
  const push = (x: number, y: number): void => {
    if (x < xMin || y < yMin || x > xMax || y > yMax) return;
    const key = (x / q - column0) * rows + (y / q - row0);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(x, y);
  };

  // Positions flush with a target box or with the cluster's bounding box.
  const flushX: number[] = [];
  const flushY: number[] = [];
  for (const t of variant.targets) {
    flushX.push(roundQ(t.x, q), roundQ(right(t) - w, q));
    flushY.push(roundQ(t.y, q), roundQ(top(t) - h, q));
  }
  if (placed.length > 0) {
    flushX.push(board.x0, roundQ(board.x1 - w, q));
    flushY.push(board.y0, roundQ(board.y1 - h, q));
  }

  // Per ref, once: its keep-out (the ref grown by its `need`) and the four positions that put the
  // piece exactly `need` off one of its sides. The loops below are the second-hottest code in
  // Salon, so they read these flat arrays and do no arithmetic of their own.
  const keepX0 = new Array<number>(n);
  const keepX1 = new Array<number>(n);
  const keepY0 = new Array<number>(n);
  const keepY1 = new Array<number>(n);
  const before = new Array<number>(n); // x with the piece left of the ref
  const after = new Array<number>(n); // x with the piece right of it
  const below = new Array<number>(n); // y with the piece under it
  const above = new Array<number>(n); // y with the piece over it
  for (let i = 0; i < n; i++) {
    const { box, need } = refs[i]!;
    keepX0[i] = box.x - need;
    keepX1[i] = right(box) + need;
    keepY0[i] = box.y - need;
    keepY1[i] = top(box) + need;
    before[i] = floorQ(box.x - need - w, q);
    after[i] = ceilQ(right(box) + need, q);
    below[i] = floorQ(box.y - need - h, q);
    above[i] = ceilQ(top(box) + need, q);
  }

  if (all || n === 0) {
    const xs = new Set<number>([roundQ(board.startX - w / 2, q), ceilQ(zone.x, q), floorQ(right(zone) - w, q), ...flushX]);
    const ys = new Set<number>([roundQ(board.startY - h / 2, q), ceilQ(zone.y, q), floorQ(top(zone) - h, q), ...flushY]);
    for (let i = 0; i < n; i++) {
      const r = refs[i]!;
      xs.add(before[i]!).add(after[i]!);
      ys.add(below[i]!).add(above[i]!);
      if (r.friendly) {
        xs.add(roundQ(r.box.x, q)).add(roundQ(right(r.box) - w, q));
        ys.add(roundQ(r.box.y, q)).add(roundQ(top(r.box) - h, q));
      }
    }
    for (const x of xs) {
      if (out.length >= limit) break;
      for (const y of ys) push(x, y);
    }
    return out;
  }

  for (let i = 0; i < n; i++) {
    if (out.length >= limit) break;
    const { box: r, friendly } = refs[i]!;
    const rx1 = right(r);
    const ry1 = top(r);
    // Beside the ref, left then right.
    for (let side = 0; side < 2; side++) {
      const x = side === 0 ? before[i]! : after[i]!;
      const x1 = x + w;
      if (friendly) {
        push(x, roundQ(r.y, q));
        push(x, roundQ(ry1 - h, q));
      }
      push(x, roundQ(r.y + (r.h - h) / 2, q));
      for (const y of flushY) if (y < ry1 && y + h > r.y) push(x, y);
      // Pushed up against a second ref, where that still faces the first.
      for (let j = 0; j < n; j++) {
        if (j === i || keepX0[j]! >= x1 || keepX1[j]! <= x) continue;
        const under = below[j]!;
        const over = above[j]!;
        if (under < ry1 && under + h > r.y) push(x, under);
        if (over < ry1 && over + h > r.y) push(x, over);
      }
    }
    // Below the ref, then above.
    for (let side = 0; side < 2; side++) {
      const y = side === 0 ? below[i]! : above[i]!;
      const y1 = y + h;
      if (friendly) {
        push(roundQ(r.x, q), y);
        push(roundQ(rx1 - w, q), y);
      }
      push(roundQ(r.x + (r.w - w) / 2, q), y);
      for (const x of flushX) if (x < rx1 && x + w > r.x) push(x, y);
      for (let j = 0; j < n; j++) {
        if (j === i || keepY0[j]! >= y1 || keepY1[j]! <= y) continue;
        const leftOf = before[j]!;
        const rightOf = after[j]!;
        if (leftOf < rx1 && leftOf + w > r.x) push(leftOf, y);
        if (rightOf < rx1 && rightOf + w > r.x) push(rightOf, y);
      }
    }
  }
  return out;
}
