/**
 * The example room as the Salon quality harness runs it: the app's default room with its two layout
 * areas ("between-doors" and "right-of-door") and the locked TV, arranged in Salon, with a mix of
 * frames from the onboarding picker.
 *
 * The harness does what `distributeAreas` does for a whole-wall run (areas/distributeAreas.ts) up to
 * the pool: the same split of pieces over the areas (areas/split.ts), the same options per area
 * (`areaOptions`), the same environment, plan and pool (`makeEnv`, `choosePlan`, `buildPool`). What it
 * leaves out, on purpose:
 *
 *  - Neighbour obstacles. `distributeAreas` hands each area the pieces already placed in the other
 *    areas as obstacles, but only those whose keep-out reaches into it. The two areas here are 42"
 *    apart and a keep-out is 2" deep, so none ever does (the test asserts the distance, and that the
 *    pools equal `distributeAreas`' own for the fixed mixes).
 *  - Repair is not re-done: when an area cannot be arranged, `distributeAreas` moves a piece to the other
 *    area. The harness then asks `distributeAreas` for the assignment (`exampleRuns`).
 *
 * `fixtures.ts` has `defaultRoomAreas`; apps/web/src/doc/exampleRoomFixture.test.ts pins it to the request
 * the app builds, so what the harness measures is what a person gets.
 *
 * The frames are handed over in size order (ids f01, f02, ... smallest first). The app sorts a
 * whole-wall Salon run by id, and its ids are random, so the real order is an arbitrary one: this is
 * one such order, fixed. Salon's output depends on input order until the engine sorts its input
 * (planned in the Salon quality plan), so the numbers here are one sample of the app's range, not its mean.
 *
 * Lengths are sixteenths of an inch; y is up from the floor.
 */
import { sx } from '@salon/geometry';
import {
  areaOptions,
  createRng,
  defaultRoomAreas,
  distributeAreas,
  type LayoutAreaSpec,
  type LayoutItem,
  type LayoutOptions,
  type Obstacle,
  type Placement,
} from '../src';
import { makeUnits, splitUnits } from '../src/areas/split';
import { keepOuts, roomOf } from '../src/areas/room';
import { clamp } from '../src/salon/box';
import { choosePlan, isShortCenter, makeEnv, type Env, type Fixture, type Plan } from '../src/salon/plan';
import { canonicalOrder } from '../src/salon/layout';
import { buildPool, type Pool } from '../src/salon/pool';

const IN = 16;

export type Mix = Readonly<Record<string, number>>;

/** The sizes of the onboarding frame picker, smallest to largest, as 'WxH' inches (portrait). */
export const FRAME_SIZES: readonly string[] = ['5x7', '8x10', '11x14', '12x12', '12x16', '16x20', '18x24', '20x24', '24x30', '24x36'];

/** Hand-picked mixes, smallest to largest like a person filling the picker. */
const FIXED: Readonly<Record<12 | 18 | 24, Mix>> = {
  12: { '5x7': 2, '8x10': 2, '11x14': 2, '12x12': 1, '12x16': 1, '16x20': 2, '18x24': 1, '24x36': 1 },
  18: { '5x7': 3, '8x10': 3, '11x14': 3, '12x12': 2, '12x16': 2, '16x20': 2, '18x24': 1, '20x24': 1, '24x30': 1 },
  24: { '5x7': 3, '8x10': 4, '11x14': 3, '12x12': 3, '12x16': 3, '16x20': 3, '18x24': 2, '20x24': 1, '24x30': 1, '24x36': 1 },
};

/** A random mix of `n` frames, biased toward small and medium frames as real walls are. */
export function randomMix(n: number, seed: number): Mix {
  const rng = createRng(seed);
  const mix: Record<string, number> = {};
  const weights = [3, 4, 3, 2, 2, 2, 1.5, 1, 1, 0.6];
  const total = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    let r = rng.next() * total;
    let k = 0;
    while (r > weights[k]!) r -= weights[k++]!;
    const size = FRAME_SIZES[k]!;
    mix[size] = (mix[size] ?? 0) + 1;
  }
  return mix;
}

