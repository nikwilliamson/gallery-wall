/**
 * Framing presets (FRAME-1, FRAME-2): the frame and mat colour palettes, the library of
 * standard frame sizes with their common mat openings, and the arithmetic that turns a
 * frame's outer size, moulding and mat into the opening the artwork shows through.
 * Pure TS; every length is a whole number of sixteenths.
 */
import { inches, inchesRounded, sx } from '@salon/geometry';
import type { FrameItem, MatSpec, Sx } from './types';

// ── Colours ───────────────────────────────────────────────────────

export interface PaletteColor {
  /** What the doc stores. */
  readonly id: string;
  /** Sentence case. */
  readonly label: string;
  readonly hex: string;
}

export const FRAME_COLORS: readonly PaletteColor[] = [
  { id: 'black', label: 'Black', hex: '#1f1f1f' },
  { id: 'white', label: 'White', hex: '#f6f5f1' },
  { id: 'natural-oak', label: 'Natural oak', hex: '#c8a36e' },
  { id: 'walnut', label: 'Walnut', hex: '#5c3d2a' },
  { id: 'gold', label: 'Gold', hex: '#b9974f' },
  { id: 'silver', label: 'Silver', hex: '#b7babf' },
];

export const MAT_COLORS: readonly PaletteColor[] = [
  { id: 'bright-white', label: 'Bright white', hex: '#ffffff' },
  { id: 'off-white', label: 'Off-white', hex: '#f1ecdf' },
  // The same black as the frame palette, so "black" means one colour wherever it is stored.
  { id: 'black', label: 'Black', hex: '#1f1f1f' },
];

export const DEFAULT_FRAME_COLOR = 'black';
export const DEFAULT_MAT_COLOR = 'bright-white';

/** Drawn for a stored colour that is neither a palette id nor a hex string. */
export const UNKNOWN_COLOR_HEX = '#8a8a8a';

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * A typed custom colour as the `#rrggbb` the doc stores, or null if it is not a hex colour.
 * Accepts `#abc`, `abc`, `#aabbcc` and `AABBCC`.
 */
export function normalizeHex(input: string): string | null {
  const match = HEX.exec(input.trim());
  const digits = match?.[1];
  if (digits === undefined) return null;
  const six = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
  return `#${six.toLowerCase()}`;
}

const PALETTE_HEX: ReadonlyMap<string, string> = new Map(
  [...FRAME_COLORS, ...MAT_COLORS].map((c) => [c.id, c.hex] as const),
);

/**
 * The colour to draw for a stored frame, mat or floater colour: a palette entry is stored
 * as its id, a custom colour as its hex string.
 */
export function resolveColor(value: string): string {
  return PALETTE_HEX.get(value) ?? normalizeHex(value) ?? UNKNOWN_COLOR_HEX;
}

/** The palette entry a stored colour names, or null for a custom (or unknown) colour. */
export function paletteColor(palette: readonly PaletteColor[], value: string): PaletteColor | null {
  return palette.find((c) => c.id === value) ?? null;
}

/** A stored colour in words: the palette label, or the hex string itself. */
export function colorName(value: string): string {
  return paletteColor(FRAME_COLORS, value)?.label ?? paletteColor(MAT_COLORS, value)?.label ?? value;
}

// ── Standard sizes ────────────────────────────────────────────────

export interface Size {
  readonly w: Sx;
  readonly h: Sx;
}

export interface FrameSize {
  /** What a frame stores in `sizePreset`. */
  readonly id: string;
  /** Short name, as the trade writes it: `16 × 20`, `A4`. */
  readonly name: string;
  /** The name with the true millimetre size for A-series: `A4 (210 × 297 mm)`. */
  readonly label: string;
  /** Outer size, portrait (width is the shorter side). */
  readonly w: Sx;
  readonly h: Sx;
  /**
   * The artwork size this frame is conventionally matted for, portrait; null where there is
   * no convention. Nominal: a real mat's window is cut a little smaller to overlap the art.
   */
  readonly opening: Size | null;
}

