/**
 * The fill engine's interface. A fill takes spaces, obstacles, frames that must be used and a menu of
 * sizes (never products), and returns a position for every must-use frame plus a list of additions:
 * a menu size, which way up, and where. Lengths are sixteenths of an inch, money whole cents.
 */
import type { Rect, Sx } from '@salon/geometry';
import type { Obstacle, Placement } from '../types';

export type FillStyle = 'mosaic' | 'salon';
export type SizePreference = 'smaller' | 'medium' | 'larger';
/** The bands a size preference weighs: by default a size's outer long side decides (SIZE_BAND_SMALL_BELOW, SIZE_BAND_LARGE_ABOVE). */
export type SizeBand = 'small' | 'medium' | 'large';
/**
 * How regular a fill looks. 'grid': rows that share lines across the wall, sizes repeating along them. 'mixed': rows
 * still run straight, but their heights differ and no column lines up from one row to the next. 'organic': no rows
 * across the wall at all: irregular blocks, each with its own rows, a large frame beside two short rows.
 */
export type FillLook = 'grid' | 'mixed' | 'organic';

/** One outer size the fill may add. `w <= h`; `id` is `${w}x${h}`. `turnable`: it may hang either way up. */
export interface MenuSize {
  readonly id: string;
  readonly w: Sx;
  readonly h: Sx;
  /** How many products offer this size. */
  readonly offers: number;
  /** The cheapest product's price, or null when none is priced. */
  readonly priceCents: number | null;
  readonly turnable: boolean;
  /** The band the size preference counts it in, when the caller knows better than its long side; absent, the long side decides. */
  readonly band?: SizeBand;
}

export interface FillSpace {
  readonly id: string;
  readonly rect: Rect;
}

/** A frame the fill must use. It may move but keeps its orientation. `home` is where it hangs now. */
export interface FillFrame {
  readonly id: string;
  readonly w: Sx;
  readonly h: Sx;
  readonly home: Rect;
}

export interface FillOptions {
  readonly style: FillStyle;
  readonly sizePreference: SizePreference;
  readonly gap: Sx;
  readonly anchorY: Sx;
  readonly seed: number;
  /** A hard cap on what the additions cost, or null for none. */
  readonly budgetCents: number | null;
  /** The most frames the fill may add. The app passes the pieces the wall has left. */
  readonly maxAdditions: number;
  /**
   * The lowest an addition's bottom edge may be, in wall coordinates (the same sense as `anchorY`); absent, no limit.
   * Spaces are clipped to it before they are tiled. Owned frames are not held to it: one whose home is below it keeps
   * its home. The engine applies no default; the app passes FILL_FLOOR_DEFAULT when the person asks for it.
   */
  readonly floorY?: Sx;
  /** Absent: 'grid'. */
  readonly look?: FillLook;
  /** Positions are multiples of this. Default 2 (1/8"). */
  readonly quantum?: Sx;
  /**
   * The most rows a fill may use in each space: a whole number, at least 1. Absent: no cap. Read only under 'mixed', and
   * only 1 changes a fill today: each clear panel that meets the centerline takes one row of frames of differing heights,
   * side by side, each crossing the centerline (none above or below another). A larger cap is accepted and changes nothing.
   */
  readonly maxRows?: number;
  /**
   * The largest share of each space's width a single-row fill may cover, centred: over 0, at most 1. Absent: all of it.
   * Read only with `maxRows: 1` under 'mixed'. Owned frames too wide for that share are hung across the whole space.
   */
  readonly rowSpan?: number;
  /**
   * When true, the fill hangs one of its largest sizes first, centred on the space and the centerline (within
   * FOCAL_REACH), and tiles the rest round it as it does round owned frames: a large-band size when one fits there,
   * else the largest that does. Read only under 'organic'. Absent: false.
   */
  readonly focal?: boolean;
}

export interface FillRequest {
  readonly spaces: readonly FillSpace[];
  readonly obstacles: readonly Obstacle[];
  readonly mustUse: readonly FillFrame[];
  readonly menu: readonly MenuSize[];
  readonly options: FillOptions;
}

/**
 * One added frame: menu size `sizeId`, hung `w` x `h` (turned when `w > h`), left/bottom corner at (x, y).
 * `id` is `add-${spaceId}-${k}`, k in reading order (top row first, left to right).
 */
export interface FillAddition {
  readonly id: string;
  readonly sizeId: string;
  readonly w: Sx;
  readonly h: Sx;
  readonly x: Sx;
  readonly y: Sx;
  readonly spaceId: string;
}

/** One space's share of a fill: its own variants, how much of it is covered, and the must-use frames in it. */
export interface FillSpaceSummary {
  readonly id: string;
  readonly variants: { readonly index: number; readonly count: number };
  readonly coverage: number;
  readonly mustUse: readonly string[];
}

export interface FillSuccess {
  readonly ok: true;
  /** One per must-use frame. */
  readonly placements: Placement[];
  readonly additions: FillAddition[];
  readonly costCents: number;
  /** How many additions are of a size no product prices. */
  readonly unpriced: number;
  readonly variants: { readonly index: number; readonly count: number };
  readonly spaces: readonly FillSpaceSummary[];
  /** What stopped the fill adding more, when anything did. */
  readonly limitedBy: readonly ('items' | 'budget')[];
}

export type FillFailureReason = 'no-space' | 'no-menu' | 'nothing-fits' | 'no-room-for-frame' | 'over-budget' | 'no-items-left';

export interface FillFailure {
  readonly ok: false;
  readonly reason: FillFailureReason;
  readonly spaceId?: string;
  readonly frameId?: string;
  readonly largestClear?: { readonly w: Sx; readonly h: Sx };
  readonly smallestSize?: { readonly w: Sx; readonly h: Sx };
  readonly cheapestCents?: number;
}

export type FillResult = FillSuccess | FillFailure;
