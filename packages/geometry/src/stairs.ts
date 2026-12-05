import type { Obstacle } from './keepout';
import { rect, type Pt, type Rect } from './rect';
import { sx, type Sx } from './units';
import type { StairsFixture } from './wall';

/*
 * Stairs geometry, in wall coordinates (x from the wall's left edge, y up from the floor).
 *
 * Everything is built for a flight rising right, then mirrored about the wall's width for
 * one rising left. Rising right, riser k (1..steps) stands at x_k with x_1 = f.x and
 * x_{k+1} = x_k + treadDepth, or x_k + depth when a landing follows riser k (a landing's
 * depth is the flat floor you stand on, riser to riser). Its top, the tread's front edge
 * (the nosing), is at baseHeight + k × riserHeight.
 *
 * The nosing line is the line through the nosings. On the lower floor it is flat at
 * baseHeight and meets the slope one tread before the first riser, where the line through
 * the nosings reaches the floor. Across a landing it is flat for `depth − treadDepth`, then
 * climbs over the last tread's worth to the next nosing, by the same rule. From the last
 * nosing it is flat at the top height (the upper floor).
 */

interface XY {
  readonly x: number;
  readonly y: number;
}

/** Where the first riser stands in the rising-right frame. */
function rightFrameX(f: StairsFixture, wallWidth: Sx): number {
  return f.rises === 'right' ? f.x : wallWidth - f.x;
}

/** The riser x positions, rising right from `x0`. */
function risers(f: StairsFixture, x0: number): number[] {
  const landingAfter = new Map(f.landings.map((l) => [l.afterStep, l.depth]));
  const xs: number[] = [];
  let x = x0;
  for (let k = 1; k <= f.steps; k++) {
    xs.push(x);
    x += landingAfter.get(k) ?? f.treadDepth;
  }
  return xs;
}

/** The unclipped nosing line rising right from `x0`, strictly increasing in x. */
function nosingLine(f: StairsFixture, x0: number): XY[] {
  const landingAfter = new Map(f.landings.map((l) => [l.afterStep, l.depth]));
  const line: XY[] = [{ x: x0 - f.treadDepth, y: f.baseHeight }];
  risers(f, x0).forEach((x, i) => {
    const k = i + 1;
    const y = f.baseHeight + k * f.riserHeight;
    line.push({ x, y });
    const depth = landingAfter.get(k);
    // The flat stretch ends one tread before the next riser; a landing no deeper than a tread adds none.
    if (depth !== undefined && depth > f.treadDepth && k < f.steps) line.push({ x: x + depth - f.treadDepth, y });
  });
  return line;
}

/** Floor height at x on a flight rising right: right-continuous, so a riser at x counts. */
function floorAt(f: StairsFixture, xs: readonly number[], x: number): number {
  return f.baseHeight + xs.filter((r) => r <= x).length * f.riserHeight;
}

const mirrorPt = (p: XY, wallWidth: Sx): Pt => ({ x: sx(wallWidth - p.x), y: sx(p.y) });

/**
 * Height of a piecewise-linear line at x, flat beyond its ends (0 for an empty line).
 * Interpolates as a weighted sum so a line and its mirror image give bit-identical heights.
 */
export function heightOn(line: readonly XY[], x: number): number {
  const first = line[0];
  if (first === undefined) return 0;
  if (x <= first.x) return first.y;
  for (let i = 1; i < line.length; i++) {
    const b = line[i]!;
    if (x <= b.x) {
      const a = line[i - 1]!;
      if (b.x === a.x) return b.y;
      return (a.y * (b.x - x) + b.y * (x - a.x)) / (b.x - a.x);
    }
  }
  return line[line.length - 1]!.y;
}

/** How far the skirt or rail, whichever is higher, reaches above the nosing line. */
export function stairsBandAbove(f: StairsFixture): Sx {
  return sx(Math.max(f.skirt?.height ?? 0, f.rail?.height ?? 0));
}

/** Height of the upper floor: the top of the last riser. */
export function stairsTopHeight(f: StairsFixture): Sx {
  return sx(f.baseHeight + f.steps * f.riserHeight);
}

