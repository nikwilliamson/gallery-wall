/**
 * Every number in Salon that was chosen by judgement, in one place.
 *
 * Salon is a heuristic: nothing below is derived, all of it was tuned by looking
 * at layouts on the eight "Salon:" fixture walls (docs/spikes/S1b-salon.md and
 * docs/spikes/M1.10-salon.md). Each constant says what it trades off, so a
 * change can be judged against the pictures. Lengths are sixteenths of an inch.
 */

// --- Plan -------------------------------------------------------------------

/**
 * An obstacle at least this large (one square foot, in square sixteenths) steers
 * the plan: doors, windows, TVs, sofas. Smaller ones (switches, outlets, vents)
 * are only keep-outs. Lower it and a thermostat can claim the cluster; raise it
 * and a small window stops shaping the layout.
 */
export const LARGE_OBSTACLE_AREA = 144 * 256;

/** A clear region that does not span the anchor height counts at this share of its area. Lower favours eye level over room. */
export const REGION_OFF_ANCHOR = 0.5;

/** A clear region too small for the largest frame counts at this share of its area. */
export const REGION_TOO_SMALL = 0.25;

/**
 * A large obstacle directly under the region that spans at least this share of
 * the region's width (a sofa) sets the axis the cluster is centered on. Lower
 * it and a side table pulls the cluster off the wall's center.
 */
export const FURNITURE_SPAN = 0.4;

// --- Small frames -----------------------------------------------------------

/**
 * A frame under this share of the largest frame's area is "small" and is packed
 * in a block with another small frame. Higher makes more blocks (tidier rims,
 * fewer distinct layouts); lower leaves more single small frames to dangle.
 */
export const SMALL_FRAME_SHARE = 0.25;

/** From this many small frames up, pairs are paired again into two-by-two blocks. Fewer leaves a ragged row of pairs. */
export const QUAD_BLOCKS_FROM = 6;

// --- Variants ---------------------------------------------------------------

/** Seed of the fixed random sequence behind the variants. The caller's seed never reaches it: it only picks from the pool. */
export const VARIANT_SEED = 0x5a10;

/** Variants tried for up to `VARIANTS_FULL_UNTIL` frames. More finds better layouts and more distinct ones, linearly slower. */
export const VARIANTS_MAX = 48;
export const VARIANTS_FULL_UNTIL = 12;

/**
 * Above that, the count is `VARIANT_WORK / frame count`: one variant costs
 * roughly the square of the frame count, so this holds 30 frames under the
 * 100 ms budget. The count never drops below `VARIANTS_MIN`.
 */
export const VARIANT_WORK = 576;
export const VARIANTS_MIN = 6;

/** Each frame's area is scaled by 1 ± this before sorting largest-first. More gives more varied, less orderly clusters. */
export const ORDER_JITTER = 0.35;

/** Target-box proportions (width : height) tried in turn, each scaled by 1 ± `ASPECT_JITTER`. */
export const TARGET_ASPECTS: readonly number[] = [1.4, 1.0, 1.8, 1.2, 1.6];
export const ASPECT_JITTER = 0.1;

/** Target-box area is the frames' area (with gaps) divided by one of these. Under 1 leaves slack; 1 is a tight box. */
export const TARGET_FILLS: readonly number[] = [0.92, 0.84, 1.0];

/** Distance norms tried: 2 grows a round cluster, 8 a boxy one. Each must be a power of two. */
export const DISTANCE_NORMS: readonly number[] = [4, 2, 8];

/** One variant in this many starts its first frame on the target's bottom edge instead of its middle (heavy-low layouts). */
export const LOW_START_EVERY = 5;

// --- Greedy cost (lower is better) -------------------------------------------

/** Cost per sixteenth a frame sticks out of the target box. Higher keeps the outline; too high leaves frames unplaced inside. */
export const COST_OUTSIDE = 2;

/** Cost removed per sixteenth of frame edge lying on a target-box edge. */
export const COST_TARGET_FLUSH = 0.5;

/** Cost removed per sixteenth of edge facing a neighbour at exactly the gap. */
export const COST_CONTACT = 0.25;

/** Cost removed per edge that continues a touching neighbour's edge line: rows and columns line up. */
export const COST_ALIGNED = 24;

/** Cost removed per side of the frame that has a neighbour at the gap. */
export const COST_SIDE = 32;

/** Cost per sixteenth the cluster's center of mass moves off the plan's axis. */
export const COST_BALANCE = 1;

/** Cost removed per frame edge on the bounding box of the frames placed so far: the main lever for a straight outline. */
export const COST_BOX_FLUSH = 96;

/**
 * The distance term is scaled by sqrt(area / largest area) so small frames go
 * where they fit instead of crowding the middle, but never below this.
 */
export const SMALL_FRAME_PULL = 0.4;

/** Around a centerpiece: cost per sixteenth a frame above it sits off the axis, so the row above fills from the middle out. */
export const COST_ROW_PULL = 0.25;

// --- Clean-up passes ----------------------------------------------------------

/** Pocket fill may re-seat this share of the pieces, smallest first (plus any piece held on less than one side). */
export const POCKET_SHARE = 0.5;

