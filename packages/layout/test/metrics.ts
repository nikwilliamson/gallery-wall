/**
 * What "a good arrangement" means on the example room, as numbers (ported from the diagnosis
 * scripts' measure.ts, with the changes below). The harness measures every layout in each area's
 * pool, then combines the areas into wall-level numbers.
 *
 * Lengths are sixteenths of an inch, y up from the floor. Every definition here is the harness's
 * own: nothing is read from the engine's scoring, so changing the score cannot move the yardstick.
 * The one engine function used is `structure` (shape.ts), because "rows and columns" is exactly
 * what that measures.
 *
 *  - centreBelow40: frames whose centre is lower than the centreline less 18" (40" for 58").
 *  - bottomBelow20: frames whose bottom edge is lower than 20".
 *  - lowest: the lowest bottom edge.
 *  - cutOff: frames outside the largest group (by frame area). Two frames are joined when they face
 *    each other (overlap on one axis) within 3 gaps on the other. A focal staying piece is a node
 *    too, joined to a frame facing it within its clearance + 3 gaps; it has no area of its own, so
 *    it can connect groups but never be the largest. (measure.ts has no such node: a deliberate
 *    change, so a row hung over a TV is one group.)
 *  - accidentalRuns: groups of 3 or more frames on one exact bottom line, with no two of them sharing
 *    a top line or a centre line (so with different heights all round), that cover less than 0.8 of
 *    the layout's width. That is a staircase of leftovers, not a deliberate row. A bottom line shared
 *    by frames that also share tops (a shelf of equal frames and one odd one) is not counted.
 *  - structure: `structure` of the frames inside their bounding box.
 *  - centreOffset: the area-weighted centre of the frames' y, with the focal staying piece counted
 *    at its own area, minus the centreline. Signed: above the line is positive.
 *
 * The wall is two areas that are arranged independently (the harness ignores neighbour obstacles:
 * see exampleRoom.ts), so wall-level numbers combine the areas: means and counts add, "share of
 * layouts with none" multiplies, "share with any" is one minus the product of the complements.
 * Across the mixes of one frame count, the shares and means are averaged; the largest cut-off is a
 * maximum; pool size and distinct count are the smallest, so a target on them holds for every mix.
 */
import { boundsOf, right, top, type Box } from '../src/salon/box';
import { structure } from '../src/salon/shape';
import { STRUCTURE_CUTS } from '../src/salon/tuning';
import type { Ranked } from '../src/salon/pool';
import type { AreaRun } from './exampleRoom';

const IN = 16;

/** A frame is low when its centre is lower than the centreline by this much. */
const LOW_BELOW_CENTRELINE = 18 * IN;
/** Bottom edge lower than this is on the floor. */
const LOW_BOTTOM = 20 * IN;
/** Frames join when they face each other within this many gaps. */
const NEAR_GAPS = 3;
/** A bottom run shorter than this share of the layout's width is not a through-line. */
const THROUGH_LINE = 0.8;
/** The focal staying piece counts at this multiple of its own area in the centre (the engine's FOCAL_PIECE_WEIGHT, kept as its own copy). */
const FOCAL_WEIGHT = 1;
/** Two layouts are the same when every piece is within this of a same-size piece. */
const SAME_TOLERANCE = IN;
/** Within-centreline shares. */
const WITHIN_1 = IN;
const WITHIN_3 = 3 * IN;

export interface FrameMetrics {
  readonly centreBelow40: number;
  readonly bottomBelow20: number;
  readonly lowest: number;
  readonly cutOff: number;
  readonly accidentalRuns: number;
  readonly structure: number;
  readonly centreOffset: number;
}

export interface MeasureContext {
  readonly gap: number;
  readonly anchorY: number;
  readonly focal: { readonly box: Box; readonly clearance: number } | null;
}

/** Whether two boxes face each other: overlapping on one axis, within `near` on the other. */
function facing(a: Box, b: Box, near: number): boolean {
  const gx = Math.max(a.x - right(b), b.x - right(a));
  const gy = Math.max(a.y - top(b), b.y - top(a));
  return (gy < 0 && gx >= 0 && gx <= near) || (gx < 0 && gy >= 0 && gy <= near);
}

