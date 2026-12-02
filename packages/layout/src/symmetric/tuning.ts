/**
 * Every number in Symmetric that was chosen by judgement, in one place
 * (docs/spikes/M1.13-symmetric.md). Lengths are sixteenths of an inch.
 */

/** At most this many unmatched pieces may be stacked on the axis as a center column. More falls back to Salon. */
export const MAX_CENTER_COLUMN = 3;

/**
 * A side column may run past its target height by this many gaps. Without it a 20" and a 10"
 * frame (32" with the gap) would not be stacked beside a TV that is 31 7/8" tall.
 */
export const COLUMN_SLACK_GAPS = 1;

/** Width over height the whole arrangement aims for when nothing else sets a column height. */
export const TARGET_ASPECT = 1.6;

/** How many different column arrangements one call weighs. */
export const MAX_RECIPES = 12;

/** How many distinct layouts Shuffle steps through, at most. */
export const POOL_SIZE = 8;

/** Besides Salon's own axis, this many clear stretches of wall are tried as the axis, best first. */
export const REGION_CANDIDATES = 3;

/**
 * With more obstacles than this inside the zone, only the large ones (doors, windows, TVs) are
 * used to find clear stretches: finding them costs the cube of the obstacle count.
 */
export const MAX_REGION_BLOCKS = 32;

/** A clear stretch at the very edge of the zone counts at this share of its value; one at the middle counts in full. */
export const REGION_AT_EDGE = 0.5;

/**
 * Side columns are centered on a centerpiece (a TV) when its middle is within this of the anchor
 * height (12"); past that (a door, which reaches the floor) they are centered on the anchor height.
 */
export const CENTERPIECE_ALIGN = 192;

/**
 * Score: the share of the bounding box that is covered, less these penalties. Seed 0 is the
 * highest score.
 *  - aspect: per unit of |ln(aspect / TARGET_ASPECT)|. Higher prefers the 1.6 shape over a full box.
 *  - height: per zone height that the arrangement's center of mass sits off the anchor height.
 *  - axis: per place down the list of axis candidates. Higher keeps the first axis even with a worse shape.
 *  - overhang: per share of the center column's height that the tallest side column rises past it.
 */
export const SCORE_WEIGHTS = { aspect: 0.15, height: 0.5, axis: 0.05, overhang: 0.5 } as const;
