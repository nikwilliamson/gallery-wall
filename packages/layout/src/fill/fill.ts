/**
 * `fill`: the fill engine's one entry. Checks the request, gives each owned frame a space, builds each
 * space's pool and takes one entry of each, so Shuffle walks the pools with `variants {index, count}`.
 *
 * Pools are independent of each other: a space that comes within the gap of an earlier one treats that
 * earlier space's whole rectangle as an obstacle kept the gap away. (Taking the earlier space's chosen
 * frames instead would make a later pool depend on the index, and the index on every pool's size.)
 *
 * The item cap and the budget are shared before anything is trimmed: each space that can take frames gets a
 * share of both in proportion to its capacity (whole items and cents, the remainders to the larger spaces),
 * and what a space leaves of its share is offered to the next one in order. A space's mosaics are made once;
 * when a carried-over share changes its caps, the same mosaics are trimmed again, not regenerated.
 *
 * The floor line (`floorY`): each space is cut at it before it is tiled, so no addition hangs lower, and its
 * coverage is measured against what is left; a space wholly below it takes nothing. An owned frame whose home
 * reaches below the line keeps its home when that spot is valid, and the tiling goes round it; the other owned
 * frames are tiled above the line.
 */
import { rect, sx } from '@salon/geometry';
import { coveredArea, holds, keepOuts, roomOf } from '../areas/room';
import { clearRegions } from '../regions';
import { separation, top } from '../salon/box';
import { variantIndex } from '../salon/layout';
import type { Obstacle, Placement } from '../types';
import { validatePlacements } from '../validate';
import { looseLayouts } from './loose';
import { mosaicLayouts, mosaicPool, type CapNote, type Caps, type MosaicLayouts } from './mosaic';
import { rankPool, type FillCandidate } from './pool';
import { assignSpaces, checkFillRequest } from './request';
import type { FillAddition, FillFailure, FillFrame, FillRequest, FillResult, FillSpace, FillSpaceSummary, FillSuccess, MenuSize } from './types';
import { validateFill } from './validate';

/** Whether any menu size, either way up where it may turn, fits a clear rectangle of the space. */
function takesASize(space: FillSpace, obstacles: readonly Obstacle[], menu: readonly MenuSize[]): boolean {
  const room = roomOf(space.rect, keepOuts(obstacles));
  return menu.some((m) => holds(room, m) || (m.turnable && holds(room, { w: m.h, h: m.w })));
}

/** The part of `space` at or above the floor line; null when none of it is. */
function aboveFloor(space: FillSpace, floorY: number | undefined): FillSpace | null {
  if (floorY === undefined || space.rect.y >= floorY) return space;
  const t = top(space.rect);
  return t <= floorY ? null : { id: space.id, rect: rect(space.rect.x, floorY, space.rect.w, t - floorY) };
}

function nothingFits(req: FillRequest, spaces: readonly FillSpace[]): FillFailure {
  let largest = { w: 0, h: 0 };
  for (const s of spaces) {
    const first = clearRegions(s.rect, req.obstacles)[0];
    if (first !== undefined && first.w * first.h > largest.w * largest.h) largest = { w: first.w, h: first.h };
  }
  let smallest = req.menu[0]!;
  for (const m of req.menu) if (m.w * m.h < smallest.w * smallest.h) smallest = m;
  return { ok: false, reason: 'nothing-fits', largestClear: { w: sx(largest.w), h: sx(largest.h) }, smallestSize: { w: smallest.w, h: smallest.h } };
}

/**
 * The owned frames of one space that keep their homes: under a floor line, those whose home reaches below it,
 * taken in order while the homes stay valid together (inside the space, clear of the obstacles, a gap apart).
 */
function pinnedFrames(req: FillRequest, space: FillSpace, frames: readonly FillFrame[], obstacles: readonly Obstacle[]): FillFrame[] {
  const { floorY, gap } = req.options;
  const q = req.options.quantum ?? 2;
  if (floorY === undefined) return [];
  const pinned: FillFrame[] = [];
  for (const f of frames) {
    if (f.home.y >= floorY || f.home.x % q !== 0 || f.home.y % q !== 0) continue;
    const next = [...pinned, f];
    const placements = next.map((g) => ({ id: g.id, x: g.home.x, y: g.home.y }));
    if (validatePlacements(next, placements, obstacles, space.rect, gap).length === 0) pinned.push(f);
  }
  return pinned;
}

/**
 * `total` split in proportion to `weights`, in whole units: each its floor, then one more to each in turn from
 * the largest weight (of equals, the earlier) until the total is reached. All to the first when no weight is positive.
 */