/**
 * The nosing line's vertices, sorted by x and clipped to 0..wallWidth: the lower floor at
 * x 0 (or wallWidth when rising left), each nosing, the end of each landing's flat, and the
 * upper floor at the far wall edge. An end cut part-way up a slope is rounded to the
 * nearest sixteenth.
 */
export function pitchLine(f: StairsFixture, wallWidth: Sx): Pt[] {
  const line = nosingLine(f, rightFrameX(f, wallWidth));
  const clipped: Pt[] = [{ x: sx(0), y: sx(Math.round(heightOn(line, 0))) }];
  for (const p of line) if (p.x > 0 && p.x < wallWidth) clipped.push({ x: sx(p.x), y: sx(p.y) });
  clipped.push({ x: wallWidth, y: sx(Math.round(heightOn(line, wallWidth))) });
  return f.rises === 'right' ? clipped : clipped.map((p) => mirrorPt(p, wallWidth)).reverse();
}

/**
 * The stepped outline, riser by riser, from the lower floor at the wall edge behind the
 * flight to the upper floor at the far wall edge, clipped to 0..wallWidth. In flight order,
 * so for stairs rising left x runs from wallWidth down to 0.
 */
export function stairProfile(f: StairsFixture, wallWidth: Sx): Pt[] {
  const xs = risers(f, rightFrameX(f, wallWidth));
  let h = floorAt(f, xs, 0);
  const out: XY[] = [{ x: 0, y: h }];
  for (const x of xs) {
    if (x <= 0 || x >= wallWidth) continue;
    out.push({ x, y: h });
    h += f.riserHeight;
    out.push({ x, y: h });
  }
  out.push({ x: wallWidth, y: h });
  return f.rises === 'right'
    ? out.map((p) => ({ x: sx(p.x), y: sx(p.y) }))
    : out.map((p) => mirrorPt(p, wallWidth));
}

/** From the first riser to the last, clipped to 0..wallWidth; `x0 <= x1`. */
export function stairsSpan(f: StairsFixture, wallWidth: Sx): { x0: Sx; x1: Sx } {
  const xs = risers(f, rightFrameX(f, wallWidth));
  const clamp = (x: number): number => Math.min(Math.max(x, 0), wallWidth);
  const first = clamp(xs[0] ?? rightFrameX(f, wallWidth));
  const last = clamp(xs[xs.length - 1] ?? first);
  return f.rises === 'right'
    ? { x0: sx(first), x1: sx(last) }
    : { x0: sx(wallWidth - last), x1: sx(wallWidth - first) };
}

/**
 * The stairs keep-out as rectangles, sorted by x: one column for the lower floor, one for
 * the climb from the floor to the first nosing, one per tread, one per landing and one for
 * the upper floor, each clipped to 0..wallWidth. A column runs from y 0 up to the higher of
 * its floor and the nosing line plus `stairsBandAbove` anywhere across it. Columns with no
 * width or no height (a bare lower floor at height 0) are left out. Kind 'trim', ids
 * `stairs:<id>:<n>` numbered left to right.
 */
export function stairsObstacles(f: StairsFixture, wallWidth: Sx, clearance: Sx): Obstacle[] {
  const x0 = rightFrameX(f, wallWidth);
  const xs = risers(f, x0);
  const line = nosingLine(f, x0);
  const band = stairsBandAbove(f);
  const breaks = [0, ...line.map((p) => p.x).filter((x) => x > 0 && x < wallWidth), wallWidth];

  const columns: Rect[] = [];
  for (let i = 1; i < breaks.length; i++) {
    const a = breaks[i - 1]!;
    const b = breaks[i]!;
    // Rising right, the nosing line never falls, so its highest point is at the column's right end.
    const top = Math.ceil(Math.max(floorAt(f, xs, a), heightOn(line, b) + band));
    if (b > a && top > 0) columns.push(rect(a, 0, b - a, top));
  }

  const ordered = f.rises === 'right' ? columns : columns.map((r) => rect(wallWidth - r.x - r.w, 0, r.w, r.h)).reverse();
  return ordered.map((r, n) => ({ id: `stairs:${f.id}:${n}`, rect: r, clearance, kind: 'trim' }));
}