/** Frames outside the largest group. */
function cutOffOf(frames: readonly Box[], ctx: MeasureContext): number {
  const n = frames.length;
  const nodes: Box[] = [...frames];
  if (ctx.focal !== null) nodes.push(ctx.focal.box);
  const reach = (i: number, j: number): number => {
    const withFocal = ctx.focal !== null && (i === n || j === n);
    return NEAR_GAPS * ctx.gap + (withFocal ? ctx.focal!.clearance : 0);
  };
  const group = nodes.map(() => -1);
  let groups = 0;
  for (let i = 0; i < nodes.length; i++) {
    if (group[i] !== -1) continue;
    group[i] = groups;
    const stack = [i];
    while (stack.length > 0) {
      const k = stack.pop()!;
      for (let j = 0; j < nodes.length; j++) {
        if (group[j] === -1 && facing(nodes[k]!, nodes[j]!, reach(k, j))) {
          group[j] = groups;
          stack.push(j);
        }
      }
    }
    groups++;
  }
  const area = new Array<number>(groups).fill(0);
  const count = new Array<number>(groups).fill(0);
  frames.forEach((f, i) => {
    area[group[i]!]! += f.w * f.h;
    count[group[i]!]!++;
  });
  let main = 0;
  for (let g = 1; g < groups; g++) if (area[g]! > area[main]!) main = g;
  return n - count[main]!;
}

/** Bottom-line groups that are an accident: 3 or more frames, no two sharing a top or a centre, short of a through-line. */
function accidentalRunsOf(frames: readonly Box[]): number {
  const bb = boundsOf(frames);
  if (bb === null) return 0;
  const byBottom = new Map<number, Box[]>();
  for (const f of frames) byBottom.set(f.y, [...(byBottom.get(f.y) ?? []), f]);
  let runs = 0;
  for (const group of byBottom.values()) {
    if (group.length < 3) continue;
    const tops = new Set(group.map((f) => top(f)));
    const centres = new Set(group.map((f) => 2 * f.y + f.h));
    if (tops.size < group.length || centres.size < group.length) continue;
    const span = Math.max(...group.map(right)) - Math.min(...group.map((f) => f.x));
    if (span < THROUGH_LINE * bb.w) runs++;
  }
  return runs;
}

export function measureLayout(frames: readonly Box[], ctx: MeasureContext): FrameMetrics {
  if (frames.length === 0) {
    return { centreBelow40: 0, bottomBelow20: 0, lowest: 0, cutOff: 0, accidentalRuns: 0, structure: 1, centreOffset: 0 };
  }
  const lowLine = ctx.anchorY - LOW_BELOW_CENTRELINE;
  let area = 0;
  let moment = 0;
  for (const f of frames) {
    area += f.w * f.h;
    moment += f.w * f.h * (f.y + f.h / 2);
  }
  if (ctx.focal !== null) {
    const a = FOCAL_WEIGHT * ctx.focal.box.w * ctx.focal.box.h;
    area += a;
    moment += a * (ctx.focal.box.y + ctx.focal.box.h / 2);
  }
  return {
    centreBelow40: frames.filter((f) => f.y + f.h / 2 < lowLine).length,
    bottomBelow20: frames.filter((f) => f.y < LOW_BOTTOM).length,
    lowest: Math.min(...frames.map((f) => f.y)),
    cutOff: cutOffOf(frames, ctx),
    accidentalRuns: accidentalRunsOf(frames),
    structure: structure(frames, boundsOf(frames)!, STRUCTURE_CUTS),
    centreOffset: moment / area - ctx.anchorY,
  };
}

/**
 * Same picture on the wall: every piece of `a` has a piece of the same size within `tol` on both
 * axes in `b`, and no piece of `b` is used twice. Positions are absolute: a mirrored or moved
 * cluster is a different layout to the person looking at the wall.
 */
