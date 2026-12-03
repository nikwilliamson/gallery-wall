/**
 * What "a good fill" means, as numbers. Every definition is the harness's own and reads only the request and the
 * result (nothing from the generator's score), so changing the score cannot move the yardstick. Lengths are
 * sixteenths of an inch, y up from the floor; the frames measured are the must-use frames and the additions.
 *
 *  - coverage: the share of the spaces' capacity (area less the obstacles' keep-outs) that frames cover, over all spaces,
 *    counting only the part of each space above the request's floor line when it has one.
 *  - gapSpread: the largest less the smallest separation between two frames that face each other (overlap on one
 *    axis) within three gaps along the other. 0 when there is no such pair; a mosaic that closes its rows evenly has a small one.
 *  - lowFrames: frames centred lower than the centreline less 18" (40" for 58"); lowFramesFloor: lower than 20".
 *  - lowest: the lowest bottom edge.
 *  - edgeGap: over the spaces that hold a frame, the larger of |left margin - right margin| (a margin is the
 *    distance from the outermost frame to the space's edge), so a lopsided fill shows up.
 *  - distinctSizes: how many menu sizes the additions use.
 */
import { rect } from '@salon/geometry';
import { coveredArea, keepOuts, roomOf } from '../src/areas/room';
import type { FillRequest, FillSuccess } from '../src';

const IN = 16;
const LOW_BELOW_CENTRELINE = 18 * IN;
const LOW_FLOOR = 20 * IN;
/** Two frames face each other within this many gaps. */
const FACING_GAPS = 3;

export interface FillMetrics {
  readonly coverage: number;
  readonly gapSpread: number;
  readonly lowFrames: number;
  readonly lowFramesFloor: number;
  readonly lowest: number;
  readonly edgeGap: number;
  readonly distinctSizes: number;
  readonly costCents: number;
  readonly additions: number;
  readonly unpriced: number;
}

interface Hung {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Every frame the result hangs. */
function hung(req: FillRequest, result: FillSuccess): Hung[] {
  const size = new Map(req.mustUse.map((f) => [f.id, f]));
  return [
    ...result.placements.map((p) => ({ x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h })),
    ...result.additions.map((a) => ({ x: a.x, y: a.y, w: a.w, h: a.h })),
  ];
}

/** Largest less smallest separation over the facing pairs, 0 when there are none. */
function spreadOf(frames: readonly Hung[], gap: number): number {
  const near = FACING_GAPS * gap;
  let lo = Infinity;
  let hi = -Infinity;
  const note = (d: number): void => {
    if (d < 0 || d > near) return;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  };
  for (const a of frames) {
    for (const b of frames) {
      if (a === b) continue;
      if (Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)) note(b.x - (a.x + a.w)); // b is right of a
      if (Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x)) note(b.y - (a.y + a.h)); // b is above a
    }
  }
  return hi < lo ? 0 : hi - lo;
}

export function measureFillResult(req: FillRequest, result: FillSuccess): FillMetrics {
  const frames = hung(req, result);
  const { anchorY, gap } = req.options;
  const blocks = keepOuts(req.obstacles);
  let capacity = 0;
  let covered = 0;
  let edgeGap = 0;
  const floorY = req.options.floorY ?? -Infinity;
  for (const s of req.spaces) {
    // Coverage counts only the part of a space above the floor line, as the fill's own summary does.
    const lo = Math.max(s.rect.y, floorY);
    const hi = s.rect.y + s.rect.h;
    if (hi > lo) {
      const above = rect(s.rect.x, lo, s.rect.w, hi - lo);
      capacity += roomOf(above, blocks).capacity;
      covered += coveredArea(above, frames);
    }
    const inside = frames.filter((f) => f.x + f.w / 2 > s.rect.x && f.x + f.w / 2 < s.rect.x + s.rect.w && f.y + f.h / 2 > s.rect.y && f.y + f.h / 2 < s.rect.y + s.rect.h);
    if (inside.length === 0) continue;
    const left = Math.min(...inside.map((f) => f.x)) - s.rect.x;
    const right = s.rect.x + s.rect.w - Math.max(...inside.map((f) => f.x + f.w));
    edgeGap = Math.max(edgeGap, Math.abs(left - right));
  }
  return {
    coverage: capacity > 0 ? covered / capacity : 0,
    gapSpread: spreadOf(frames, gap),
    lowFrames: frames.filter((f) => f.y + f.h / 2 < anchorY - LOW_BELOW_CENTRELINE).length,
    lowFramesFloor: frames.filter((f) => f.y + f.h / 2 < LOW_FLOOR).length,
    lowest: frames.length > 0 ? Math.min(...frames.map((f) => f.y)) : 0,
    edgeGap,
    distinctSizes: new Set(result.additions.map((a) => a.sizeId)).size,
    costCents: result.costCents,
    additions: result.additions.length,
    unpriced: result.unpriced,
  };
}

const inches = (v: number): string => (v / IN).toFixed(1);
const pad = (s: string, n: number): string => s.padStart(n);

/** A fixed-width table, one row per run. `valid` and `ms` are printed when a row has them. */
export function formatFillTable(rows: readonly { readonly label: string; readonly m: FillMetrics; readonly valid?: boolean; readonly ms?: number }[]): string {
  const labelWidth = Math.max(5, ...rows.map((r) => r.label.length));
  const head = ['adds', 'cover', 'cost$', 'spread"', '<40"', '<20"', 'low"', 'edge"', 'sizes', 'valid', 'ms'];
  const lines = [`${'run'.padEnd(labelWidth)}  ${head.map((h) => pad(h, 7)).join(' ')}`];
  for (const { label, m, valid, ms } of rows) {
    const cells = [
      String(m.additions),
      m.coverage.toFixed(2),
      (m.costCents / 100).toFixed(0),
      inches(m.gapSpread),
      String(m.lowFrames),
      String(m.lowFramesFloor),
      inches(m.lowest),
      inches(m.edgeGap),
      String(m.distinctSizes),
      valid === undefined ? '' : valid ? '100%' : 'FAIL',
      ms === undefined ? '' : ms.toFixed(0),
    ];
    lines.push(`${label.padEnd(labelWidth)}  ${cells.map((c) => pad(c, 7)).join(' ')}`);
  }
  return lines.join('\n');
}
