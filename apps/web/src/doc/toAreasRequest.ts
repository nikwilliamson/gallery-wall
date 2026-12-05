/**
 * The multi-area half of a whole-wall run (docs/PLAN.md B2). Pure; `buildLayoutRequest`
 * (`doc/toLayoutRequest.ts`) calls in here, and the layout session uses the rest.
 *
 * A whole-wall run on a doc with at least one USABLE layout area arranges across the areas
 * (`distributeAreas`): every unlocked piece goes to the area it fits best, whichever area it
 * sits in now. An area is usable when it is a layout area, no other layout area overlaps it,
 * and some of it lies in the arrange area (`selectArrangeArea`, where automatic arranging may
 * put pieces). The spec the engine gets is the area's rectangle cut down to that, so nothing
 * is placed in the margins, under the ceiling margin or in trim.
 *
 * Order. The blocks are handed to the engine in reading order, except that an areas run with an
 * area in Salon or Symmetric lists them by id (see `buildLayoutRequest`), so that a re-run
 * of a layout, with the pieces now sitting where it put them, splits them the same way.
 *
 * Gaps. An area with a gap of its own uses it; the others use the run's. A piece that stays
 * where it is has one clearance for the whole wall, the largest gap in use anywhere, so a
 * result is never closer to it than any area asks.
 *
 * `validateAreasResult` is the engine's contract for several areas, checked on this side of the
 * worker: each piece inside the area it was assigned to, each area's pieces valid against that
 * area's gap and every obstacle, and no two pieces of different areas closer than the smaller
 * of their areas' gaps.
 */
import { separation, sx } from '@salon/geometry';
import { areasIndependent, validatePlacements, type AreasSuccess, type LayoutAreaSpec, type LayoutItem, type LayoutWarning, type Obstacle, type Violation } from '@salon/layout';
import { layoutAreas, overlappingAreas } from './areas';
import { runMode } from './look';
import { selectArrangeArea, selectLayoutArea } from './selectors';
import type { AreaId, LayoutAreaDoc, LayoutMode, Rect, Sx, WallDoc } from './types';

/** The rectangle two rects share, or null where they do not overlap (touching is not overlapping). */
export function intersection(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: sx(x0), y: sx(y0), w: sx(x1 - x0), h: sx(y1 - y0) } : null;
}

/** A layout area a whole-wall run can use, with the part of it arranging may use. */
export interface UsableArea {
  readonly area: LayoutAreaDoc;
  readonly rect: Rect;
}

/** The usable layout areas, in `areaOrder`. Empty when the wall has none, or the run falls back to one zone. */
export function usableAreas(doc: WallDoc): UsableArea[] {
  const arrange = selectArrangeArea(doc);
  if (arrange === null) return [];
  const overlapping = new Set<string>(overlappingAreas(doc));
  return layoutAreas(doc).flatMap((area) => {
    if (overlapping.has(area.id)) return [];
    const rect = intersection(area.rect, arrange);
    return rect === null ? [] : [{ area, rect }];
  });
}

/**
 * Whether a whole-wall run's usable areas cannot affect each other: no two come within the larger of their gaps, the
 * engine's own test for when pieces placed in one area become obstacles for another (`areasIndependent`). Only then is
 * each area's pool its own, so Shuffle may walk the combinations of the areas' layouts. `runGap` is the run's gap (the
 * wall's minimum gap unless the run asks for another); an area with a gap of its own uses that.
 */
export function areasCanCombine(doc: WallDoc, runGap: Sx = doc.constraints.minGap): boolean {
  return areasIndependent(usableAreas(doc).map(({ area, rect }) => ({ rect, gap: area.gap ?? runGap })));
}

/** How many layout areas a whole-wall run leaves out because they overlap another layout area. */
export function skippedOverlapping(doc: WallDoc): number {
  return overlappingAreas(doc).length;
}

/**
 * Whether the rect of a layout area lies wholly in the band under the ceiling that automatic arranging keeps clear
 * (`ceilingMargin`): part of it is inside the layout area, but none of it is at or below the top of the arrange
 * area, so nothing can be placed in it. False for an area that the arrange area reaches, for one wholly outside
 * the layout area (in the edge margin or the trim, which the edge-margin message is about), and when the wall
 * has no arrange area at all.
 */
export function aboveCeilingMargin(doc: WallDoc, area: Rect): boolean {
  const arrange = selectArrangeArea(doc);
  const layout = selectLayoutArea(doc);
  return arrange !== null && layout !== null && area.y >= arrange.y + arrange.h && intersection(area, layout) !== null;
}

/**
 * The names of the layout areas a whole-wall run leaves out because they lie wholly above the ceiling margin, in
 * `areaOrder`. An area that overlaps another is counted by `skippedOverlapping` instead.
 */
export function skippedAboveCeiling(doc: WallDoc): string[] {
  const overlapping = new Set<string>(overlappingAreas(doc));
  return layoutAreas(doc)
    .filter((area) => !overlapping.has(area.id) && aboveCeilingMargin(doc, area.rect))
    .map((area) => area.name);
}

