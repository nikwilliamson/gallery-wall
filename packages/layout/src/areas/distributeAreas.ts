/**
 * Arranging pieces over several layout areas of one wall, each piece in the area it fits best.
 *
 * Pure and deterministic, like `distribute`: no clock, no `Math.random`.
 *
 *  1. Degenerate cases. No areas is a caller bug and throws, as do two areas with the same id. No
 *     pieces is an empty success. One area is exactly `distribute` on that area.
 *  2. Room (room.ts). Each area's clear rectangles and capacity, every obstacle kept at its
 *     clearance.
 *  3. Split (split.ts). Which area each piece goes to. A piece that fits no area's clear space
 *     at all is a failure with `areaId: null` before anything is arranged.
 *  4. Arrange. Areas in order of capacity, largest first, each with `distribute` on its own
 *     rect, mode, gap, seed and anchor height. Every piece already placed in another area is an
 *     extra obstacle (role 'void': kept clear, never built around) at the larger of the two
 *     areas' gaps, so no two pieces of different areas end up closer than either area's gap.
 *  5. Repair. When an area's arrangement fails, its smallest piece (a whole pair in Symmetric
 *     mode) moves to the area with the most slack (capacity less the frame area it was given)
 *     that can hold it and that the piece was not moved out of before. A receiver that was
 *     already arranged is arranged again with the piece; if it then fails, the move is undone and
 *     the next receiver (then the next-smallest piece) is tried. Every attempted move counts
 *     against `REPAIR_MOVES_PER_AREA` x areas. When no move is left, the run fails with the
 *     failing area's own report and `areaId` set. There is never a partial success.
 *
 * Areas must not overlap each other. If they do, nothing breaks: each area still keeps clear of
 * the pieces already placed in the others, but the pieces of one may end up inside the rect of
 * another, and the split counts the shared wall twice.
 *
 * Cost: every inner call is an ordinary engine call with its own evaluation caps (salon/tuning.ts),
 * and there are at most areas + 2 x repair moves of them.
 */
import { sx, type Rect, type Sx } from '@salon/geometry';
import { distribute } from '../distribute';
import { clamp, grow, overlapArea, type Box } from '../salon/box';
import type {
  LayoutFailure,
  LayoutItem,
  LayoutMode,
  LayoutOptions,
  LayoutResult,
  LayoutSuccess,
  LayoutWarning,
  Obstacle,
  Placement,
} from '../types';
import { holds, keepOuts, roomOf, shortfall, type Room } from './room';
import { makeUnits, splitUnits, type Unit } from './split';
import { REPAIR_MOVES_PER_AREA } from './tuning';

export interface LayoutAreaSpec {
  readonly id: string;
  /** The area, already clipped to the usable wall. Areas must not overlap each other. */
  readonly rect: Rect;
  /** Default: `opts.mode`. */
  readonly mode?: LayoutMode;
  /** Default: `opts.gap`. When given, the run's `gapX` / `gapY` do not apply to this area. */
  readonly gap?: Sx;
  /** Default: `opts.seed`. */
  readonly seed?: number;
  /** Default: `opts.anchorY` clamped into the rect (or the rect's middle when that is unset too). */
  readonly anchorY?: Sx;
}

export interface AreaSummary {
  readonly id: string;
  /** In input item order. Empty when the area got no pieces. */
  readonly itemIds: string[];
  readonly warnings: LayoutWarning[];
  readonly variants?: { readonly index: number; readonly count: number };
}

export interface AreasSuccess {
  readonly ok: true;
  /** One per item, in input item order. */
  readonly placements: Placement[];
  /** Item id to area id. */
  readonly assignment: Record<string, string>;
  /** In input area order, empty areas included. */
  readonly areas: ReadonlyArray<AreaSummary>;
}

/** The area that could not be arranged; null when a piece fits no area at all. */
export type AreasFailure = LayoutFailure & { readonly areaId: string | null };

export type AreasResult = AreasSuccess | AreasFailure;

/** The options one area is arranged with. */
export function areaOptions(area: LayoutAreaSpec, opts: LayoutOptions): LayoutOptions {
  const { rect } = area;
  const ownGap = area.gap !== undefined;
  return {
    ...opts,
    mode: area.mode ?? opts.mode,
    gap: area.gap ?? opts.gap,
    gapX: ownGap ? undefined : opts.gapX,
    gapY: ownGap ? undefined : opts.gapY,
    seed: area.seed ?? opts.seed,
    anchorY: area.anchorY ?? (opts.anchorY === undefined ? undefined : sx(clamp(opts.anchorY, rect.y, rect.y + rect.h))),
  };
}

