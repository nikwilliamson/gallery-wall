/**
 * The fill harness: fixture walls and the requests built from them. Lengths are sixteenths of an inch; the gap is
 * 2" (32), the centreline 58" (928), the floor line 24" (384) unless a run asks for none. `runFill` is `fill` plus the clock and the independent validity check, so a
 * test, the table and the pictures all run the same way.
 */
import { rect, sx } from '@salon/geometry';
import { defaultRoomAreas, fill, FILL_ADDITIONS_DEFAULT, FILL_FLOOR_DEFAULT, validateFill, type FillFrame, type FillRequest, type FillResult, type FillSpace, type FillStyle, type FillViolation, type MenuSize, type Obstacle, type SizePreference } from '../src';

declare const performance: { now(): number };

export interface FillWall {
  readonly name: string;
  readonly spaces: readonly FillSpace[];
  readonly obstacles: readonly Obstacle[];
  readonly mustUse: readonly FillFrame[];
}

const blankSpace: FillSpace = { id: 'wall', rect: rect(48, 80, 2208, 1280) }; // 138" x 80"

/** An owned frame `w` x `h` hanging with its left/bottom corner at (x, y). */
const owned = (id: string, w: number, h: number, x: number, y: number): FillFrame => ({ id, w: sx(w), h: sx(h), home: rect(x, y, w, h) });

const kept = (id: string, w: number, h: number, x: number, y: number): Obstacle => ({ id, rect: rect(x, y, w, h), clearance: sx(32), role: 'piece' });

export const FILL_WALLS: readonly FillWall[] = [
  // The whole wall as Fill the wall sends it: the default room's layout area (inside the 3" edge margin and the baseboard), not its layout areas.
  { name: 'example-room', spaces: [{ id: 'wall', rect: rect(48, 144, 4384, 1392) }], obstacles: defaultRoomAreas.obstacles, mustUse: [] },
  { name: 'blank', spaces: [blankSpace], obstacles: [], mustUse: [] },
  { name: 'sofa', spaces: [blankSpace], obstacles: [{ id: 'sofa', rect: rect(480, 80, 1344, 544), clearance: sx(0), role: 'void' }], mustUse: [] },
  { name: 'window', spaces: [blankSpace], obstacles: [{ id: 'window', rect: rect(816, 480, 576, 768), clearance: sx(32) }], mustUse: [] },
  { name: 'narrow', spaces: [{ id: 'wall', rect: rect(48, 80, 768, 1280) }], obstacles: [], mustUse: [] },
  // o1 hangs in the middle of the wall, o2 toward its left.
  { name: 'owned', spaces: [blankSpace], obstacles: [], mustUse: [owned('o1', 256, 320, 1024, 560), owned('o2', 176, 224, 160, 608)] },
  // Three pieces that stay, in a cluster on the centre.
  { name: 'kept', spaces: [blankSpace], obstacles: [kept('k1', 384, 480, 960, 640), kept('k2', 256, 320, 720, 800), kept('k3', 256, 320, 1376, 800)], mustUse: [] },
];

/**
 * The request for `wall`: a 2" gap, the centreline at 58", no budget. `limits` 'none' (the default) is what the app
 * sends by default: floor to ceiling with up to 500 additions; 'held' is the setup step's "Above 24"" and "40": the
 * floor line FILL_FLOOR_DEFAULT and at most FILL_ADDITIONS_DEFAULT additions.
 */
export function fillRequestFor(wall: FillWall, style: FillStyle, pref: SizePreference, menu: readonly MenuSize[], seed = 0, limits: 'held' | 'none' = 'none'): FillRequest {
  const bounds = limits === 'held' ? { maxAdditions: FILL_ADDITIONS_DEFAULT, floorY: FILL_FLOOR_DEFAULT } : { maxAdditions: 500 };
  return {
    spaces: wall.spaces,
    obstacles: wall.obstacles,
    mustUse: wall.mustUse,
    menu,
    options: { style, sizePreference: pref, gap: sx(32), anchorY: sx(928), seed, budgetCents: null, ...bounds },
  };
}

export interface FillRun {
  readonly req: FillRequest;
  readonly result: FillResult;
  /** What `validateFill` says of an ok result; empty otherwise. */
  readonly violations: readonly FillViolation[];
  readonly ms: number;
}

/** `fill(req)` timed, with the result checked by `validateFill`. */
export function runFill(req: FillRequest): FillRun {
  const t0 = performance.now();
  const result = fill(req);
  const ms = performance.now() - t0;
  return { req, result, violations: result.ok ? validateFill(req, result) : [], ms };
}
