/**
 * TV sizes (ITEM-5). A TV is sold by the diagonal of its screen; what hangs on the wall is
 * the screen plus a bezel on every side. Pure TS: the library, the inspector, the resize
 * handles and the store all read sizes from here.
 */
import { inches, SX_PER_INCH, sx } from '@salon/geometry';
import type { Size } from './framing';
import { resizedAboutCenter } from './items';
import type { Rect, Sx, TvItem } from './types';

/** Every TV sold today is 16:9. */
export const TV_ASPECT = 16 / 9;

/** The diagonals the library offers, in inches. */
export const TV_PRESETS = [43, 50, 55, 65, 75, 85] as const;

/**
 * How far art keeps from a TV's outline: 6". A screen needs more air than the 2" between
 * frames, or a piece beside it reads as crowding it; larger than that is wasted wall.
 * Auto-arrange, the collision warnings and a newly added piece all use it, so a layout the
 * engine accepts shows no warning. That holds because automatic arranging never moves a TV
 * (`staysPut` in `doc/toLayoutRequest.ts`): a TV hanging on the wall, locked or not, is an
 * obstacle held `gapFromTv` away, never a piece the engine spaces at the ordinary gap.
 * The one exception is a TV that is a member of a group or sits on a shelf. It moves with
 * its block, which the engine spaces at the plain gap from the pieces round it, so a layout
 * can leave frames closer to such a TV than this, and the collision warning says so.
 */
export const TV_CLEARANCE: Sx = inches(6);

/** The gap to keep from a TV where `gap` is what is kept from any other piece: the larger of the two. */
export const gapFromTv = (gap: number): Sx => sx(Math.max(gap, TV_CLEARANCE));

export const DEFAULT_TV_BEZEL: Sx = inches(0.5);

/** The largest diagonal the inspector takes, in inches. */
export const MAX_TV_DIAGONAL = 150;

export type TvUtility = NonNullable<TvItem['utility']>;
export type TvUtilityKind = TvUtility['kind'];

/** How big the marker for what is behind the TV is drawn: a duplex outlet's plate, a recessed cable box. */
export const TV_UTILITY_SIZES: Record<TvUtilityKind, Size> = {
  outlet: { w: sx(44), h: sx(72) },
  cableBox: { w: inches(12), h: inches(8) },
};

export const TV_UTILITY_NAMES: Record<TvUtilityKind, string> = {
  outlet: 'Outlet',
  cableBox: 'Cable box',
};

/** `65"`: how a diagonal is written in the library, the size menu and the resize tag. */
export function tvDiagonalName(diagonalInches: number): string {
  return `${diagonalInches}"`;
}

