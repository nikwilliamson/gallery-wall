import type { Rect, Sx } from '@salon/geometry';

export type LayoutMode = 'grid' | 'row' | 'salon' | 'symmetric' | 'mixed' | 'organic';

/** A movable piece. Size is the as-hung bounding box. */
export interface LayoutItem {
  readonly id: string;
  readonly w: Sx;
  readonly h: Sx;
  /** Items sharing a pairKey are mirror partners in Symmetric mode. */
  readonly pairKey?: string;
  /**
   * Where the piece hangs now. Mixed, Organic and Grid with `spread` only (look/swap.ts): a full wall that cannot be laid out afresh at the
   * same gap is rearranged by swapping pieces among these places. Ignored by every other mode.
   */
  readonly at?: Rect;
}

/** Something the engine must stay `clearance` away from: a fixture, trim, or a locked item. */
export interface Obstacle {
  readonly id: string;
  readonly rect: Rect;
  readonly clearance: Sx;
  /**
   * Left out: a fixture, trim or furniture, avoided (and, when large, possibly built around).
   *
   * 'void': an empty stretch of wall the user wants kept clear. It blocks placement like any obstacle
   * but is not an object: the arrangement is never built around it and it never counts as filled.
   *
   * 'piece': a gallery piece that stays where it is (art, a mirror, a TV: locked, or outside the run).
   * It blocks placement like any obstacle, and Salon composes the arrangement with it: around it when
   * it sits on the zone's center line, else beside it, sharing its lines (salon/plan.ts).
   */
  readonly role?: 'void' | 'piece';
}

export interface LayoutOptions {
  readonly mode: LayoutMode;
  /** Minimum separation between any two placed items. */
  readonly gap: Sx;
  /** Grid only: per-axis overrides of `gap`. */
  readonly gapX?: Sx;
  readonly gapY?: Sx;
  /** Row only. Defaults to 'center'. */
  readonly rowAlign?: 'center' | 'top' | 'bottom';
  /** Preferred vertical center of the arrangement (centerlineHeight). Defaults to the zone's center. */
  readonly anchorY?: Sx;
  readonly seed: number;
  /** Placements are multiples of this. Default 2 (1/8"). */
  readonly quantum?: Sx;
  /**
   * Salon only: how much straight lines count when layouts are ranked, as a multiple of the weights of the score's
   * `lines` and `structure` terms (salon/score.ts `LINE_TERMS`); below 1 the pool's preference for banded layouts also
   * moves over to the greedy ones (salon/pool.ts `rankFactors`). Clamped to 0..2; absent is 1, as before the option.
   * Lower ranks looser, organic layouts further up.
   */
  readonly lineWeight?: number;
  /**
   * Mixed, Organic and Grid: share the pieces among the zone's clear panels first (look/share.ts `sharePieces`), each panel laid out
   * on its own, as a whole-wall or area run wants. Absent or false: one group in `zone`, as a selection run wants.
   */
  readonly spread?: boolean;
}

/** Left/bottom corner for one item. */
export interface Placement {
  readonly id: string;
  readonly x: Sx;
  readonly y: Sx;
}

export interface LayoutWarning {
  readonly code: 'symmetric-fallback' | 'cells-skipped' | 'off-centerline';
  readonly detail: string;
  /**
   * 'off-centerline' from Row, Grid and Salon: how far the arrangement's vertical center is from the
   * requested centerline (Salon: its visual centre, the frames' area-weighted centre). Positive is
   * above it, negative below.
   */
  readonly distance?: Sx;
}

export interface LayoutSuccess {
  readonly ok: true;
  readonly placements: Placement[];
  readonly warnings: LayoutWarning[];
  /**
   * Salon, Symmetric, Mixed, Organic, Grid and Row: this layout is number `index` (0 = best) of `count` distinct layouts for these
   * inputs. `seed` picks `index = seed mod count`, so Shuffle can step through all of them. A Symmetric
   * result that fell back to Salon carries Salon's count.
   */
  readonly variants?: { readonly index: number; readonly count: number };
}

export interface LayoutFailure {
  readonly ok: false;
  /**
   * 'overflow': the arrangement is larger than the zone; overflowW/overflowH say by how much.
   * 'blocked': it would fit an empty zone of this size, but obstacles leave too little clear space.
   * 'stairs': the arrangement was made but, lifted to follow the stairs, a gap couldn't be repaired
   * (tilt.ts). overflowW/overflowH are 0, unplaced is empty and both suggestions are null.
   */
  readonly reason: 'overflow' | 'blocked' | 'stairs';
  /** How much wider/taller than the zone the arrangement would need to be. Zero when that axis fits. */
  readonly overflowW: Sx;
  readonly overflowH: Sx;
  readonly unplaced: string[];
  readonly suggestion: {
    /** Largest gap at which everything fits, or null if no gap >= 0 works. */
    readonly gapThatFits: Sx | null;
    /** Extra zone size that would make it fit at the requested gap, or null if unknown. */
    readonly zoneGrowth: { readonly w: Sx; readonly h: Sx } | null;
  };
  /**
   * Row and Grid: the largest clear rectangle of the zone, every obstacle kept at its clearance
   * (0 x 0 when nothing is clear). With `needed`, lets the app say "The largest clear space is
   * 60" x 40"; these pieces need 74" x 10"."
   */
  readonly largestClear?: { readonly w: Sx; readonly h: Sx };
  /**
   * Row and Grid: the smallest unbroken arrangement of these pieces at the requested gap. Row: the
   * packed row. Grid: of the rows x cols blocks that come closest to fitting the zone, the one of least area.
   */
  readonly needed?: { readonly w: Sx; readonly h: Sx };
}

export type LayoutResult = LayoutSuccess | LayoutFailure;

export type LayoutFn = (
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  zone: Rect,
  opts: LayoutOptions,
) => LayoutResult;
