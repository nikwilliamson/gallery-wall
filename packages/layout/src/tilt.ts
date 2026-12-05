import { contains, separation, sx, type Rect, type Sx } from '@salon/geometry';
import type { LayoutItem, Obstacle, Placement } from './types';
import { validatePlacements } from './validate';

/** How far the arrangement rises at x, as `[x, lift]` points sorted by x. Plain data, so it survives structured clone. */
export type LiftProfile = ReadonlyArray<readonly [x: number, lift: number]>;

/**
 * The tilt post-pass's input: the lift profile, and the real (unflattened) frame every lifted
 * placement is checked against.
 */
export interface TiltSpec {
  readonly profile: LiftProfile;
  readonly obstacles: readonly Obstacle[];
  readonly zone: Rect;
  readonly gap: Sx;
  readonly quantum: Sx;
}

/** The profile's lift at x: linear between its points, flat beyond both ends, 0 for an empty profile. */
export function liftAt(profile: LiftProfile, x: number): number {
  const first = profile[0];
  const last = profile[profile.length - 1];
  if (first === undefined || last === undefined) return 0;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < profile.length; i++) {
    const [x1, l1] = profile[i]!;
    if (x <= x1) {
      const [x0, l0] = profile[i - 1]!;
      return x1 === x0 ? l1 : l0 + ((x - x0) / (x1 - x0)) * (l1 - l0);
    }
  }
  return last[1];
}

/**
 * The highest lift anywhere over [x0, x1]. The profile is piecewise linear, so that is the larger of
 * the two ends and any vertex strictly inside.
 */
export function maxLiftOver(profile: LiftProfile, x0: number, x1: number): number {
  let max = Math.max(liftAt(profile, x0), liftAt(profile, x1));
  for (const [x, lift] of profile) if (x > x0 && x < x1 && lift > max) max = lift;
  return max;
}

interface Piece {
  readonly id: string;
  readonly x: Sx;
  y: number;
  readonly w: Sx;
  readonly h: Sx;
}

const box = (p: Piece, y = p.y): Rect => ({ x: p.x, y: sx(y), w: p.w, h: p.h });
const centreY = (r: Rect): number => r.y + r.h / 2;

/**
 * Lifts a layout made in the flattened frame back onto the stairs. Each placement rises by the
 * highest lift under its footprint [x, x + w], rounded up to the quantum. The flat frame's stairs
 * band is built pointwise, so this is what keeps a piece's downhill corner clear of the real band.
 *
 * Then, working bottom to top (by lifted bottom), each piece is repaired vertically; x never changes:
 * - closer than an obstacle's clearance to a real obstacle: moved by the least snapped amount that
 *   clears it, up when the obstacle's centre is below the piece's centre, else down, and on past each
 *   further obstacle on that same side it then crowds (the next, taller column of a stepped band),
 *   provided the moved box stays in the zone and clear of every obstacle and every settled piece;
 * - closer than the gap to a settled piece below: raised just enough, or, when that would leave the
 *   zone or break an obstacle's clearance, the settled piece is lowered instead (if it then stays in
 *   the zone, clear of obstacles and of the other settled pieces); failing both, the piece is raised
 *   as far as the zone's top allows and the settled piece is lowered by the rest, pushing down in turn
 *   every settled piece below that it then comes within the gap of, provided every lowered piece stays
 *   in the zone and clear of obstacles. On a stair wall the lift tops out under the ceiling, so a stack
 *   whose lower pieces lift more than its upper ones needs the whole stack to make room.
 *
 * Returns null when a conflict can't be repaired this way, or when the result fails
 * `validatePlacements` against the real obstacles and zone.
 */
