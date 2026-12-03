/** Shared builders for the Salon tests. Lengths are whole sixteenths unless a name says inches. */
import { rect, sx, type Rect } from '@salon/geometry';
import type { LayoutFixture, LayoutItem, LayoutOptions, Obstacle, Placement } from '../src';
import { pieceOf, type Piece } from '../src/salon/blocks';
import { createBoard, place, type Board } from '../src/salon/board';
import { separation, type Box } from '../src/salon/box';
import { canonicalOrder } from '../src/salon/layout';
import { choosePlan, makeEnv, type Env, type Plan } from '../src/salon/plan';
import type { Variant } from '../src/salon/variants';

export const IN = 16;
export const GAP = sx(2 * IN);
export const ANCHOR_Y = sx(57 * IN);

export const salonOpts = (seed = 0, extra: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'salon',
  gap: GAP,
  anchorY: ANCHOR_Y,
  seed,
  ...extra,
});

export const item = (id: string, w: number, h: number): LayoutItem => ({ id, w: sx(w), h: sx(h) });
export const obstacle = (id: string, r: Rect, clearance = 0): Obstacle => ({ id, rect: r, clearance: sx(clearance) });
/** An empty stretch of wall to keep clear: an obstacle with the 'void' role. */
export const voidArea = (id: string, r: Rect, clearance = 0): Obstacle => ({ ...obstacle(id, r, clearance), role: 'void' });
/** A gallery piece that stays where it is: an obstacle with the 'piece' role. */
export const piece = (id: string, r: Rect, clearance = 0): Obstacle => ({ ...obstacle(id, r, clearance), role: 'piece' });
/** The obstacles without their roles: the same wall as Salon saw it before roles were read. */
export const withoutRoles = (obstacles: readonly Obstacle[]): Obstacle[] => obstacles.map((o) => ({ id: o.id, rect: o.rect, clearance: o.clearance }));

/** A 100" x 100" zone at the origin: round numbers for hand-checked cases. */
export const SQUARE = rect(0, 0, 100 * IN, 100 * IN);

/** The wall for a unit test. Options are plain sixteenths; the gap defaults to 2". */
export function envOf(
  obstacles: readonly Obstacle[] = [],
  zone: Rect = SQUARE,
  opts: { gap?: number; quantum?: number; anchorY?: number } = {},
): Env {
  return makeEnv(obstacles, zone, {
    gap: sx(opts.gap ?? GAP),
    ...(opts.quantum === undefined ? {} : { quantum: sx(opts.quantum) }),
    ...(opts.anchorY === undefined ? {} : { anchorY: sx(opts.anchorY) }),
  });
}

export function planOf(fixture: LayoutFixture): { env: Env; plan: Plan } {
  const env = makeEnv(fixture.obstacles, fixture.zone, salonOpts());
  return { env, plan: choosePlan(env, canonicalOrder(fixture.items)) };
}

/** A variant with one target box and nothing fancy. */
export function variantOf(pieces: readonly Piece[], target: Box, extra: Partial<Variant> = {}): Variant {
  return { order: pieces, targets: [target], norm: 2, bottomLeft: false, edge: -1, lift: 0, swing: 0, ...extra };
}

/** A board on `env` (region plan unless `plan` is given) with pieces already placed at the given spots. */
export function boardWith(
  env: Env,
  boxes: ReadonlyArray<readonly [x: number, y: number, w: number, h: number]>,
  opts: { target?: Box; plan?: Plan; variant?: Partial<Variant>; budget?: number } = {},
): Board {
  const items = boxes.map(([, , w, h], i) => item(`p${i}`, w, h));
  const pieces = items.map(pieceOf);
  const plan = opts.plan ?? choosePlan(env, items.length > 0 ? items : [item('none', 16, 16)]);
  const board = createBoard(env, plan, variantOf(pieces, opts.target ?? env.zone, opts.variant), opts.budget ?? 1e9);
  boxes.forEach(([x, y], i) => place(board, pieces[i]!, x, y));
  return board;
}

export interface Frame extends Box {
  readonly id: string;
}

/** The placed frames as rectangles. */
export function framesOf(items: readonly LayoutItem[], placements: readonly Placement[]): Frame[] {
  const size = new Map(items.map((it) => [it.id, it]));
  return placements.map((p) => ({ id: p.id, x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h }));
}

/** Share of frames whose nearest other frame is at exactly `gap`. */
export function nearestAtGap(frames: readonly Box[], gap: number): number {
  let exact = 0;
  for (const a of frames) {
    let near = Infinity;
    for (const b of frames) if (a !== b) near = Math.min(near, separation(a, b));
    if (near === gap) exact++;
  }
  return exact / frames.length;
}

export const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
