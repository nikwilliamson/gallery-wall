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

// --- Centre (centre.ts) -------------------------------------------------------

/**
 * `height` in a region plan: frames whose visual centre is this far off the centerline (6") score nothing
 * for it. Lower is stricter about the line, but costs compactness and shape: the score then trades more of
 * them for a few inches of height.
 */
export const CENTRE_REACH = 96;

/**
 * `height` around a centerpiece: the bounding box's centre this share of the zone's height off the plan's anchor
 * height scores nothing. The piece is the base there, and a frames-only pull drops frames under a TV. (Beside a
 * piece the frames' visual centre is measured instead: `BESIDE_HEIGHT_REACH`.)
 */
export const FOCAL_HEIGHT_REACH = 1 / 6;

/**
 * `height` beside a staying piece: the frames' visual centre this share of the zone's height (13" on a 78" area)
 * off the centerline scores nothing. Longer than `CENTRE_REACH`, so a block that cannot be centred (too tall for
 * the area, or held by a fixture) still scores higher the nearer the line it hangs, instead of every level of it
 * scoring 0 and `relation` alone choosing one that stands on the floor. Shorter asks harder for the line beside a
 * piece, at the price of that ordering.
 */
export const BESIDE_HEIGHT_REACH = 1 / 6;

/** A finished region-plan Salon layout whose visual centre is further than this (3") off the centerline carries `off-centerline`. */
export const CENTRE_WARN = 48;

/**
 * A region-plan variant whose visual centre ends further than this (1") off its target after the clean-up
 * passes is packed once more with its target boxes shifted by what is left over, and the better-scored of
 * the two is kept. Lower re-packs more variants (more time); higher leaves more clusters off the line where
 * a small fixture stops `recenter`.
 */
export const REPACK_OFF = 16;

/**
 * At most this many re-packs per variant, each shifted by what the packing before it was left off the line. Under
 * gravity one re-pack only half-corrects a cluster that a small fixture holds high (it grows upward from its
 * lowered start too), so a second one follows from where the first ended. More re-packs cost a packing each.
 */
export const REPACKS = 2;

/**
 * The re-pack is kept when it scores strictly higher and its `fill` is no more than this below the first
 * packing's. Under gravity (focal.ts) a cluster grows upward from a focal frame on the centerline, so its
 * visual centre ends high, and where a small fixture stops `recenter` sliding it down, the re-pack (focal
 * point and targets lowered) is what carries it back to the line. The slack trades a little compactness for
 * that: at 0 the re-packs round a switch were refused on fill and "between the doors" within 3" fell from
 * 0.88 to 0.74 at 18 frames on the example room; at 0.05 it is 0.82. Higher keeps looser re-packs.
 */
export const REPACK_FILL_SLACK = 0.05;

/**
 * The focal staying object (a staying gallery piece, or a TV-like short centerpiece; never a door) counts
 * toward the visual centre at this multiple of its own area. 0 by owner-level ruling: "58 on centre" is
 * measured on the frames alone. Raising it lets frames stay beside a low TV, because the TV's own low
 * centre then counts as part of the group's, but a 28"-tall TV centred at 43" counted at 1 puts the line
 * out of reach unless frames are jammed under the ceiling.
 */
export const FOCAL_PIECE_WEIGHT = 0;

// --- Low frames ---------------------------------------------------------------

/**
 * The low line is this far (18") under the wall's centerline (`env.anchorY`): 40" for a 58" line. A frame
 * whose centre is below it is "low" (knee height). There is no floor: placement is charged for it
 * (`COST_LOW`) and the score marks it down (`low`), and keep-clear areas stay the way to forbid a stretch of
 * wall. Lower lets clusters hang lower before anything objects.
 */
export const LOW_REACH = 288;

/**
 * Greedy placement: cost per sixteenth a frame's centre is below the low line. Equal to `COST_OUTSIDE`, so
 * dropping under the line costs what sticking out of the target does. Higher lifts more frames, at the
 * price of frames standing outside the target (looser clusters, more weight high up).
 */