export function applyTilt(items: readonly LayoutItem[], flat: readonly Placement[], tilt: TiltSpec): Placement[] | null {
  const { profile, obstacles, zone, gap, quantum } = tilt;
  const ceilQ = (v: number): number => Math.ceil(v / quantum) * quantum;
  const floorQ = (v: number): number => Math.floor(v / quantum) * quantum;
  const byId = new Map(items.map((i) => [i.id, i]));

  const pieces: Piece[] = [];
  for (const p of flat) {
    const item = byId.get(p.id);
    if (item === undefined) return null;
    pieces.push({ id: p.id, x: p.x, y: ceilQ(p.y + maxLiftOver(profile, p.x, p.x + item.w)), w: item.w, h: item.h });
  }

  const crowds = (r: Rect, o: Obstacle): boolean => separation(r, o.rect) < o.clearance;
  const clearOfFrame = (r: Rect): boolean => contains(zone, r) && !obstacles.some((o) => crowds(r, o));
  const conflicts = (a: Rect, b: Rect): boolean => separation(a, b) < gap;

  const order = [...pieces].sort((a, b) => a.y - b.y);
  const settled: Piece[] = [];
  // Each repair resolves one conflict, but a move can open another; this bounds the work.
  let budget = 4 * (pieces.length + obstacles.length) * pieces.length + 16;

  /**
   * The settled pieces' new heights when `q` drops to `to` and every settled piece below that it then
   * comes within the gap of drops just far enough to keep it, in turn. Null when a dropped piece would
   * leave the zone or crowd an obstacle, would meet a piece that isn't below it, or the budget runs out.
   */
  const lowerStack = (q: Piece, to: number): Map<Piece, number> | null => {
    const ys = new Map<Piece, number>();
    const work: Array<[Piece, number]> = [[q, to]];
    for (let next = work.pop(); next !== undefined; next = work.pop()) {
      if (--budget < 0) return null;
      const [s, y] = next;
      if ((ys.get(s) ?? s.y) <= y) continue;
      ys.set(s, y);
      if (!clearOfFrame(box(s, y))) return null;
      for (const t of settled) {
        const ty = ys.get(t) ?? t.y;
        if (t === s || !conflicts(box(s, y), box(t, ty))) continue;
        if (t.y >= s.y) return null;
        work.push([t, ty - ceilQ(ty + t.h + gap - y)]);
      }
    }
    return ys;
  };

  for (const p of order) {
    for (;;) {
      if (--budget < 0) return null;
      const o = obstacles.find((ob) => crowds(box(p), ob));
      if (o !== undefined) {
        const up = centreY(o.rect) < centreY(box(p));
        const past = (ob: Obstacle, y: number): number => {
          const r = box(p, y);
          return up ? y + ceilQ(ob.rect.y + ob.rect.h + ob.clearance - r.y) : y - ceilQ(r.y + r.h + ob.clearance - ob.rect.y);
        };
        let moved = past(o, p.y);
        // Each step clears one more obstacle on the same side, so this ends within obstacles.length steps.
        for (let k = 0; k < obstacles.length && contains(zone, box(p, moved)); k++) {
          const next = obstacles.find((ob) => crowds(box(p, moved), ob) && (centreY(ob.rect) < centreY(box(p, moved))) === up);
          if (next === undefined) break;
          moved = past(next, moved);
        }
        if (!clearOfFrame(box(p, moved)) || settled.some((s) => conflicts(box(p, moved), box(s)))) return null;
        p.y = moved;
        continue;
      }
      const q = settled.find((s) => conflicts(box(p), box(s)));
      if (q === undefined) break;
      const need = ceilQ(q.y + q.h + gap - p.y);
      const raised = p.y + need;
      const lowered = q.y - need;
      if (clearOfFrame(box(p, raised))) {
        p.y = raised;
        continue;
      }
      if (clearOfFrame(box(q, lowered)) && settled.every((s) => s === q || !conflicts(box(q, lowered), box(s)))) {
        q.y = lowered;
        continue;
      }
      // Up to the zone's top (on the quantum), if that much is clear, and the stack beneath gives the rest.
      const room = Math.min(need, floorQ(zone.y + zone.h - p.y - p.h));
      const rise = room > 0 && clearOfFrame(box(p, p.y + room)) ? room : 0;
      const drops = lowerStack(q, q.y - (need - rise));
      if (drops === null) return null;
      for (const [s, y] of drops) s.y = y;
      p.y += rise;
    }
    settled.push(p);
  }

  const out: Placement[] = pieces.map((p) => ({ id: p.id, x: p.x, y: sx(p.y) }));
  return validatePlacements(items, out, obstacles, zone, gap).length === 0 ? out : null;
}