function shareOut(total: number, weights: readonly number[]): number[] {
  const whole = weights.reduce((a, w) => a + w, 0);
  if (whole <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const out = weights.map((w) => Math.floor((total * w) / whole));
  let rest = total - out.reduce((a, v) => a + v, 0);
  const order = weights.map((w, i) => ({ w, i })).sort((a, b) => b.w - a.w || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) out[order[k]!.i]!++;
  return out;
}

interface SpaceRun {
  /** Cut at the floor line. */
  readonly space: FillSpace;
  /** The owned frames the tiling places. */
  readonly frames: readonly FillFrame[];
  /** The owned frames that keep their homes. */
  readonly pinned: readonly FillFrame[];
  readonly capacity: number;
  /** Null for a space that contributes nothing. */
  readonly layouts: MosaicLayouts | null;
}

export function fill(req: FillRequest): FillResult {
  const refused = checkFillRequest(req);
  if (refused !== null) return refused;
  const assigned = assignSpaces(req);
  if ('ok' in assigned) return assigned;
  if (req.options.style === 'salon') throw new Error('Dense salon is not built yet');

  const { gap, budgetCents, maxAdditions, floorY } = req.options;
  const look = req.options.look ?? 'grid';
  const runs: SpaceRun[] = [];
  const cut: FillSpace[] = [];
  for (const [i, whole] of req.spaces.entries()) {
    const owned = assigned.bySpace[whole.id]!;
    const near = req.spaces.slice(0, i).filter((e) => separation(e.rect, whole.rect) < gap);
    const around: Obstacle[] = [...req.obstacles, ...near.map((e) => ({ id: `space:${e.id}`, rect: e.rect, clearance: gap, role: 'void' as const }))];
    const pinned = pinnedFrames(req, whole, owned, around);
    const frames = owned.filter((f) => !pinned.includes(f));
    const obstacles: Obstacle[] = [...around, ...pinned.map((f) => ({ id: `owned:${f.id}`, rect: f.home, clearance: gap, role: 'piece' as const }))];
    const space = aboveFloor(whole, floorY);
    if (space === null) {
      if (frames.length > 0) return { ok: false, reason: 'no-room-for-frame', spaceId: whole.id, frameId: frames[0]!.id };
      runs.push({ space: whole, frames, pinned, capacity: 0, layouts: null });
      continue;
    }
    cut.push(space);
    const capacity = roomOf(space.rect, keepOuts(around)).capacity;
    if (frames.length === 0 && !takesASize(space, obstacles, req.menu)) {
      runs.push({ space, frames, pinned, capacity, layouts: null });
      continue;
    }
    const made = look === 'grid' ? mosaicLayouts(space, frames, req, obstacles) : looseLayouts(space, frames, req, obstacles, look);
    if ('unplaced' in made) return { ok: false, reason: 'no-room-for-frame', spaceId: space.id, frameId: made.unplaced };
    if (made.rows.length === 0 && frames.length > 0) return { ok: false, reason: 'no-room-for-frame', spaceId: space.id, frameId: frames[0]!.id };
    runs.push({ space, frames, pinned, capacity, layouts: made.rows.length > 0 ? made : null });
  }
  if (runs.every((r) => r.layouts === null)) return nothingFits(req, cut);

  // Each space's share of the cap and the budget, by capacity, among the spaces that can take frames.
  const weights = runs.map((r) => (r.layouts === null ? 0 : r.capacity));
  const items = shareOut(maxAdditions, weights);
  const cents = budgetCents === null ? null : shareOut(budgetCents, weights);
  const pools = runs.map((r, k): readonly FillCandidate[] | null => {
    if (r.layouts === null) return null;
    const pool = rankPool(mosaicPool(r.layouts, { itemsLeft: items[k]!, budgetLeft: cents === null ? null : cents[k]! }));
    return pool.length > 0 ? pool : null;
  });

  const count = Math.max(...pools.map((p) => p?.length ?? 1));
  const index = variantIndex(req.options.seed, count);
  let itemsOver = 0;
  let centsOver = 0;
  const notes = new Set<CapNote>();
  const placements: Placement[] = [];
  const additions: FillAddition[] = [];
  const spaces: FillSpaceSummary[] = [];
  let costCents = 0;
  let unpriced = 0;
  runs.forEach((run, k) => {
    placements.push(...run.pinned.map((f) => ({ id: f.id, x: f.home.x, y: f.home.y })));
    const mustUse = [...run.pinned, ...run.frames].map((f) => f.id);
    let pool = pools[k] ?? null;
    if (run.layouts === null || pool === null) {
      const covered = coveredArea(run.space.rect, run.pinned.map((f) => f.home));
      spaces.push({ id: run.space.id, variants: { index: 0, count: 1 }, coverage: run.capacity > 0 ? covered / run.capacity : 0, mustUse });
      return;
    }
    // This space's share, plus what the spaces before it left of theirs.
    const caps: Caps = { itemsLeft: items[k]! + itemsOver, budgetLeft: cents === null ? null : cents[k]! + centsOver };
    if (itemsOver > 0 || centsOver > 0) pool = rankPool(mosaicPool(run.layouts, caps));
    const pick = pool[index % pool.length]!;
    for (const n of pick.limitedBy) notes.add(n);
    placements.push(...pick.placements);
    pick.additions.forEach((a, j) => additions.push({ ...a, id: `add-${run.space.id}-${j}`, spaceId: run.space.id }));
    costCents += pick.costCents;
    unpriced += pick.unpriced;
    itemsOver = caps.itemsLeft - pick.additions.length;
    centsOver = caps.budgetLeft === null ? 0 : caps.budgetLeft - pick.costCents;
    const covered = coveredArea(run.space.rect, [...pick.frames, ...run.pinned.map((f) => f.home)]);
    spaces.push({
      id: run.space.id,
      variants: { index: index % pool.length, count: pool.length },
      coverage: run.capacity > 0 ? covered / run.capacity : 0,
      mustUse,
    });
  });

  const result: FillSuccess = {
    ok: true,
    placements,
    additions,
    costCents,
    unpriced,
    variants: { index, count },
    spaces,
    limitedBy: (['items', 'budget'] as const).filter((n) => notes.has(n)),
  };
  const violations = validateFill(req, result);
  if (violations.length > 0) throw new Error(`fill produced an invalid result: ${JSON.stringify(violations.slice(0, 3))}`);
  return result;
}