export const COST_LOW = 2;

/** `low` scores nothing when this share of the frames is low (half): a quarter of them low scores 0.5. */
export const LOW_SHARE_ZERO = 0.5;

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

/**
 * A pool with fewer distinct layouts than this is thin: Shuffle would soon repeat. When the first variants leave a pool
 * this thin, the call packs as many variants again (`extensionCount`) and ranks them behind the rest; an extension layout
 * leads only when no first layout passes `clearOfPiece` and `heldTogether`, which run over both. Higher extends more
 * pools, at up to twice the packing time for those calls.
 */
export const POOL_MIN_DISTINCT = 8;

/**
 * No extension above this many frames: a variant costs about the square of the count, so the 30- and 60-frame timing
 * budgets are left as they are. Higher gives larger walls more variety, slower. (The plan's 24 was lowered to 18, as
 * the brief directs, because a 24-frame call already takes over 100 ms here: about 230 ms in Node on this machine, and
 * an extension can nearly double a call.)
 */
export const EXTEND_UNTIL = 18;

/** Each frame's area is scaled by 1 ± this before sorting largest-first. More gives more varied, less orderly clusters. */
export const ORDER_JITTER = 0.35;

/** Target-box proportions (width : height) tried in turn, each scaled by 1 ± `ASPECT_JITTER`. */
export const TARGET_ASPECTS: readonly number[] = [1.4, 1.0, 1.8, 1.2, 1.6];
export const ASPECT_JITTER = 0.1;

/** Target-box area is the frames' area (with gaps) divided by one of these. Under 1 leaves slack; 1 is a tight box. */
export const TARGET_FILLS: readonly number[] = [0.92, 0.84, 1.0];

/** Distance norms tried: 2 grows a round cluster, 8 a boxy one. Each must be a power of two. */
export const DISTANCE_NORMS: readonly number[] = [4, 2, 8];


// --- Bands ------------------------------------------------------------------

/** Two frames share a shelf across a band only if their heights differ by at most this many gaps. More fills bands better and steps their shelves. */
export const SHELF_MATE_SLACK = 1;

/** Empty area beside a frame narrower than its band costs this many times the empty area at a band's end. Higher keeps gaps uniform at the price of a less even rim. */
export const SLACK_COST = 3;

/** Up to this many frames the partition search also moves frames two at a time. Above it only single moves and swaps: pairs cost the cube of a band's size. */
export const PAIR_MOVES_UNTIL = 16;

/** Passes of move-and-swap over the bands before the partition is taken as it is. More finds squarer clusters, slower. */
export const BAND_PASSES = 6;

/** Around a centerpiece: cost, as a share of the area involved, of one side's columns being wider than the other's. */
export const SIDE_WIDTH_COST = 1;

/** Around a centerpiece: cost per square sixteenth of frame area one side has more than the other. */
export const SIDE_MASS_COST = 0.5;

/**
 * Around a centerpiece: two frames of the same size, each at least `TWIN_SHARE` of the largest
 * frame's area, cost this share of their area when they are on the same side. Two big twins flank
 * the obstacle; small ones may stack.
 */
export const TWIN_SHARE = 0.6;
export const TWIN_COST = 1;

/** Around a centerpiece a column that stops short costs this many times what it does elsewhere: the obstacle's edge shows it up. */
export const SIDE_SHORT_COST = 2;

/** A row above a centerpiece: cost, as a share of the area involved, of the row being longer or shorter than what it spans. */
export const TOP_SPAN_COST = 3;

/** Cost per sixteenth the bands overflow the region, in square sixteenths: large enough that fitting always wins. */
export const OVERFLOW_COST = 1e6;

/** Band counts tried: from 2 up to the square root of the frame count plus this. More gives wider (or taller) clusters to choose from. */
export const BANDS_EXTRA = 3;

