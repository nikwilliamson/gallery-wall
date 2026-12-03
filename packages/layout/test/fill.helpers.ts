/** Shared builders for the fill tests. Lengths are whole sixteenths, money whole cents. */
import { rect, sx, type Rect } from '@salon/geometry';
import type {
  FillAddition,
  FillBox,
  FillContext,
  FillFrame,
  FillOptions,
  FillRequest,
  FillSpace,
  FillSuccess,
  MenuSize,
  Obstacle,
} from '../src';
import { keepOuts, roomOf } from '../src/areas/room';

/** A menu size `w` x `h` at `priceCents`, offered by one product, hung only as given. */
export const m = (w: number, h: number, priceCents: number | null, extra: Partial<MenuSize> = {}): MenuSize => ({
  id: `${w}x${h}`,
  w: sx(w),
  h: sx(h),
  offers: 1,
  priceCents,
  turnable: false,
  ...extra,
});

export const space = (id: string, r: Rect): FillSpace => ({ id, rect: r });
export const obstacle = (id: string, r: Rect, clearance = 0): Obstacle => ({ id, rect: r, clearance: sx(clearance) });

/** A frame's left/bottom corner on the wall before the fill. */
export const at = (x: number, y: number): { readonly x: number; readonly y: number } => ({ x, y });
export const frame = (id: string, w: number, h: number, home: { readonly x: number; readonly y: number }): FillFrame => ({
  id,
  w: sx(w),
  h: sx(h),
  home: rect(home.x, home.y, w, h),
});

/** Two 50" x 50" spaces, A at the origin and B 50" to its right. */
export const SPACES: readonly FillSpace[] = [space('A', rect(0, 0, 800, 800)), space('B', rect(1600, 0, 800, 800))];

export interface RequestParts extends Partial<FillOptions> {
  readonly spaces?: readonly FillSpace[];
  readonly obstacles?: readonly Obstacle[];
  readonly mustUse?: readonly FillFrame[];
  readonly menu?: readonly MenuSize[];
}

/** A request over SPACES with one 9" x 11" size at $15, a 2" gap and no budget, overridden by `parts`. */
export function req(parts: RequestParts = {}): FillRequest {
  const { spaces = SPACES, obstacles = [], mustUse = [], menu = [m(144, 176, 1500)], ...options } = parts;
  return {
    spaces,
    obstacles,
    mustUse,
    menu,
    options: {
      style: 'mosaic',
      sizePreference: 'medium',
      gap: sx(32),
      anchorY: sx(928),
      seed: 0,
      budgetCents: null,
      maxAdditions: 20,
      ...options,
    },
  };
}

/** An addition in space A (its id is given by `ok`), `sizeId` hung `w` x `h` at (x, y). */
export const add = (sizeId: string, w: number, h: number, x = 400, y = 100): Omit<FillAddition, 'id'> => ({
  sizeId,
  w: sx(w),
  h: sx(h),
  x: sx(x),
  y: sx(y),
  spaceId: 'A',
});

/** A fill result for VALIDATE: f1 where it was, plus `additions` numbered add-A-0, add-A-1, ... */
export function ok(additions: readonly Omit<FillAddition, 'id'>[], extra: Partial<FillSuccess> = {}): FillSuccess {
  return {
    ok: true,
    placements: [{ id: 'f1', x: sx(100), y: sx(100) }],
    additions: additions.map((a, k) => ({ ...a, id: `add-${a.spaceId}-${k}` })),
    costCents: 0,
    unpriced: 0,
    variants: { index: 0, count: 1 },
    spaces: [{ id: 'A', variants: { index: 0, count: 1 }, coverage: 0, mustUse: ['f1'] }],
    limitedBy: [],
    ...extra,
  };
}

/** One 1000 x 1000 space, f1 (10" x 12.5") must be used, one 9" x 11" size at $10, a $20 budget. */
export const VALIDATE: FillRequest = req({
  spaces: [space('A', rect(0, 0, 1000, 1000))],
  mustUse: [frame('f1', 160, 200, at(100, 100))],
  menu: [m(144, 176, 1000)],
  budgetCents: 2000,
});

/** A box for the scorer: an owned frame unless `extra` says otherwise. */
export const fb = (x: number, y: number, w: number, h: number, extra: Partial<Pick<FillBox, 'added' | 'sizeId' | 'stretch'>> = {}): FillBox => ({
  x,
  y,
  w,
  h,
  added: false,
  sizeId: null,
  stretch: 0,
  ...extra,
});

export const menuWith = (id: string, extra: Partial<MenuSize> = {}): ReadonlyMap<string, MenuSize> => {
  const [w, h] = id.split('x').map(Number) as [number, number];
  return new Map([[id, m(w, h, 1000, extra)]]);
};

/** The scorer's context for a clear 1000 x 1000 space, anchorY 928, a 2" gap, Salon, no budget. */
export function ctx(extra: Partial<FillContext>): FillContext {
  const r = rect(0, 0, 1000, 1000);
  return {
    space: r,
    capacity: roomOf(r, keepOuts([])).capacity,
    anchorY: 928,
    gap: 32,
    quantum: 2,
    style: 'salon',
    preference: 'medium',
    budgetCents: null,
    costCents: 0,
    menu: new Map(),
    ...extra,
  };
}