/** `65`, `64.5`, `65"` or `65 in`, as inches to one decimal; null for anything else. */
export function parseDiagonal(input: string): number | null {
  const match = /^(\d+(?:\.\d*)?|\.\d+)\s*(?:"|in|inch|inches)?$/.exec(input.trim());
  if (match === null) return null;
  return Math.round(Number(match[1]) * 10) / 10;
}

/** The screen of a TV with this diagonal, each side rounded to the nearest sixteenth. */
export function tvScreenSize(diagonalInches: number, aspect: number = TV_ASPECT): Size {
  const shortSide = (diagonalInches * SX_PER_INCH) / Math.hypot(aspect, 1);
  return { w: sx(Math.round(shortSide * aspect)), h: sx(Math.round(shortSide)) };
}

/** The whole TV: the screen plus the bezel on every side. */
export function tvOuterSize(diagonalInches: number, bezel: Sx, aspect: number = TV_ASPECT): Size {
  const screen = tvScreenSize(diagonalInches, aspect);
  return { w: sx(screen.w + 2 * bezel), h: sx(screen.h + 2 * bezel) };
}

/** The screen inside a `w` x `h` TV, or null when the bezel leaves none. */
export function tvScreenOf(w: number, h: number, bezel: number): Size | null {
  const sw = w - 2 * bezel;
  const sh = h - 2 * bezel;
  return sw > 0 && sh > 0 ? { w: sx(sw), h: sx(sh) } : null;
}

/**
 * The diagonal of the screen inside a `w` x `h` TV, in inches to one decimal: what a TV
 * resized by a handle becomes. Never below 0.1, so it is always a diagonal the doc accepts.
 */
export function diagonalFromOuter(w: number, h: number, bezel: number): number {
  const screen = tvScreenOf(w, h, bezel);
  if (screen === null) return 0.1;
  return Math.max(0.1, Math.round((Math.hypot(screen.w, screen.h) / SX_PER_INCH) * 10) / 10);
}

/** The preset a `w` x `h` TV with this bezel is exactly, or null: the size menu's "Custom". */
export function tvPresetFor(w: number, h: number, bezel: Sx): number | null {
  return (
    TV_PRESETS.find((d) => {
      const outer = tvOuterSize(d, bezel);
      return outer.w === w && outer.h === h;
    }) ?? null
  );
}

/**
 * The shape of the screen inside a `w` x `h` TV: 16:9 when it is within 5% of that (a
 * preset's rounding, a resize with the proportions held), and its own proportions when it
 * has been pulled to something else, so typing a new diagonal keeps an ultrawide ultrawide.
 */
export function tvAspectOf(w: number, h: number, bezel: number): number {
  const screen = tvScreenOf(w, h, bezel);
  if (screen === null) return TV_ASPECT;
  const aspect = screen.w / screen.h;
  return Math.abs(aspect / TV_ASPECT - 1) <= 0.05 ? TV_ASPECT : aspect;
}

/** A named outer size a TV being resized snaps to. */
export interface TvPresetSize extends Size {
  readonly name: string;
}

/** The six presets as outer sizes for a TV with this bezel. */
export function tvPresetSizes(bezel: Sx): TvPresetSize[] {
  return TV_PRESETS.map((d) => ({ name: tvDiagonalName(d), ...tvOuterSize(d, bezel) }));
}

// ── What is behind the TV ─────────────────────────────────────────

/** True when the marker lies wholly within a `w` x `h` TV's outline. */
export function tvUtilityFits(offset: Rect, outer: { readonly w: number; readonly h: number }): boolean {
  return offset.x >= 0 && offset.y >= 0 && offset.x + offset.w <= outer.w && offset.y + offset.h <= outer.h;
}

const even = (n: number): number => Math.round(n / 2) * 2;

/**
 * A new marker of `kind`: centred across the TV and in the middle of its lower half, on the
 * 1/8" grid, held inside the outline.
 */
export function defaultTvUtility(kind: TvUtilityKind, outer: { readonly w: number; readonly h: number }): TvUtility {
  const size = TV_UTILITY_SIZES[kind];
  const x = Math.max(0, even((outer.w - size.w) / 2));
  const y = Math.max(0, even((outer.h / 2 - size.h) / 2));
  return clampTvUtility({ kind, offset: { x: sx(x), y: sx(y), w: size.w, h: size.h } }, outer);
}

/**
 * The marker moved the least that puts it back inside a `w` x `h` outline; the same object
 * when it is already inside. A marker bigger than the TV goes to the left/bottom corner.
 */
export function clampTvUtility(utility: TvUtility, outer: { readonly w: number; readonly h: number }): TvUtility {
  const { offset } = utility;
  const x = Math.max(0, Math.min(offset.x, outer.w - offset.w));
  const y = Math.max(0, Math.min(offset.y, outer.h - offset.h));
  return x === offset.x && y === offset.y ? utility : { ...utility, offset: { ...offset, x: sx(x), y: sx(y) } };
}

// ── Edits that change the size ────────────────────────────────────

/** The fields of a TV an edit to its size may write. */
export type TvSizePatch = Partial<Pick<TvItem, 'rect' | 'diagonalInches' | 'bezel' | 'utility'>>;

type SizedTv = Pick<TvItem, 'rect' | 'bezel' | 'diagonalInches' | 'utility' | 'locked'>;

/** `patch` with the marker brought back inside the outline the patch gives, if it fell out. */
function keepingUtility(tv: SizedTv, patch: TvSizePatch): TvSizePatch {
  const outer = patch.rect ?? tv.rect;
  if (tv.utility === null) return patch;
  const utility = clampTvUtility(tv.utility, outer);
  return utility === tv.utility ? patch : { ...patch, utility };
}

/**
 * The TV at a new diagonal: resized about its centre with the corner on the 1/8" grid, the
 * bezel and the screen's proportions (`tvAspectOf`) as they were.
 */
export function tvAtDiagonal(tv: SizedTv, diagonalInches: number): TvSizePatch {
  const outer = tvOuterSize(diagonalInches, tv.bezel, tvAspectOf(tv.rect.w, tv.rect.h, tv.bezel));
  return keepingUtility(tv, { rect: resizedAboutCenter(tv.rect, outer.w, outer.h), diagonalInches });
}

/**
 * The TV with a new bezel. The screen stays as it is and the outline grows or shrinks about
 * its centre. A locked TV keeps its outline (LOCK-1), so there the screen gives way and the
 * diagonal follows it. Null when that would leave no screen.
 */
export function tvWithBezel(tv: SizedTv, bezel: Sx): TvSizePatch | null {
  const { rect } = tv;
  if (tv.locked) {
    if (tvScreenOf(rect.w, rect.h, bezel) === null) return null;
    return { bezel, diagonalInches: diagonalFromOuter(rect.w, rect.h, bezel) };
  }
  const grow = 2 * (bezel - tv.bezel);
  const w = rect.w + grow;
  const h = rect.h + grow;
  // Only a TV that had no screen to begin with (an imported doc) can fail this.
  if (tvScreenOf(w, h, bezel) === null) return null;
  return keepingUtility(tv, { bezel, rect: resizedAboutCenter(rect, sx(w), sx(h)) });
}