/**
 * Frame orders tried per band count: `BAND_ORDER_WORK / frame count`, between the two limits. The
 * first is plain largest-first, the rest are jittered by `ORDER_JITTER`. Each order is one start
 * for the move-and-swap search, so more finds better partitions and more distinct ones.
 */
export const BAND_ORDER_WORK = 96;
export const BAND_ORDERS_MIN = 3;
export const BAND_ORDERS_MAX = 8;

/** Up to this many frames every band count is tried; above it only those whose cluster would come out within `BAND_ASPECT` (width : height). */
export const BAND_SHAPES_UNTIL = 16;
export const BAND_ASPECT: readonly [number, number] = [0.6, 3];

/** Banded layouts are made for up to this many frames. Past it the greedy packer works alone, as before. */
export const BANDED_UNTIL = 120;

/** Columns tried on the left and right of a centerpiece, as [left, right]. */
export const SIDE_COLUMNS: ReadonlyArray<readonly [number, number]> = [[1, 1], [2, 2], [1, 2], [2, 1], [3, 3]];

/**
 * How far (4") a banded cluster may leave its region: `seat` takes a cluster up to this much wider or taller than the
 * region, and a slide off a small obstacle may end this far outside it, always inside the zone. More rescues more
 * banded layouts (a region narrowed by a fixture, a cluster slid past a switch), but lets them leave their region.
 */
export const BAND_OVERFLOW = 64;

/**
 * A banded cluster's slide off a small obstacle (`slideClear`) costs its length plus this much per sixteenth that each
 * frame's centre ends under the low line: a frame left 1" under it costs as much as 2" more slide. At 0 a short slide
 * down that drops the bottom row to knee height beat a longer one up. Higher prefers slides up and sideways harder.
 */
export const BAND_SLIDE_LOW = 2;

/**
 * `bandOrder` searches every split of the bands either side of the anchor's band (2^(k-1) of them) up to this many
 * bands, and above it keeps `middleOut`'s order. More balances wider clusters better, at an exponential cost.
 */
export const BAND_ORDER_SEARCH = 12;

/** Trial moves all banded variants of one call may make between them. Bounds their cost for any input. */
export const BAND_EVALUATIONS = 60_000;

// --- Beside a staying piece (docs/spikes/salon-locked.md) ---------------------

/**
 * Columns tried on the open side of a piece the cluster stands beside, sized to the piece's height
 * (with a row above a TV), as many as fit beside it. The blocks set beside the piece are the region
 * plan's own banded clusters, so they need no list here.
 */
export const BESIDE_COLUMNS: readonly number[] = [1, 2, 3, 4, 5];

/**
 * Past `BAND_SHAPES_UNTIL` frames only the column counts whose columns would come out between these
 * multiples of the piece's height are tried (all frames in the columns, each column the mean frame's
 * width). The others make towers or slivers, and cost a third of a 30-frame call between them.
 */
export const BESIDE_REACH: readonly [number, number] = [0.5, 2];

/**
 * How a block beside a piece is set against it: its bottom on the piece's bottom line (-1), its
 * middle on the piece's (0), its top on the piece's top line (1), or its visual centre on the
 * centerline (2, clamped into the zone). Each block is tried at each and the score chooses. Level 2 is
 * what centres a block beside a low TV on the line instead of standing it on the TV's bottom (where
 * its lowest frames hang at knee height); each level costs one seat and one score per block.
 */
export const BESIDE_LEVELS: ReadonlyArray<-1 | 0 | 1 | 2> = [-1, 0, 1, 2];

/**
 * How the columns of a shape beside a piece (`besideJobs`) stand: on the piece's bottom line (-1); ending level with
 * the longest column, which stands there (0); or ending a gap under the keep-out's top, where the row above starts (1).
 * None goes lower than the bottom line. Each is laid and the score chooses. Standing on the bottom line alone (before
 * Task 8) hung the low 8x10s of five-high towers, and a short column beside a tall one, at knee height. Middle on the
 * piece's middle was tried too: long columns then hung below the TV, a 24x30 at 18-48". Each level costs one layout and
 * one score per shape.
 */