export function sameLayout(a: readonly Box[], b: readonly Box[], tol: number = SAME_TOLERANCE): boolean {
  if (a.length !== b.length) return false;
  const near = (p: Box, q: Box): boolean => p.w === q.w && p.h === q.h && Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol;
  const owner = new Array<number>(b.length).fill(-1);
  const assign = (i: number, seen: boolean[]): boolean => {
    for (let j = 0; j < b.length; j++) {
      if (seen[j] || !near(a[i]!, b[j]!)) continue;
      seen[j] = true;
      if (owner[j] === -1 || assign(owner[j]!, seen)) {
        owner[j] = i;
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < a.length; i++) if (!assign(i, new Array<boolean>(b.length).fill(false))) return false;
  return true;
}

/** How many layouts there are once the ones that are the same as an earlier one are left out. */
export function distinctCount(layouts: readonly (readonly Box[])[], tol: number = SAME_TOLERANCE): number {
  const kept: (readonly Box[])[] = [];
  for (const l of layouts) if (!kept.some((k) => sameLayout(k, l, tol))) kept.push(l);
  return kept.length;
}

/** A pool layout as plain boxes. */
export function boxesOf(layout: Pick<Ranked, 'frames'>): Box[] {
  return layout.frames.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h }));
}

export interface CountSummary {
  /** Frames centred below the low line, summed over the areas, then averaged over the mixes. */
  readonly meanCentreBelow40: number;
  /** Share of wall layouts with no such frame: the product of the areas' shares, averaged over the mixes. */
  readonly shareNoLow: number;
  /** Share of wall layouts with an accidental bottom run: 1 - prod(1 - share), averaged over the mixes. */
  readonly accidentalShare: number;
  /** Frames cut off from their cluster, summed over the areas, averaged over the mixes. */
  readonly meanCutOff: number;
  /** The largest, over the mixes, of the sum over the areas of the most frames cut off in one layout. */
  readonly maxCutOff: number;
  /** The lowest bottom edge in any layout of any area of the first (fixed) mix, in sixteenths. */
  readonly lowestBottomFixed: number;
  /** Rows-and-columns structure of each area's best layout, weighted by the area's frame area, averaged over the mixes. */
  readonly structureSeed0: number;
  /** Per area id (the rest likewise): share of the pool made by the banded generator, averaged over the mixes. */
  readonly bandedShare: Record<string, number>;
  /** Share of the area's layouts whose centre is within 1" of the centreline. */
  readonly within1: Record<string, number>;
  /** Likewise within 3". */
  readonly within3: Record<string, number>;
  /** Pairwise-distinct layouts in the area's pool: the smallest over the mixes. */
  readonly distinct: Record<string, number>;
  /** Layouts in the area's pool: the smallest over the mixes. */
  readonly poolSize: Record<string, number>;
}

interface AreaStats {
  readonly id: string;
  readonly meanCentreBelow40: number;
  readonly shareNoLow: number;
  readonly accidentalShare: number;
  readonly meanCutOff: number;
  readonly maxCutOff: number;
  readonly lowest: number;
  readonly structure0: number;
  readonly frameArea: number;
  readonly banded: number;
  readonly within1: number;
  readonly within3: number;
  readonly distinct: number;
  readonly pool: number;
}

const mean = (values: readonly number[]): number => values.reduce((s, v) => s + v, 0) / values.length;
const share = (values: readonly number[], test: (v: number) => boolean): number => values.filter(test).length / values.length;

function statsOf(run: AreaRun): AreaStats {
  const ctx: MeasureContext = {
    gap: run.env.gap,
    anchorY: run.env.anchorY,
    focal: run.focal === null ? null : { box: run.focal.box, clearance: run.focal.clearance },
  };
  const layouts = run.pool.layouts.map((l) => boxesOf(l));
  const m = layouts.map((frames) => measureLayout(frames, ctx));
  const best = layouts[0]!;
  return {
    id: run.id,
    meanCentreBelow40: mean(m.map((x) => x.centreBelow40)),
    shareNoLow: share(m.map((x) => x.centreBelow40), (v) => v === 0),
    accidentalShare: share(m.map((x) => x.accidentalRuns), (v) => v > 0),
    meanCutOff: mean(m.map((x) => x.cutOff)),
    maxCutOff: Math.max(...m.map((x) => x.cutOff)),
    lowest: Math.min(...m.map((x) => x.lowest)),
    structure0: m[0]!.structure,
    frameArea: best.reduce((s, f) => s + f.w * f.h, 0),
    banded: share(run.pool.layouts.map((l) => (l.banded ? 1 : 0)), (v) => v === 1),
    within1: share(m.map((x) => Math.abs(x.centreOffset)), (v) => v <= WITHIN_1),
    within3: share(m.map((x) => Math.abs(x.centreOffset)), (v) => v <= WITHIN_3),
    distinct: distinctCount(layouts),
    pool: layouts.length,
  };
}