/** A re-seat must improve the piece's seat by this many sides (0..4). Lower moves more pieces for less reason. */
export const POCKET_GAIN = 0.3;

/** Pocket fill: sticking out this far past the rest of the cluster costs as much as one covered side. */
export const POCKET_POKE = 64;

/** Pocket fill: sixteenths outside the target box that cost one covered side. */
export const POCKET_OUTSIDE = 160;

/** Pocket fill: how weakly distance from the target's center counts against a seat (larger is weaker). */
export const POCKET_REACH = 20;

/** Pocket fill runs at most this many passes over the pieces. */
export const POCKET_PASSES = 2;

/**
 * Justify: a rim piece that stops within this distance (3") of the cluster's
 * outer edge may move out to it. Larger straightens more outlines and opens
 * wider inner gaps; 0 turns the pass off (see docs/spikes/M1.10-salon.md for
 * what that costs and buys).
 */
export const JUSTIFY_REACH = 48;

/**
 * Justify: the sides (0..4) that must still be covered by neighbours at exactly
 * the gap after the move. Higher keeps more gaps uniform and straightens fewer
 * outlines; at 4 the pass does nothing.
 */
export const JUSTIFY_HOLD = 1.5;

// --- Score (higher is better; every term is 0..1) -----------------------------

/** Weights of the score that ranks finished layouts. Fitted by hand to would-hang judgements (S1b). */
export const SCORE_WEIGHTS = {
  /** Frame area (with half a gap around each) over the bounding box: compactness. */
  fill: 6,
  /** Share of the bounding-box outline with a frame edge on it: an even outer edge. */
  edge: 3,
  /** Mean sides covered by neighbours, two full sides scoring 1. */
  attached: 3,
  /** The worst-held frame: 1 when every frame has one full side covered. */
  straggler: 3,
  /** Bounding-box center height against the plan's anchor height. */
  height: 3,
  /** Largest frame near the middle of the cluster. */
  anchor: 2,
  /** Bounding box centered on the plan's axis. */
  center: 1.5,
  /** Bounding-box proportions inside `ASPECT_RANGE`. */
  aspect: 1,
  /** Left/right mass about the axis. */
  balance: 0.5,
  /** Share of frame edges on a line shared with another frame. */
  alignment: 0.5,
  /** Share of facing neighbours at exactly the gap. */
  gaps: 0.5,
} as const;

/** Bounding-box proportions (width : height) that score full marks for `aspect`. */
export const ASPECT_RANGE: readonly [number, number] = [0.9, 2.2];

/** A cluster filling this share of its region on either axis is not marked down for its proportions: the wall forced them. */
export const ASPECT_FORCED = 0.9;

/** `gaps`: a facing neighbour further than this many gaps away is not a neighbour at all. */
export const GAPS_NEAR = 3;

// --- Pool ---------------------------------------------------------------------

/** Distinct layouts kept, best first. Shuffle cycles through this many at most. */
export const POOL_SIZE = 16;

/**
 * Two layouts that keep this share of their frame area in place (same size,
 * within `SAME_LOOK_GAPS` gaps of the same spot) are one look, and only the
 * better is kept. Lower gives fewer, more different layouts.
 */
export const SAME_LOOK = 0.7;
export const SAME_LOOK_GAPS = 2;

// --- Fit failure and bounds ---------------------------------------------------

/**
 * Budgets, counted in candidate positions weighed. They are what bounds a
 * call's cost whatever the input; none of them depends on the clock. The
 * positions one variant weighs grow with the square of the frame count: on the
 * order of 10,000 for 30 frames, 25,000 for 60 and 100,000 for 120.
 *
 * `CALL_EVALUATIONS` is shared by the variants of one call, in order: enough
 * for every variant up to about 120 frames, after which fewer variants run.
 * `FALLBACK_EVALUATIONS` is a separate reserve for the fallback variants.
 */
export const CALL_EVALUATIONS = 600_000;
export const FALLBACK_EVALUATIONS = 400_000;

/**
 * A fit question ("does it fit at this gap?") tries this many variants, then
 * the fallbacks. Fewer is cheaper; the bottom-left fallbacks are the ones that
 * find room on a tight wall anyway.
 */
export const FIT_VARIANTS = 2;

/**
 * Budgets for the three parts of a failure report: is it the fixtures, which
 * gap would fit, how much bigger a zone would fit. Up to about 20 frames each
 * part runs to the end; with more frames a part may stop early and report
 * null. They are what keeps a 60-frame failure near 0.1 s. None may exceed
 * `CALL_EVALUATIONS` or `FALLBACK_EVALUATIONS`, or a gap reported to fit could
 * run out of budget in the real call.
 */
export const FIT_BLOCKED_EVALUATIONS = 100_000;
export const FIT_GAP_EVALUATIONS = 200_000;
export const FIT_GROWTH_EVALUATIONS = 200_000;

/** Zone growth: the zone is scaled about its center by these factors until the frames fit, then refined by bisection. */
export const ZONE_GROWTH_STEPS: readonly number[] = [1.25, 1.5, 2, 3, 4];
export const ZONE_GROWTH_REFINE = 4;