export const BESIDE_COLUMN_LEVELS: ReadonlyArray<-1 | 0 | 1> = [-1, 0, 1];

/**
 * How the row above a short centerpiece or a low piece is laid (`arrangeAround`'s `rowAlign`): every frame's
 * bottom on the keep-out's top (-1), and every frame's middle on one line with the tallest on the keep-out (0).
 * Both are made and the score chooses: the bottom line runs under the row, the middle line through it, and a row
 * of mixed heights reads straighter one way or the other. Each align is one more layout per row shape.
 */
export const ROW_ALIGNS: ReadonlyArray<-1 | 0> = [-1, 0];

// --- Focal piece and gravity (focal.ts) ----------------------------------------

/**
 * Below the focal piece the vertical part of distance out (`reachParts`) is multiplied by this, so a cluster
 * builds up and out from its base and only reluctantly down. Higher builds upward, but tall clusters get
 * top-heavy (and the largest frame sits low in its cluster, which `anchor` marks down); 1 is no gravity.
 * In a region plan the step is at the focal frame's centre: a piece centred there or higher pays the plain
 * rate, one centred lower pays this on its whole extent, so a neighbour bottom-aligned with a taller base
 * pays the downward rate on all of it, and one top-aligned or centred on it does not.
 */
export const GRAVITY_BELOW = 1.5;

/**
 * Cost removed per edge or centre line a frame shares with the focal piece it touches (on top of
 * `COST_ALIGNED` for the edges): the frames round the base relate to it, centred on it or sharing an edge.
 * Higher gathers the first ring tighter round the base, at the price of the outline further out.
 */
export const COST_FOCAL_ALIGNED = 48;

/**
 * One region variant in `FOCAL_SWING_EVERY` starts its focal frame off the plan's axis, by `FOCAL_SWING` of the
 * target's width, to the side its `edge` names (alternating). Gravity draws every cluster to its focal frame, so with
 * the frame always on the axis the variants converged (example room, between the doors, 18 frames: 9 distinct layouts
 * fell to 5); the swung ones grow a different skeleton, and recenter and the score bring the good ones back to the
 * axis. More often or further gives more variety, at the price of more clusters left off the axis by a fixture.
 */
export const FOCAL_SWING_EVERY = 6;
export const FOCAL_SWING = 0.2;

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

/**
 * Pocket fill: sixteenths of a frame's centre under the low line that cost one covered side (summed over a
 * block's frames). Lower keeps small frames out of knee-height pockets more firmly, at the price of leaving
 * more of them less well held; at `POCKET_OUTSIDE` dropping under the line costs what sticking out of the
 * target does, as it does in the greedy pass.
 */
