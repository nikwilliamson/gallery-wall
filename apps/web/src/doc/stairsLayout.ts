/**
 * Climbing arrangements on a stairs wall (docs/superpowers/specs/2026-12-03-stair-walls-design.md,
 * "Climbing arrangements"). Pure.
 *
 * The layout engine only knows level arrangements, so a run that follows the stairs is made
 * in a flattened frame, y′ = y − lift(x), where the nosing line is level at the base height,
 * and then lifted back by the tilt post-pass (`applyTilt` in @salon/layout), which checks
 * the result against the real request carried in `tilt`.
 *
 * `lift(x)` is the nosing line's height above the foot of the flight, capped so that the
 * centreline never climbs past the middle of the band left above the top of the flight
 * (the stairs keep-out below, the ceiling margin above). On a double-height stairwell the
 * cap never bites; on a single-height wall the arrangement climbs part way, then runs level.
 */

import { heightOn, pitchLine, stairsBandAbove, stairsSpan, sx, wallBounds, type Rect, type StairsFixture, type Sx } from '@salon/geometry';
import { liftAt, type LayoutOptions, type LiftProfile, type Obstacle, type TiltSpec } from '@salon/layout';
import { runMode } from './look';
import { selectArrangeArea } from './selectors';
import type { BuiltLayoutRequest, LayoutScope } from './toLayoutRequest';
import type { LayoutMode, WallDoc } from './types';

/** The wall's stairs fixture (there is at most one), or null. */
export function stairsOf(doc: WallDoc): StairsFixture | null {
  for (const f of Object.values(doc.fixtures)) if (f.type === 'stairs') return f;
  return null;
}

/**
 * Whether a run over `scope` in `mode` climbs with the stairs: the wall has stairs, Follow the
 * stairs is not switched off, the mode is Row or Organic (or a stored Salon), and the run is a
 * whole-wall run on a wall with no usable layout areas (`usableAreaCount`), or a selected-pieces
 * run. Grid, Mixed and Symmetric runs, and area, group and shelf runs, stay level: the stairs are
 * only a keep-out.
 */
export function followsStairs(doc: WallDoc, scope: LayoutScope, usableAreaCount: number, mode: LayoutMode): boolean {
  if (stairsOf(doc) === null || doc.zone.followStairs === false) return false;
  // Organic takes over Salon's climbing; a stored Salon runs as Organic.
  const run = runMode(mode);
  if (run !== 'row' && run !== 'organic') return false;
  return (scope.kind === 'wall' && usableAreaCount === 0) || scope.kind === 'selection';
}

/** The top of the band arranging may use: the arrange area's top, else the wall height less the ceiling margin. */
function bandTop(doc: WallDoc): number {
  const area = selectArrangeArea(doc);
  if (area !== null) return area.y + area.h;
  const wall = wallBounds(doc.wall);
  return wall.y + wall.h - doc.constraints.ceilingMargin;
}

/**
 * The highest the nosing line gets on the wall: the upper floor when the whole flight is on
 * it, else where the line is cut off at the wall's edge. The line never falls, so that is its
 * highest point.
 */
function onWallTop(doc: WallDoc, stairs: StairsFixture): number {
  return Math.max(...pitchLine(stairs, doc.wall.width).map((p) => p.y));
}

/**
 * The top of the stairs keep-out at the highest point of the flight on the wall: the upper
 * floor (or the nosing line where it runs off the wall), plus the skirt or rail, plus the edge margin.
 */
function bandBottomAtTop(doc: WallDoc, stairs: StairsFixture): number {
  return onWallTop(doc, stairs) + stairsBandAbove(stairs) + doc.constraints.edgeMargin;
}

/** Whether any band is left between the stairs keep-out and the ceiling margin above the highest point of the flight on the wall. */
export function stairsHaveRoom(doc: WallDoc, stairs: StairsFixture): boolean {
  return bandBottomAtTop(doc, stairs) < bandTop(doc);
}

/**
 * How far a climbing arrangement rises at each x: the nosing line less the base height,
 * capped at `maxLift`, the largest lift that keeps `baseHeight + centerlineHeight + lift` at
 * or below the middle of the band above the top of the flight. Where the line crosses the cap
 * the crossing is a point of its own, so the lift stays continuous. Empty when the cap is not
 * above 0: then nothing climbs.
 */
export function liftProfile(doc: WallDoc, stairs: StairsFixture): LiftProfile {
  const mid = (bandBottomAtTop(doc, stairs) + bandTop(doc)) / 2;
  const maxLift = Math.floor(mid - stairs.baseHeight - doc.constraints.centerlineHeight);
  if (maxLift <= 0) return [];
  const raw = pitchLine(stairs, doc.wall.width).map((p) => [p.x, p.y - stairs.baseHeight] as const);
  const out: Array<readonly [number, number]> = [];
  raw.forEach(([x, lift], i) => {
    const prev = raw[i - 1];
    // The line is monotone, so it crosses the cap at most once, between two points on either side.
    if (prev !== undefined && (prev[1] - maxLift) * (lift - maxLift) < 0) {
      out.push([prev[0] + ((maxLift - prev[1]) / (lift - prev[1])) * (x - prev[0]), maxLift]);
    }
    out.push([x, Math.min(lift, maxLift)]);
  });
  return out;
}

/** The profile's lowest and highest lift over x0..x1: at the ends, or at a point of the profile between them. */
function liftRange(profile: LiftProfile, x0: number, x1: number): { min: number; max: number } {
  const lifts = [liftAt(profile, x0), liftAt(profile, x1), ...profile.filter(([x]) => x > x0 && x < x1).map(([, l]) => l)];
  return { min: Math.min(...lifts), max: Math.max(...lifts) };
}