/** One layout area as a whole-wall run uses it. */
export interface AreaRun {
  readonly id: AreaId;
  readonly name: string;
  /** What the engine gets. `gap` is set only when the area has a gap of its own. */
  readonly spec: LayoutAreaSpec;
  /** The mode the area is arranged in: its own, else the run's. */
  readonly mode: LayoutMode;
  /** The smallest gap the engine keeps between two pieces in this area. */
  readonly minGap: Sx;
  /** The area has its own mode (`layoutMode`), so the run's does not apply to it. */
  readonly ownMode: boolean;
}

export interface AreaRunOptions {
  readonly mode: LayoutMode;
  /** The seed for an area that has none of its own below. */
  readonly seed: number;
  /** A seed per area id: what each area repeats, or advances to. */
  readonly seeds?: Readonly<Record<string, number>>;
  /** The run's smallest gap between two pieces: used by an area with no gap of its own. */
  readonly runMinGap: Sx;
  readonly centerline: Sx;
}

/** The specs a run hands the engine, one per usable area, in the same order. */
export function areaRuns(usable: readonly UsableArea[], options: AreaRunOptions): AreaRun[] {
  // A mode stored as Salon (an older doc) runs as Organic.
  return usable.map(({ area, rect }) => ({
    id: area.id,
    name: area.name,
    ownMode: area.layoutMode !== null,
    mode: runMode(area.layoutMode ?? options.mode),
    minGap: area.gap ?? options.runMinGap,
    spec: {
      id: area.id,
      rect,
      mode: runMode(area.layoutMode ?? options.mode),
      ...(area.gap === null ? {} : { gap: area.gap }),
      seed: options.seeds?.[area.id] ?? options.seed,
      anchorY: sx(Math.min(Math.max(options.centerline, rect.y), rect.y + rect.h)),
    },
  }));
}

/**
 * The engine's contract for an areas result, checked again here. Empty means: every item is
 * placed once, in the area it was assigned to; that area's pieces keep its gap from each other
 * and the obstacle clearances; pieces of different areas keep the smaller of the two gaps.
 */
export function validateAreasResult(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  runs: readonly AreaRun[],
  result: Pick<AreasSuccess, 'placements' | 'assignment'>,
): Violation[] {
  const violations: Violation[] = [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const runOf = new Map(runs.map((run) => [run.id as string, run]));
  const at = new Map(result.placements.map((p) => [p.id, p]));
  const mine = new Map<string, LayoutItem[]>(runs.map((run) => [run.id, []]));
  for (const item of items) {
    const run = runOf.get(result.assignment[item.id] ?? '');
    if (run === undefined) violations.push({ kind: 'missing', id: item.id });
    else mine.get(run.id)?.push(item);
  }
  for (const p of result.placements) if (!byId.has(p.id)) violations.push({ kind: 'unknown', id: p.id });
  for (const run of runs) {
    const inRun = mine.get(run.id) ?? [];
    const ids = new Set(inRun.map((item) => item.id));
    violations.push(...validatePlacements(inRun, result.placements.filter((p) => ids.has(p.id)), obstacles, run.spec.rect, run.minGap));
  }
  // Across areas: the engine keeps the larger of the two gaps; the contract is the smaller.
  const rects = items.flatMap((item) => {
    const p = at.get(item.id);
    const run = runOf.get(result.assignment[item.id] ?? '');
    return p === undefined || run === undefined ? [] : [{ id: item.id, area: run.id, gap: run.minGap, rect: { x: sx(p.x), y: sx(p.y), w: item.w, h: item.h } }];
  });
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      if (a === undefined || b === undefined || a.area === b.area) continue;
      const s = separation(a.rect, b.rect);
      if (s < Math.min(a.gap, b.gap)) violations.push({ kind: 'item-gap', a: a.id, b: b.id, separation: s });
    }
  }
  return violations;
}

/** What one area got in a run, for the summary. */
export interface AreaOutcome {
  readonly id: AreaId;
  readonly name: string;
  /** The mode the area was arranged in: its own, or the run's. */
  readonly mode: LayoutMode;
  /** Blocks placed in it, counted as the headline counts them: a piece, or a group or shelf as one. */
  readonly pieces: number;
  readonly warnings: readonly LayoutWarning[];
  readonly variants?: { readonly index: number; readonly count: number };
}

/** The result as one entry per area of the run, in run order. */
export function areaOutcomes(runs: readonly AreaRun[], result: AreasSuccess): AreaOutcome[] {
  const byId = new Map(result.areas.map((area) => [area.id, area]));
  return runs.map((run) => {
    const summary = byId.get(run.id);
    return {
      id: run.id,
      name: run.name,
      mode: run.mode,
      pieces: summary?.itemIds.length ?? 0,
      warnings: summary?.warnings ?? [],
      ...(summary?.variants === undefined ? {} : { variants: summary.variants }),
    };
  });
}