export const POCKET_LOW = 64;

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
  fill: 4,
  /** No small obstacle (a switch, a vent) inside the cluster's bounding box: 1 less the share of its keep-out that is. */
  clear: 3,
  /** Share of stacked neighbours that line up, or of side-by-side ones, whichever is larger (shape.ts). */
  tidy: 5,
  /** How shallow the notches in the outer edge are, seen from each side (shape.ts). */
  outline: 5,
  /** Share of frame area in plain rows or columns that straight cuts take apart (shape.ts). */
  structure: 5,
  /** Around a centerpiece: the left and right blocks alike in width, height and position. */
  mirror: 3,
  /** Share of the bounding-box outline with a frame edge on it: an even outer edge. */
  edge: 0.5,
  /** Mean sides covered by neighbours, two full sides scoring 1. */
  attached: 2,
  /** The worst-held frame: 1 when every frame has one full side covered. */
  straggler: 3,
  /**
   * Region plans: the frames' visual centre (area-weighted) against the centerline, reaching nothing at
   * `CENTRE_REACH`. Around a centerpiece the old box-centre term at `CENTERPIECE_WEIGHTS.height` instead.
   */
  height: 8,
  /** Largest frame near the middle of the cluster. */
  anchor: 4,
  /** Bounding box centered on the plan's axis. */
  center: 1.5,
  /** Bounding-box proportions inside `ASPECT_RANGE`. */
  aspect: 4,
  /** Left/right mass about the axis. */
  balance: 0.5,
  /**
   * Lines that run through (shape.ts `lines`): per frame and axis, a through-line or an outer edge scores 1, a
   * short run its span squared, a frame on an accidental bottom run of mixed heights -1. More than twice the
   * weight `alignment` had (2), which rewarded any shared edge, accidents included: the owner wants straight lines
   * where they run through and none by accident. Measured on the example room, 5 against the planned 4 keeps the
   * between-the-doors centring at 12 frames (within 3" 0.73 against 0.69) and 'no frame below 40"' at its floor.
   * Around a centerpiece and beside a staying piece the same weight (the objects below spread this one). Higher
   * ranks lined (banded) layouts further up, at the cost of the organic ones.
   */
  lines: 5,
  /** Share of facing neighbours at exactly the gap. */
  gaps: 2,
  /**
   * Few frames centred below the low line (`LOW_REACH` under the centerline): 1 less the share of them low
   * over `LOW_SHARE_ZERO`. Counted on the frames alone in every plan kind, at the same weight around a
   * centerpiece and beside a staying piece (`BESIDE_WEIGHTS.low`). Higher ranks knee-height layouts
   * further down the pool, at the cost of the shape terms.
   */
  low: 4,
} as const;

/**
 * The weights around a centerpiece: `SCORE_WEIGHTS` with `height` at the weight it had before the visual-centre
 * term, since there `height` is still the box's centre against the plan's anchor (`FOCAL_HEIGHT_REACH`). Every
 * other term, `low` included, weighs what it does in a region plan.
 */
export const CENTERPIECE_WEIGHTS = { ...SCORE_WEIGHTS, height: 6 } as const;

/**
 * The weights beside a staying piece (plan mode 'beside'). The shape terms are measured on the
 * piece and the frames together, so the same weights ask for one composition with a clean outline.
 * `low` counts here too (frames hung low beside or under a TV are knee height), at its full weight: see below.
 * Two terms only this mode has: `relation`, the frames beside the piece stand against it at its
 * clearance and share its top, bottom or middle line, and `together`, they are one group.
 */
export const BESIDE_WEIGHTS = {
  ...SCORE_WEIGHTS,
  /**
   * The frames' visual centre against the centerline (`BESIDE_HEIGHT_REACH`), as in a region plan and at its weight.
   * It was the piece's and the frames' box centre at 3 (a low TV drew every frame above it, towers included, at
   * more); measured on the frames alone a tower over the TV is off the line too, and this is what lets the level
   * that centres a block on the line (`BESIDE_LEVELS` 2) beat the one standing it on a low TV's bottom line, where
   * `relation` (4) favours the latter. Example room, right of the door: at 5 that block's level 2 won only with the
   * 6" region reach, which let `relation` stand blocks too tall to centre on the floor (lowest bottom of the fixed
   * mix 17" to 9" at 12 frames, 13" to 9" at 18); at 6 with the 13" reach level -1 kept the low frame and within 3"
   * at 12 frames was 0.56. Higher pulls beside layouts onto the line harder, at the cost of the shape terms.
   */
  height: 8,
  /**
   * Frames centred under the low line: the weight it has elsewhere. Task 4 halved it as a stopgap (at 4 a greedy
   * layout that lifted one frame clear of the group ranked into the top five on the default room, TV and 8 frames
   * beside it); with the beside levels and the frames' centre in `height` the top five there hold together at 4,
   * and at 2 right of the door within 3" falls to 0.56 at 12 frames. Higher pushes beside layouts off knee height
   * harder, at the cost of rewarding a frame cut off from the group.
   */
  low: 4,
  /** The frames beside the piece stand against it at its clearance and share its top, bottom or middle line. */
  relation: 4,
  /** Share of the frame area in one group, the frames within a held distance of each other (not through the piece). */
  together: 10,
} as const;