/**
 * The request in the flat frame, with `tilt` holding the real obstacles and zone to lift
 * the result back against:
 *  - the stairs' own columns keep their x and run from 0 up to the highest the nosing line
 *    plus the skirt or rail reaches across them in the flat frame (level at `baseHeight` plus
 *    that height while the lift follows the line, rising again where the cap holds it);
 *  - every other obstacle but a staying piece (role 'piece', kept whole) is cut into one slice
 *    per keep-out column it crosses (ids `<id>#<n>` when there is more than one; role and
 *    clearance kept), and each slice or piece covers every height it could take once lifted,
 *    `y − max lift` to `y + h − min lift` across it;
 *  - the ceiling, which falls by the lift in the flat frame, is stepped in with `'void'`
 *    columns `stairs-ceiling:<fixtureId>:<n>` from the zone's top less the most the lift
 *    reaches across each column (rounded up to the quantum, as the tilt rounds it), up to the zone's top;
 *  - the zone keeps its height and is centred on the flight's midpoint, held a third of the
 *    real zone's width from either side, as wide as staying inside the real zone allows;
 *  - `anchorY` is the centreline above the foot of the flight;
 *  - `tilt.quantum` is the request's own (the engine's default, 1/8", if it has none).
 * Without stairs the request is returned as it is.
 */
export function flattenRequest(doc: WallDoc, request: BuiltLayoutRequest & { ok: true }): BuiltLayoutRequest {
  const stairs = stairsOf(doc);
  if (stairs === null) return request;
  const profile = liftProfile(doc, stairs);
  const line = pitchLine(stairs, doc.wall.width);
  const band = stairsBandAbove(stairs);
  const own = `stairs:${stairs.id}:`;

  // The keep-out's columns: the lower floor, the climb to the first nosing, each tread and landing, the upper floor.
  const columnBreaks = line.map((p) => p.x).filter((x) => x > 0 && x < doc.wall.width);

  const obstacles: Obstacle[] = request.obstacles.flatMap((o) => {
    const x0 = o.rect.x;
    const x1 = o.rect.x + o.rect.w;
    if (o.id.startsWith(own)) {
      const xs = [x0, x1, ...line.map((p) => p.x), ...profile.map(([x]) => x)].filter((x) => x >= x0 && x <= x1);
      const top = Math.ceil(Math.max(...xs.map((x) => heightOn(line, x) + band - liftAt(profile, x))));
      return [{ ...o, rect: { x: o.rect.x, y: sx(0), w: o.rect.w, h: sx(Math.max(top, 0)) } }];
    }
    // Sliced per column first, so a wide obstacle is lowered by each column's own lift, not the most anywhere across it.
    // A staying piece is kept whole: Salon composes the arrangement with it as one rectangle.
    const cuts = o.role === 'piece' ? [x0, x1] : [x0, ...columnBreaks.filter((x) => x > x0 && x < x1), x1];
    const slices = cuts.slice(1).map((b, i) => {
      const a = cuts[i]!;
      const { min, max } = liftRange(profile, a, b);
      const y0 = Math.floor(o.rect.y - max);
      const y1 = Math.ceil(o.rect.y + o.rect.h - min);
      return { ...o, rect: { x: sx(a), y: sx(y0), w: sx(b - a), h: sx(y1 - y0) } };
    });
    return slices.length === 1 ? slices : slices.map((slice, n) => ({ ...slice, id: `${o.id}#${n}` }));
  });

  const quantum = request.opts.quantum ?? sx(2);
  const zone = centredOn(request.zone, stairsSpan(stairs, doc.wall.width));
  const top = zone.y + zone.h;
  const zoneRight = zone.x + zone.w;
  const breaks = [zone.x, ...profile.map(([x]) => x).filter((x) => x > zone.x && x < zoneRight), zoneRight];
  let n = 0;
  for (let i = 1; i < breaks.length; i++) {
    const a = Math.floor(breaks[i - 1]!);
    const b = Math.ceil(breaks[i]!);
    // Rounded up to the quantum, as the tilt rounds a piece's lift: a piece flush with this void is flush with the zone's top once lifted.
    const lift = Math.ceil(liftRange(profile, a, b).max / quantum) * quantum;
    if (b <= a || lift <= 0) continue;
    obstacles.push({ id: `stairs-ceiling:${stairs.id}:${n++}`, rect: { x: sx(a), y: sx(top - lift), w: sx(b - a), h: sx(lift) }, clearance: sx(0), role: 'void' });
  }

  const opts: LayoutOptions = { ...request.opts, anchorY: sx(stairs.baseHeight + doc.constraints.centerlineHeight) };
  const tilt: TiltSpec = { profile, obstacles: request.obstacles, zone: request.zone, gap: request.minItemGap, quantum };
  return { ...request, obstacles, zone, opts, tilt };
}

/**
 * `zone` narrowed evenly about the span's midpoint (to the sixteenth), still inside `zone`. The
 * midpoint is first held a third of the zone's width from either side, so the zone is never
 * narrowed below two-thirds of its width.
 */
function centredOn(zone: Rect, span: { readonly x0: Sx; readonly x1: Sx }): Rect {
  // Doubled, so a midpoint on a half-sixteenth stays whole.
  const third2 = Math.ceil((2 * zone.w) / 3);
  const mid2 = Math.min(Math.max(span.x0 + span.x1, 2 * zone.x + third2), 2 * (zone.x + zone.w) - third2);
  const half2 = Math.min(mid2 - 2 * zone.x, 2 * (zone.x + zone.w) - mid2);
  const x0 = Math.ceil((mid2 - half2) / 2);
  const x1 = Math.floor((mid2 + half2) / 2);
  return { x: sx(x0), y: zone.y, w: sx(x1 - x0), h: zone.h };
}