/**
 * Whether something at `box`, kept `clearance` clear, reaches into `zone`. A piece placed in one area is an obstacle
 * for another area exactly when this holds with the larger of the two areas' gaps (`neighbours` in `distributeAreas`).
 */
export function reachesInto(box: Box, clearance: number, zone: Box): boolean {
  return overlapArea(grow(box, clearance), zone) > 0;
}

/**
 * Whether no two areas come within the larger of their gaps of each other (`reachesInto`, area against area). Then no
 * piece placed in one area is ever an obstacle for another, so each area's pool depends only on its own pieces, and
 * Shuffle can walk the combinations of the areas' layouts. When two do, an area's pool depends on where its neighbour's
 * pieces went, and a combination count would not be true. `gap` is each area's gap as the engine uses it (its own, else
 * the run's).
 */
export function areasIndependent(areas: readonly { readonly rect: Box; readonly gap: number }[]): boolean {
  return areas.every((a, i) => areas.every((b, j) => j <= i || !reachesInto(b.rect, Math.max(0, a.gap, b.gap), a.rect)));
}

const EMPTY: LayoutSuccess = { ok: true, placements: [], warnings: [] };

function success(
  items: readonly LayoutItem[],
  areas: readonly LayoutAreaSpec[],
  results: readonly LayoutSuccess[],
  owner: ReadonlyMap<string, number>,
): AreasSuccess {
  const at = new Map<string, Placement>();
  for (const r of results) for (const p of r.placements) at.set(p.id, p);
  const assignment: Record<string, string> = {};
  for (const it of items) assignment[it.id] = areas[owner.get(it.id)!]!.id;
  return {
    ok: true,
    placements: items.map((it) => at.get(it.id)!),
    assignment,
    areas: areas.map((area, a) => {
      const r = results[a]!;
      return {
        id: area.id,
        itemIds: items.filter((it) => owner.get(it.id) === a).map((it) => it.id),
        warnings: r.warnings,
        ...(r.variants === undefined ? {} : { variants: r.variants }),
      };
    }),
  };
}

/** Pieces that fit no area: how far the worst of them is from fitting its closest clear space. */
function noAreaFailure(items: readonly LayoutItem[], unfit: readonly Unit[], rooms: readonly Room[]): AreasFailure {
  const ids = new Set(unfit.flatMap((u) => u.items.map((it) => it.id)));
  let overflowW = 0;
  let overflowH = 0;
  for (const u of unfit) {
    const s = shortfall(rooms, u);
    overflowW = Math.max(overflowW, s.w);
    overflowH = Math.max(overflowH, s.h);
  }
  return {
    ok: false,
    reason: 'overflow',
    overflowW: sx(overflowW),
    overflowH: sx(overflowH),
    unplaced: items.filter((it) => ids.has(it.id)).map((it) => it.id),
    suggestion: { gapThatFits: null, zoneGrowth: null },
    areaId: null,
  };
}

export function distributeAreas(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  areas: readonly LayoutAreaSpec[],
  opts: LayoutOptions,
): AreasResult {
  return distributeAreasTraced(items, obstacles, areas, opts);
}

/** A repair move, as reported to `distributeAreasTraced`'s `onMove`. `kept` is false when it was undone. */
export interface RepairMove {
  readonly ids: readonly string[];
  readonly from: string;
  readonly to: string;
  readonly kept: boolean;
}