/**
 * `outline` beside a piece: a notch deeper than this share of the composition's size counts no more
 * than one this deep. Deeper than `OUTLINE_DEPTH`: the space a tall block leaves above a wide TV is
 * the composition's outline, and a deep one reads as two things side by side.
 */
export const BESIDE_OUTLINE_DEPTH = 0.5;

/** `relation`: a block beside the piece that misses its line by this many gaps, or stands this many gaps too far off, scores nothing. */
export const RELATION_REACH = 2;

/** `outline`: a notch deeper than this share of the cluster's size counts no more than one this deep. */
export const OUTLINE_DEPTH = 0.2;

/**
 * `lines`: a run of frames on one line that spans at least this share of the cluster's extent is a through-line and
 * earns full credit; a shorter run earns its span squared, and 3 or more frames of mixed heights on a short bottom
 * line count against (shape.ts). The same share is the example-room harness's line between a designed bottom line
 * and an accident. Lower credits shorter runs as designed (a shelf under half the cluster passes); higher asks rows
 * to run the full width before they count.
 */
export const LINE_THROUGH = 0.8;

/** `structure`: rounds of straight cuts allowed: 3 takes apart rows of little stacks, 2 only plain rows of frames. */
export const STRUCTURE_CUTS = 3;

/** `tidy`: frames up to this many gaps apart are neighbours. */
export const NEIGHBOUR_GAPS = 2;

/** `structure`: rows that stop short of the cluster's length by this share of it, on average, score nothing. */
export const STRUCTURE_SHORT = 0.25;

/** `attached` and `straggler`: a neighbour up to this many gaps further off than the gap still holds a frame (a short frame in a centered row). */
export const HELD_SLACK = 1;

/** `straggler`: the worst-held frame scores full marks once this much of one side is covered. Lower forgives a small frame beside a smaller one. */
export const STRAGGLER_SIDES = 0.6;

/** Bounding-box proportions (width : height) that score full marks for `aspect`. */
export const ASPECT_RANGE: readonly [number, number] = [0.8, 2.2];

/** A cluster filling this share of its region on either axis is not marked down for its proportions: the wall forced them. */
export const ASPECT_FORCED = 0.9;

/** `gaps`: a facing neighbour further than this many gaps away is not a neighbour at all. */
export const GAPS_NEAR = 3;

// --- Pool ---------------------------------------------------------------------

/**
 * A greedy layout's score counts at this share when the pool is ranked. Judged by eye, greedy
 * layouts are hangable less often than banded ones with the same score: the score does not see
 * all of what makes them worse. 1 ranks the two kinds on the score alone; lower leaves the greedy
 * layouts as the later shuffles and as the fallback when no banded layout fits.
 */
export const GREEDY_HANDICAP = 0.94;

/**
 * When the pool moves a layout behind another (`centredFirst`), its rank becomes the other's times 1 less this, times
 * its place among those moved: small enough to land right behind it, large enough that float rounding keeps the order.
 */
export const RANK_STEP = 1e-9;

/** Distinct layouts kept, best first. Shuffle cycles through this many at most. */
export const POOL_SIZE = 16;

/**
 * The pool drops layouts with a frame standing apart (pool.ts `heldTogether`) only while this many distinct layouts
 * that hold together are left; with fewer, the others are kept behind them. Higher keeps more Shuffles on a crowded
 * wall, some with a stray frame; lower hides every stray frame at the cost of a pool of one or two.
 */
export const POOL_KEEP = 3;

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