/** Per frame count: the fixed mix, then three random ones (seeds 1000 n + r). */
export const EXAMPLE_MIXES: Readonly<Record<12 | 18 | 24, readonly Mix[]>> = {
  12: [FIXED[12], ...[0, 1, 2].map((r) => randomMix(12, 1000 * 12 + r))],
  18: [FIXED[18], ...[0, 1, 2].map((r) => randomMix(18, 1000 * 18 + r))],
  24: [FIXED[24], ...[0, 1, 2].map((r) => randomMix(24, 1000 * 24 + r))],
};

/** The frames of a mix, ids 'f01'... in `FRAME_SIZES` order. */
export function exampleItems(mix: Mix): LayoutItem[] {
  for (const size of Object.keys(mix)) if (!FRAME_SIZES.includes(size)) throw new RangeError(`unknown frame size ${size}`);
  const items: LayoutItem[] = [];
  for (const size of FRAME_SIZES) {
    const [w, h] = size.split('x').map(Number) as [number, number];
    for (let i = 0; i < (mix[size] ?? 0); i++) {
      items.push({ id: `f${String(items.length + 1).padStart(2, '0')}`, w: sx(w * IN), h: sx(h * IN) });
    }
  }
  return items;
}

/** The whole-wall request's options, as `buildLayoutRequest` makes them: Salon, 2" gap, centreline 58", 1/8" grid. */
export const EXAMPLE_OPTS: LayoutOptions = {
  mode: 'salon',
  gap: sx(2 * IN),
  anchorY: defaultRoomAreas.anchorY,
  seed: 0,
  quantum: sx(2),
};

/** The areas as the app's `areaRuns` hands them to the engine. */
export const EXAMPLE_SPECS: readonly LayoutAreaSpec[] = defaultRoomAreas.areas.map((a) => ({
  id: a.id,
  rect: a.rect,
  mode: 'salon' as const,
  seed: 0,
  anchorY: sx(clamp(defaultRoomAreas.anchorY, a.rect.y, a.rect.y + a.rect.h)),
}));

export const EXAMPLE_OBSTACLES: readonly Obstacle[] = defaultRoomAreas.obstacles;

/** One area of the example room, arranged as far as the pool. */
export interface AreaRun {
  readonly id: string;
  readonly env: Env;
  readonly plan: Plan;
  /** The pieces the split gave the area, in input order. */
  readonly items: LayoutItem[];
  readonly pool: Pool;
  /** The staying object the area's cluster is composed with: a piece, or a short centerpiece such as a TV. Never a door. */
  readonly focal: Fixture | null;
}

/** The app cannot arrange these pieces on the example room (arranging is all-or-nothing): the user would see a failure. */
export class ArrangeFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArrangeFailure';
  }
}

/** The area of each piece: the split `distributeAreas` starts from, before any repair. */
function firstSplit(items: readonly LayoutItem[]): Map<string, string> {
  const rooms = EXAMPLE_SPECS.map((area) => roomOf(area.rect, keepOuts(EXAMPLE_OBSTACLES)));
  const split = splitUnits(makeUnits(items, false, Math.max(0, EXAMPLE_OPTS.gap)), rooms);
  if (split.unfit.length > 0) throw new ArrangeFailure(`example room: ${split.unfit.length} piece(s) fit no area`);
  const owner = new Map<string, string>();
  split.byArea.forEach((units, a) => units.forEach((u) => u.items.forEach((it) => owner.set(it.id, EXAMPLE_SPECS[a]!.id))));
  return owner;
}