/** `distributeAreas`, telling `onMove` about every repair move it tries. For tests. */
export function distributeAreasTraced(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  areas: readonly LayoutAreaSpec[],
  opts: LayoutOptions,
  onMove: (move: RepairMove) => void = () => {},
): AreasResult {
  if (areas.length === 0) throw new RangeError('distributeAreas needs at least one area');
  if (new Set(areas.map((a) => a.id)).size !== areas.length) throw new RangeError('distributeAreas: area ids must be unique');
  const areaOpts = areas.map((area) => areaOptions(area, opts));

  if (areas.length === 1) {
    const r = items.length === 0 ? EMPTY : distribute(items, obstacles, areas[0]!.rect, areaOpts[0]!);
    if (!r.ok) return { ...r, areaId: areas[0]!.id };
    return success(items, areas, [r], new Map(items.map((it) => [it.id, 0])));
  }
  if (items.length === 0) return success(items, areas, areas.map(() => EMPTY), new Map());

  const blocks = keepOuts(obstacles);
  const rooms = areas.map((area) => roomOf(area.rect, blocks));
  const pairs = areaOpts.some((o) => o.mode === 'symmetric');
  const units = makeUnits(items, pairs, Math.max(0, opts.gap));
  const split = splitUnits(units, rooms);
  if (split.unfit.length > 0) return noAreaFailure(items, split.unfit, rooms);

  const byArea = split.byArea.map((us) => [...us]);
  const given = byArea.map((us) => us.reduce((s, u) => s + u.halo, 0));
  const gaps = areaOpts.map((o) => Math.max(0, o.gap));
  const results: (LayoutSuccess | null)[] = areas.map(() => null);
  const movedOut = new Map<Unit, Set<number>>();
  let movesLeft = REPAIR_MOVES_PER_AREA * areas.length;

  const inputIndex = new Map(items.map((it, i) => [it, i]));
  const itemsOf = (a: number): LayoutItem[] =>
    byArea[a]!.flatMap((u) => u.items).sort((p, q) => inputIndex.get(p)! - inputIndex.get(q)!);
  // Pieces already placed in other areas, as obstacles at the larger of the two gaps. Only those
  // whose keep-out reaches into this area can matter, so the rest are left out.
  const neighbours = (a: number): Obstacle[] => {
    const zone: Box = areas[a]!.rect;
    const out: Obstacle[] = [];
    results.forEach((r, b) => {
      if (r === null || b === a) return;
      const clearance = sx(Math.max(gaps[a]!, gaps[b]!));
      const size = new Map(itemsOf(b).map((it) => [it.id, it]));
      for (const p of r.placements) {
        const it = size.get(p.id)!;
        const box: Rect = { x: p.x, y: p.y, w: it.w, h: it.h };
        if (reachesInto(box, clearance, zone)) out.push({ id: p.id, rect: box, clearance, role: 'void' });
      }
    });
    return out;
  };
  const arrange = (a: number): LayoutResult => {
    const mine = itemsOf(a);
    if (mine.length === 0) return EMPTY;
    return distribute(mine, [...obstacles, ...neighbours(a)], areas[a]!.rect, areaOpts[a]!);
  };
  const move = (u: Unit, from: number, to: number): void => {
    byArea[from] = byArea[from]!.filter((v) => v !== u);
    byArea[to]!.push(u);
    given[from] = given[from]! - u.halo;
    given[to] = given[to]! + u.halo;
  };

  /** One repair move out of area `a`. False when none is possible or the budget is spent. */
  const repair = (a: number): boolean => {
    // Smallest piece first; between equals, the one given last.
    const candidates = [...byArea[a]!].sort((p, q) => p.w * p.h - q.w * q.h || q.index - p.index);
    for (const u of candidates) {
      const banned = movedOut.get(u);
      const receivers = areas
        .map((_, b) => b)
        .filter((b) => b !== a && !banned?.has(b) && holds(rooms[b]!, u))
        .sort((p, q) => rooms[q]!.capacity - given[q]! - (rooms[p]!.capacity - given[p]!) || p - q);
      for (const b of receivers) {
        if (movesLeft === 0) return false;
        movesLeft--;
        move(u, a, b);
        const report = (kept: boolean): void =>
          onMove({ ids: u.items.map((it) => it.id), from: areas[a]!.id, to: areas[b]!.id, kept });
        if (results[b] !== null) {
          const again = arrange(b);
          if (!again.ok) {
            move(u, b, a);
            report(false);
            continue;
          }
          results[b] = again;
        }
        report(true);
        movedOut.set(u, (banned ?? new Set()).add(a));
        return true;
      }
    }
    return false;
  };

  const order = areas.map((_, a) => a).sort((p, q) => rooms[q]!.capacity - rooms[p]!.capacity || p - q);
  for (const a of order) {
    let r = arrange(a);
    while (!r.ok) {
      if (!repair(a)) return { ...r, areaId: areas[a]!.id };
      r = arrange(a);
    }
    results[a] = r;
  }

  const owner = new Map<string, number>();
  byArea.forEach((us, a) => us.forEach((u) => u.items.forEach((it) => owner.set(it.id, a))));
  return success(items, areas, results as LayoutSuccess[], owner);
}