const size = (w: number, h: number): Size => ({ w: inches(w), h: inches(h) });

function inchSize(w: number, h: number, opening: Size | null, cm?: readonly [number, number]): FrameSize {
  const name = `${w} × ${h}`;
  const label = cm === undefined ? name : `${name} (${cm[0]} × ${cm[1]} cm)`;
  return { id: `${w}x${h}`, name, label, w: inches(w), h: inches(h), opening };
}

/**
 * ISO 216 sizes are whole millimetres, which are not whole sixteenths (1/16" is 1.5875 mm).
 * Each side is rounded to the nearest sixteenth, so the stored size is within 0.8 mm of the
 * true one (A-5); the label keeps the true millimetres.
 */
const mmToSx = (mm: number): Sx => inchesRounded(mm / 25.4);

const ISO_MM = {
  a5: [148, 210],
  a4: [210, 297],
  a3: [297, 420],
  a2: [420, 594],
  a1: [594, 841],
  a0: [841, 1189],
} as const;

function isoSize(id: keyof typeof ISO_MM, opening: keyof typeof ISO_MM | null): FrameSize {
  const [w, h] = ISO_MM[id];
  const name = id.toUpperCase();
  const inner = opening === null ? null : ISO_MM[opening];
  return {
    id,
    name,
    label: `${name} (${w} × ${h} mm)`,
    w: mmToSx(w),
    h: mmToSx(h),
    opening: inner === null ? null : { w: mmToSx(inner[0]), h: mmToSx(inner[1]) },
  };
}

/**
 * The standard sizes (FRAME-2) for frames and canvases: the sizes drool-art.com sells,
 * smallest first, inch sizes then A-series. Metric-named sizes keep their centimetre name
 * in the label; their stored size is the inch size the shop gives.
 */
export const FRAME_SIZES: readonly FrameSize[] = [
  inchSize(6, 8, size(4, 6), [15, 20]),
  inchSize(8, 10, size(5, 7), [20, 25]),
  inchSize(8, 12, size(5, 7), [20, 30]),
  inchSize(12, 12, size(8, 8), [30, 30]),
  inchSize(11, 14, size(8, 10), [28, 35.5]),
  inchSize(12, 16, size(8, 12), [30, 40]),
  inchSize(12, 18, size(8, 12), [30, 45]),
  inchSize(16, 16, size(12, 12), [40, 40]),
  inchSize(16, 20, size(11, 14), [40, 50]),
  inchSize(20, 20, size(16, 16), [50, 50]),
  inchSize(18, 24, size(12, 18), [45, 60]),
  inchSize(20, 28, size(16, 20), [50, 70]),
  inchSize(24, 32, size(18, 24), [60, 80]),
  inchSize(24, 36, size(20, 30), [60, 90]),
  inchSize(28, 28, size(20, 20), [70, 70]),
  inchSize(28, 40, size(20, 28), [70, 100]),
  // An A-series frame is conventionally matted for the next size down (A4 for A5, not a size of its own).
  isoSize('a4', 'a5'),
  isoSize('a3', 'a4'),
  isoSize('a2', 'a3'),
  isoSize('a1', 'a2'),
  isoSize('a0', 'a1'),
];

export function frameSize(id: string | null): FrameSize | null {
  return id === null ? null : (FRAME_SIZES.find((s) => s.id === id) ?? null);
}

/** The id of the standard size with these outer dimensions, either way up; null if none. */
export function sizePresetFor(w: Sx, h: Sx): string | null {
  const found = FRAME_SIZES.find((s) => (s.w === w && s.h === h) || (s.w === h && s.h === w));
  return found?.id ?? null;
}

export type Orientation = 'portrait' | 'landscape';

export function orientationOf(s: Size): Orientation {
  return s.w > s.h ? 'landscape' : 'portrait';
}

/** A portrait size turned to `orientation`. */
export function oriented(s: Size, orientation: Orientation): Size {
  const [short, long] = s.w <= s.h ? [s.w, s.h] : [s.h, s.w];
  return orientation === 'landscape' ? { w: long, h: short } : { w: short, h: long };
}