/** One mix: the areas combined into wall-level numbers. */
function wallOf(areas: readonly AreaStats[]): Omit<CountSummary, 'bandedShare' | 'within1' | 'within3' | 'distinct' | 'poolSize'> {
  const frameArea = areas.reduce((s, a) => s + a.frameArea, 0);
  return {
    meanCentreBelow40: areas.reduce((s, a) => s + a.meanCentreBelow40, 0),
    shareNoLow: areas.reduce((p, a) => p * a.shareNoLow, 1),
    accidentalShare: 1 - areas.reduce((p, a) => p * (1 - a.accidentalShare), 1),
    meanCutOff: areas.reduce((s, a) => s + a.meanCutOff, 0),
    maxCutOff: areas.reduce((s, a) => s + a.maxCutOff, 0),
    lowestBottomFixed: Math.min(...areas.map((a) => a.lowest)),
    structureSeed0: areas.reduce((s, a) => s + a.structure0 * a.frameArea, 0) / frameArea,
  };
}

/**
 * The numbers for one frame count: `runsPerMix[m]` is the areas of mix `m` (`exampleRuns`), the
 * first being the fixed mix. An area with no pieces in a mix is left out of that mix.
 */
export function summarise(runsPerMix: readonly AreaRun[][]): CountSummary {
  const perMix = runsPerMix.map((runs) => runs.map(statsOf));
  const walls = perMix.map(wallOf);
  const ids = [...new Set(perMix.flatMap((areas) => areas.map((a) => a.id)))];
  const each = (pick: (a: AreaStats) => number, combine: (v: number[]) => number): Record<string, number> =>
    Object.fromEntries(ids.map((id) => [id, combine(perMix.flatMap((areas) => areas.filter((a) => a.id === id).map(pick)))]));
  return {
    meanCentreBelow40: mean(walls.map((w) => w.meanCentreBelow40)),
    shareNoLow: mean(walls.map((w) => w.shareNoLow)),
    accidentalShare: mean(walls.map((w) => w.accidentalShare)),
    meanCutOff: mean(walls.map((w) => w.meanCutOff)),
    maxCutOff: Math.max(...walls.map((w) => w.maxCutOff)),
    lowestBottomFixed: walls[0]!.lowestBottomFixed,
    structureSeed0: mean(walls.map((w) => w.structureSeed0)),
    bandedShare: each((a) => a.banded, mean),
    within1: each((a) => a.within1, mean),
    within3: each((a) => a.within3, mean),
    distinct: each((a) => a.distinct, (v) => Math.min(...v)),
    poolSize: each((a) => a.pool, (v) => Math.min(...v)),
  };
}

const f2 = (v: number): string => (Math.round(v * 100) / 100).toString();
const perArea = (r: Record<string, number>, fmt: (v: number) => string = f2): string =>
  Object.entries(r)
    .map(([id, v]) => `${id} ${fmt(v)}`)
    .join(', ');

/** The summary as text, for the test's printout. */
export function formatSummary(s: CountSummary): string {
  return [
    `  frames centred below 40": mean ${f2(s.meanCentreBelow40)}; layouts with none ${f2(s.shareNoLow)}`,
    `  accidental bottom runs: ${f2(s.accidentalShare)} of layouts`,
    `  cut off from their cluster: mean ${f2(s.meanCutOff)}, max ${s.maxCutOff}`,
    `  lowest bottom, fixed mix: ${f2(s.lowestBottomFixed / IN)}"`,
    `  structure at seed 0: ${f2(s.structureSeed0)}`,
    `  banded share of the pool: ${perArea(s.bandedShare)}`,
    `  centre within 1": ${perArea(s.within1)}; within 3": ${perArea(s.within3)}`,
    `  distinct layouts in the pool (smallest over mixes): ${perArea(s.distinct)}; pool size: ${perArea(s.poolSize)}`,
  ].join('\n');
}