/** Each area's environment, plan and pool for the pieces `owner` gives it, or null when an area has no layout. */
function runsOf(items: readonly LayoutItem[], owner: ReadonlyMap<string, string>): AreaRun[] | null {
  const runs: AreaRun[] = [];
  for (const spec of EXAMPLE_SPECS) {
    const mine = items.filter((it) => owner.get(it.id) === spec.id);
    if (mine.length === 0) continue;
    const env = makeEnv(EXAMPLE_OBSTACLES, spec.rect, areaOptions(spec, EXAMPLE_OPTS));
    // As `layoutSalon` runs them: in canonical order, so the pool is the same whatever order the app hands the pieces over in.
    const ordered = canonicalOrder(mine);
    const plan = choosePlan(env, ordered);
    const pool = buildPool(env, plan, ordered);
    if (pool.layouts.length === 0) return null;
    const c = plan.center;
    const focal = c !== null && (c.piece === true || isShortCenter(env, c, ordered)) ? c : null;
    runs.push({ id: spec.id, env, plan, items: mine, pool, focal });
  }
  return runs;
}

/** Whether the split `distributeAreas` starts from leaves an area with no layout, so the app repairs by moving a piece. */
export function repairNeeded(items: readonly LayoutItem[]): boolean {
  return runsOf(items, firstSplit(items)) === null;
}

/**
 * Every area that gets pieces, in area order: split like `distributeAreas`, then each area's pool as
 * `distribute` builds it. When an area has no layout for what the split gave it, `distributeAreas` repairs by moving
 * a piece to the other area; the harness then takes the assignment from a real `distributeAreas` call (slower, but
 * exact). Throws `ArrangeFailure` when that fails too, as the app would.
 */
export function exampleRuns(items: readonly LayoutItem[]): AreaRun[] {
  const first = runsOf(items, firstSplit(items));
  if (first !== null) return first;
  const real = distributeAreas(items, EXAMPLE_OBSTACLES, EXAMPLE_SPECS, EXAMPLE_OPTS);
  if (!real.ok) throw new ArrangeFailure(`example room: distributeAreas fails (${real.reason} in ${real.areaId})`);
  const repaired = runsOf(items, new Map(Object.entries(real.assignment)));
  if (repaired === null) throw new ArrangeFailure('example room: an area has no layout after repair');
  return repaired;
}

/**
 * The pieces as the app hands them to the engine on a run that is not a whole-wall run over areas
 * (a single zone, one area, a selection): reading order of where they hang now. Mirrors
 * `readingOrder` in apps/web/src/doc/toLayoutRequest.ts: top to bottom by centre, a piece whose
 * centre is within the height of a row's first piece is in that row, rows left to right, ties by id.
 */
export function readingOrderOf(items: readonly LayoutItem[], placements: readonly Placement[]): LayoutItem[] {
  const at = new Map(placements.map((p) => [p.id, p]));
  interface Piece {
    readonly item: LayoutItem;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }
  const pieces: Piece[] = items.map((item) => {
    const p = at.get(item.id);
    if (p === undefined) throw new RangeError(`no placement for ${item.id}`);
    return { item, x: p.x, y: p.y, w: item.w, h: item.h };
  });
  const byId = (a: Piece, b: Piece): number => (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0);
  // Doubled coordinates, so centres stay whole numbers.
  const cx2 = (p: Piece): number => 2 * p.x + p.w;
  const cy2 = (p: Piece): number => 2 * p.y + p.h;
  const left = [...pieces].sort((a, b) => cy2(b) - cy2(a) || cx2(a) - cx2(b) || byId(a, b));
  const out: Piece[] = [];
  while (left.length > 0) {
    const head = left[0]!;
    const bottom2 = 2 * head.y;
    const row = left.filter((p) => cy2(p) >= bottom2);
    out.push(...row.sort((a, b) => cx2(a) - cx2(b) || cy2(b) - cy2(a) || byId(a, b)));
    for (const p of row) left.splice(left.indexOf(p), 1);
  }
  return out.map((p) => p.item);
}