// ── Mat and opening ───────────────────────────────────────────────

/** Which way up a frame's content is: as made, or a quarter turn clockwise (ITEM-1). */
export type Rotation = 0 | 90;

/**
 * A frame's size as it was made, from its size as it hangs: a frame turned a quarter turn
 * hangs with its made width as its height. The mat's top, side and bottom are widths of
 * the frame as made. The same swap turns a made size into an as-hung one.
 */
export function contentSize<T extends { readonly w: Sx; readonly h: Sx }>(asHung: T, rotation: Rotation = 0): Size {
  return rotation === 90 ? { w: asHung.h, h: asHung.w } : { w: asHung.w, h: asHung.h };
}

/** How much mat shows on each side of the opening of a frame as it hangs. */
export interface MatInsets {
  readonly left: Sx;
  readonly right: Sx;
  readonly top: Sx;
  readonly bottom: Sx;
}

const NO_MAT: MatInsets = { left: sx(0), right: sx(0), top: sx(0), bottom: sx(0) };

/**
 * The mat as it hangs. Unrotated, `top` and `bottom` are the top and bottom. At 90° the
 * frame has been turned a quarter turn clockwise, so what was its top is on the right and
 * its (usually heavier) bottom is on the left, with the two sides now top and bottom.
 */
export function matInsets(mat: MatSpec | null, rotation: Rotation = 0): MatInsets {
  if (mat === null) return NO_MAT;
  return rotation === 90
    ? { left: mat.bottom, right: mat.top, top: mat.side, bottom: mat.side }
    : { left: mat.side, right: mat.side, top: mat.top, bottom: mat.bottom };
}

/**
 * What shows through a frame: the outer size (as it hangs) less the moulding on both sides,
 * less the mat as it hangs at `rotation`. Null when nothing would be left.
 */
export function openingFor(outer: Size, frameWidth: Sx, mat: MatSpec | null, rotation: Rotation = 0): Size | null {
  const m = matInsets(mat, rotation);
  const w = outer.w - 2 * frameWidth - m.left - m.right;
  const h = outer.h - 2 * frameWidth - m.top - m.bottom;
  return w > 0 && h > 0 ? { w: sx(w), h: sx(h) } : null;
}

/** The opening of a frame as it hangs (ITEM-2). Null when moulding and mat leave none. */
export function frameOpening(item: Pick<FrameItem, 'rect' | 'frameWidth' | 'mat'> & { readonly rotation?: Rotation }): Size | null {
  return openingFor(item.rect, item.frameWidth, item.mat, item.rotation ?? 0);
}

/**
 * The print a frame takes, short side first: the one it saved from its product (`printSize`),
 * else its mat's opening, else the inside of its moulding. Null when the moulding leaves nothing.
 */
export function framePrint(item: Pick<FrameItem, 'rect' | 'frameWidth' | 'mat' | 'printSize'> & { readonly rotation?: Rotation }): Size | null {
  const size: Size = item.printSize ?? frameOpening(item) ?? { w: sx(item.rect.w - 2 * item.frameWidth), h: sx(item.rect.h - 2 * item.frameWidth) };
  if (size.w <= 0 || size.h <= 0) return null;
  return size.w <= size.h ? { w: size.w, h: size.h } : { w: size.h, h: size.w };
}

/**
 * The standard size whose outer dimensions are within `threshold` of `w` × `h` on every
 * axis that is `free` to change, and exactly right on any that is not (SEL-5): what a
 * resize snaps to. Either way up; the nearest wins, then the earlier in the library.
 * `w` and `h` of the result are the size as it would hang.
 */
