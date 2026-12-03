/**
 * `fill`: the fill engine's one entry. Checks the request, gives each owned frame a space, builds each
 * space's pool and takes one entry of each, so Shuffle walks the pools with `variants {index, count}`.
 *
 * Pools are independent of each other: a space that comes within the gap of an earlier one treats that
 * earlier space's whole rectangle as an obstacle kept the gap away. (Taking the earlier space's chosen
 * frames instead would make a later pool depend on the index, and the index on every pool's size.) The
 * item cap and the budget carry over in space order: a chosen entry over what is left is rebuilt from a
 * pool generated under what is left.
 */
import { sx } from '@salon/geometry';
import { holds, keepOuts, roomOf } from '../areas/room';
import { clearRegions } from '../regions';
import { separation } from '../salon/box';
import { variantIndex } from '../salon/layout';
import type { Obstacle } from '../types';
import { coveredArea, mosaicCandidates, type CapNote, type Caps } from './mosaic';
import { rankPool, type FillCandidate } from './pool';
import { assignSpaces, checkFillRequest } from './request';
import type { FillAddition, FillFailure, FillFrame, FillRequest, FillResult, FillSpace, FillSpaceSummary, FillSuccess, MenuSize } from './types';
import { validateFill } from './validate';

/** Whether any menu size, either way up where it may turn, fits a clear rectangle of the space. */
function takesASize(space: FillSpace, obstacles: readonly Obstacle[], menu: readonly MenuSize[]): boolean {
  const room = roomOf(space.rect, keepOuts(obstacles));
  return menu.some((m) => holds(room, m) || (m.turnable && holds(room, { w: m.h, h: m.w })));
}

function nothingFits(req: FillRequest): FillFailure {
  let largest = { w: 0, h: 0 };
  for (const s of req.spaces) {
    const first = clearRegions(s.rect, req.obstacles)[0];
    if (first !== undefined && first.w * first.h > largest.w * largest.h) largest = { w: first.w, h: first.h };
  }
  let smallest = req.menu[0]!;
  for (const m of req.menu) if (m.w * m.h < smallest.w * smallest.h) smallest = m;
  return { ok: false, reason: 'nothing-fits', largestClear: { w: sx(largest.w), h: sx(largest.h) }, smallestSize: { w: smallest.w, h: smallest.h } };
}

interface SpaceRun {
  readonly space: FillSpace;
  readonly frames: readonly FillFrame[];
  readonly obstacles: readonly Obstacle[];
  readonly capacity: number;
  /** Null for a space that contributes nothing. */
  readonly pool: readonly FillCandidate[] | null;
  readonly limitedBy: readonly CapNote[];
}

export function fill(req: FillRequest): FillResult {
  const refused = checkFillRequest(req);
  if (refused !== null) return refused;
  const assigned = assignSpaces(req);
  if ('ok' in assigned) return assigned;
  if (req.options.style === 'salon') throw new Error('Dense salon is not built yet');

  const { gap, budgetCents, maxAdditions } = req.options;
  const full: Caps = { budgetLeft: budgetCents, itemsLeft: maxAdditions };
  const runs: SpaceRun[] = [];
  for (const [i, space] of req.spaces.entries()) {
    const frames = assigned.bySpace[space.id]!;
    const near = req.spaces.slice(0, i).filter((e) => separation(e.rect, space.rect) < gap);
    const obstacles: Obstacle[] = [...req.obstacles, ...near.map((e) => ({ id: `space:${e.id}`, rect: e.rect, clearance: gap, role: 'void' as const }))];
    const capacity = roomOf(space.rect, keepOuts(obstacles)).capacity;
    if (frames.length === 0 && !takesASize(space, obstacles, req.menu)) {
      runs.push({ space, frames, obstacles, capacity, pool: null, limitedBy: [] });
      continue;
    }
    const made = mosaicCandidates(space, frames, req, obstacles, full);
    if (made.unplaced !== undefined) return { ok: false, reason: 'no-room-for-frame', spaceId: space.id, frameId: made.unplaced };
    const pool = rankPool(made.candidates);
    runs.push({ space, frames, obstacles, capacity, pool: pool.length > 0 ? pool : null, limitedBy: made.limitedBy });
  }
  if (runs.every((r) => r.pool === null)) return nothingFits(req);

  const count = Math.max(...runs.map((r) => r.pool?.length ?? 1));
  const index = variantIndex(req.options.seed, count);
  let budgetLeft = budgetCents;
  let itemsLeft = maxAdditions;
  const notes = new Set<CapNote>();
  const placements: FillSuccess['placements'] = [];
  const additions: FillAddition[] = [];
  const spaces: FillSpaceSummary[] = [];
  let costCents = 0;
  let unpriced = 0;
  for (const run of runs) {
    if (run.pool === null) {
      spaces.push({ id: run.space.id, variants: { index: 0, count: 1 }, coverage: 0, mustUse: [] });
      continue;
    }
    let pool = run.pool;
    let pick = pool[index % pool.length]!;
    for (const n of run.limitedBy) notes.add(n);
    if (pick.additions.length > itemsLeft || (budgetLeft !== null && pick.costCents > budgetLeft)) {
      const made = mosaicCandidates(run.space, run.frames, req, run.obstacles, { budgetLeft, itemsLeft });
      for (const n of made.limitedBy) notes.add(n);
      pool = rankPool(made.candidates);
      pick = pool[index % pool.length]!;
    }
    placements.push(...pick.placements);
    pick.additions.forEach((a, k) => additions.push({ ...a, id: `add-${run.space.id}-${k}`, spaceId: run.space.id }));
    costCents += pick.costCents;
    unpriced += pick.unpriced;
    itemsLeft -= pick.additions.length;
    if (budgetLeft !== null) budgetLeft -= pick.costCents;
    spaces.push({
      id: run.space.id,
      variants: { index: index % pool.length, count: pool.length },
      coverage: run.capacity > 0 ? coveredArea(pick) / run.capacity : 0,
      mustUse: run.frames.map((f) => f.id),
    });
  }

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