export function nearestFrameSize(
  w: number,
  h: number,
  threshold: number,
  free: { readonly w: boolean; readonly h: boolean } = { w: true, h: true },
): { readonly size: FrameSize; readonly w: Sx; readonly h: Sx } | null {
  let best: { size: FrameSize; w: Sx; h: Sx } | null = null;
  let bestOff = Infinity;
  for (const size of FRAME_SIZES) {
    for (const turned of size.w === size.h ? [size] : [size, { w: size.h, h: size.w }]) {
      const dw = Math.abs(turned.w - w);
      const dh = Math.abs(turned.h - h);
      if (dw > (free.w ? threshold : 0) || dh > (free.h ? threshold : 0)) continue;
      const off = Math.max(dw, dh);
      if (off >= bestOff) continue;
      best = { size, w: turned.w, h: turned.h };
      bestOff = off;
    }
  }
  return best;
}

/** A standard size's short name the way a `w` × `h` piece hangs: `11 × 14`, or `14 × 11` on its side. */
export function frameSizeName(size: FrameSize, w: number, h: number): string {
  const sides = size.name.split(' × ');
  return w > h && sides.length === 2 ? `${sides[1]} × ${sides[0]}` : size.name;
}

/**
 * The mat that leaves exactly `opening` inside a frame of `outer` size with `frameWidth`
 * moulding. Sides share the width that is left, top and bottom share the height; an odd
 * sixteenth goes to the bottom, as a framer would weight it. The mat is uniform whenever
 * the frame and the opening differ by the same amount both ways (20 × 24 around 16 × 20).
 * Null when the opening does not fit inside the moulding, or fills it with no mat at all.
 */
export function matForOpening(
  outer: Size,
  frameWidth: Sx,
  opening: Size,
  color: string = DEFAULT_MAT_COLOR,
): MatSpec | null {
  const spareW = outer.w - 2 * frameWidth - opening.w;
  const spareH = outer.h - 2 * frameWidth - opening.h;
  if (opening.w <= 0 || opening.h <= 0 || spareW < 0 || spareH < 0) return null;
  if (spareW === 0 && spareH === 0) return null;
  // A side can only be half of an even amount; round down and let the opening keep the sixteenth.
  const side = Math.floor(spareW / 2);
  const top = Math.floor(spareH / 2);
  return { color, top: sx(top), side: sx(side), bottom: sx(spareH - top) };
}

/** The shadow gap between a floater frame and the canvas it floats: 1/4". */
export const FLOATER_GAP = 4;

/** A floater frame starts as a 1/4" strip, black. */
export const DEFAULT_FLOATER = { width: inches(0.25), color: DEFAULT_FRAME_COLOR } as const;

/** True when a floater frame `width` wide, plus its shadow gap, leaves some canvas in the middle of `size`. */
export function floaterFits(size: Size, width: number): boolean {
  return 2 * (width + FLOATER_GAP) < Math.min(size.w, size.h);
}

export function isUniformMat(mat: MatSpec): boolean {
  return mat.top === mat.side && mat.side === mat.bottom;
}

/** The mat width a frame gets when it has no conventional opening to go by. */
export const DEFAULT_MAT_WIDTH: Sx = inches(2);
/** A default mat always leaves at least this much opening each way. */
const MIN_DEFAULT_OPENING: Sx = inches(1);

/**
 * The mat a frame starts with: the one for its standard size's common opening (turned the
 * way the frame hangs) when that fits this moulding, otherwise a uniform 2" mat, narrowed
 * in 1/8" steps until at least 1" of opening is left. Null when no mat fits at all.
 */
export function defaultMat(
  outer: Size,
  frameWidth: Sx,
  sizePreset: string | null,
  color: string = DEFAULT_MAT_COLOR,
): MatSpec | null {
  const common = frameSize(sizePreset)?.opening ?? null;
  if (common !== null) {
    const fitted = matForOpening(outer, frameWidth, oriented(common, orientationOf(outer)), color);
    if (fitted !== null) return fitted;
  }
  const inner = Math.min(outer.w, outer.h) - 2 * frameWidth;
  const room = Math.floor((inner - MIN_DEFAULT_OPENING) / 4) * 2;
  const width = Math.min(DEFAULT_MAT_WIDTH, room);
  return width > 0 ? { color, top: sx(width), side: sx(width), bottom: sx(width) } : null;
}
