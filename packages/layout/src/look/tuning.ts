/**
 * The settings of Arrange's looks (Mixed, and the looks that follow), in one place. Lengths are sixteenths of an inch.
 * Each says what it trades off.
 */

/**
 * Weight of each term of `scoreLook` (look/score.ts): even gaps, few lines through rows, few twins in line, the largest
 * piece near the centerline, and how much of its region the arrangement spans. Lines and twins lead with the centre,
 * so a look reads least like a table while still hanging on the line.
 */
export const LOOK_WEIGHTS = { gapEven: 2, lines: 3, twins: 3, centre: 3, coverage: 2 } as const;
/** How far past the gap two facing pieces may sit and still count as evenly spaced (3/4"): higher forgives more stretch and vertical slack. */
export const LOOK_GAP_EVEN = 12;
/** Most distinct layouts Shuffle walks, per region: more variety, more work per request. */
export const LOOK_POOL_SIZE = 16;
/** Orders of the pieces Mixed partitions into rows: the canonical order, then seeded shuffles of it. More varies the pool more, slower. */
export const MIXED_ORDERS = 6;
/** The seed of those shuffles (the Shuffle seed only picks from the pool): changing it changes every pool. */
export const MIXED_ORDER_SEED = 0x313d;
/** Rotations of each interleaving a row tries for joints that miss the row below's: more misses more often, slower. */
export const MIXED_ROW_ROTATIONS = 6;
/** Candidate positions Salon's greedy placer may weigh for one leftover piece in one region: more finds a spot more often, slower. */
export const LEFTOVER_EVALUATIONS = 20_000;
/** Shares the search may weigh to leave fewer pieces out of a spread's rows (look/search.ts `searchShares`): more fits fuller walls, slower. */
export const SHARE_SEARCH_EVALUATIONS = 3000;
/** Orders a yes-or-no fit test of a region tries (the pool tries all MIXED_ORDERS): more finds a fit more often, slower. */
export const MIXED_FIT_ORDERS = 2;
/** Changes the share search may make that leave as much out as before, to get past a dead end: more fits fuller walls, slower. */
export const SHARE_SEARCH_SIDEWAYS = 200;
/** Roomy panels the largest piece is tried in, each a starting share of its own (look/search.ts `stripsFirst`): more fits fuller walls, slower. */
export const LOOK_LARGEST_TRIES = 3;
/** Quick arrangements a failure's questions may ask between them (salon/fit.ts `explainFailure`): more answers more of them, slower to fail. */
export const LOOK_FIT_CALLS = 4;
/**
 * What one run of a look (Mixed, Organic) may spend, by count: new fit questions (each weighs a region's candidates) and leftover passes
 * (each runs Salon's greedy placer over the leftovers). The example room's full fill needs over 4,000 questions (4,000
 * is too few) and no passes. Higher fits fuller walls; lower fails sooner when nothing fits.
 */
export const LOOK_FIT_BUDGET = 6_000;
export const LOOK_LEFTOVER_PASSES = 40;
/** The same for each quick run a failure's questions ask (LOOK_FIT_CALLS of them): lower fails sooner, answering fewer questions. */
export const LOOK_QUICK_FIT_BUDGET = 1_000;
export const LOOK_QUICK_LEFTOVER_PASSES = 10;
/** Orders of the blocks Organic shares among the anchors' sides: the canonical order, then seeded shuffles of it. More varies the pool more, slower. */
export const ORGANIC_ORDERS = 6;
/** The seed of those shuffles (the Shuffle seed only picks from the pool): changing it changes every pool. */
export const ORGANIC_ORDER_SEED = 0x0a9c;
/** Orders a yes-or-no fit test of a region tries (the pool tries all ORGANIC_ORDERS): more finds a fit more often, slower. */
export const ORGANIC_FIT_ORDERS = 2;
/**
 * The longest horizontal line through the gaps an Organic layout may have, as a share of its width (look/organic.ts
 * `rowLineShare`): lower keeps further from rows, but fits fewer layouts. Below the 60% a row reads at, for margin.
 */
export const ORGANIC_LINE_SHARE = 0.55;
/** How far apart, in gaps, the stacks either side of the anchors may be set up and down to stagger their joints: more staggers more, at the cost of a less even block. */
export const ORGANIC_SHIFT_GAPS = 2;
/** Orders of a tier's blocks tried for joints that miss the tier below's: more misses more often, slower. */
export const ORGANIC_TIER_ROTATIONS = 4;
/** Pieces a region needs before a second anchor joins the largest: fewer anchors small groups too. */
export const ORGANIC_TWO_ANCHORS_FROM = 5;
/**
 * Padded density (the pieces' (w+gap)(h+gap) over the clear panels' (w+gap)(h+gap); a full fill reads about 0.93)
 * above which a run whose pieces all have a
 * place (`LayoutItem.at`) goes straight to swaps (look/swap.ts): a wall that full cannot be laid out afresh at the same
 * gap. Lower swaps sooner and fresher layouts seldomer.
 */
export const LOOK_SWAP_DENSITY = 0.85;
/** Swap variants a run makes (one when quick): more varies Shuffle more, slower. */
export const LOOK_SWAP_VARIANTS = 48;
/**
 * Room for a piece without a place that fits no hole (look/swap.ts `chained`): it takes the slot of a piece whose room
 * fits it, and that piece goes to a hole or in turn takes another slot, up to this many moves deep.
 */
export const LOOK_CHAIN_DEPTH = 3;
/** Moves tried for each such piece (once a run, not per variant), at every depth together: more finds room more often, slower. */
export const LOOK_CHAIN_TRIES = 100;
/** Swaps tried per piece in each variant: more moves more pieces, slower. */
export const LOOK_SWAP_TRIES = 8;
/** The seed of the swaps (the Shuffle seed only picks from the pool): changing it changes every swap pool. */
export const LOOK_SWAP_SEED = 0x5a4b;
/** Candidates an Organic region's pool is chosen from (the first found): more varies the pool more; a region of many pieces finds thousands, slowly. */
export const ORGANIC_POOL_CANDIDATES = 96;
/** Seeded orders of the pieces into cells that Grid's pool tries, besides today's and the banded ones: more varies Shuffle more, slower. */
export const GRID_ORDERS = 16;
/** The seed of those orders (the Shuffle seed only picks from the pool): changing it changes every Grid pool. */
export const GRID_ORDER_SEED = 0x6a1d;
/** Seeded orders that alternate sizes that Row's pool tries, besides today's: more varies Shuffle more, slower. */
export const ROW_ORDERS = 16;
/** The seed of those orders (the Shuffle seed only picks from the pool): changing it changes every Row pool. */
export const ROW_ORDER_SEED = 0x7b0e;
/** Closed blocks (closed.ts): of the cheapest joins each step, how many are chosen among (higher varies Shuffle more, closing less well). */
export const CLOSED_CHOICE = 3;
/** The steps the closing limits widen through, as multiples of Fill's LOOSE_STRETCH.organic and LOOSE_RAGGED, when no join closes: higher closes more sets, with gaps and edges less even. */
export const CLOSED_LOOSEN = [1, 2, 3] as const;
/** The most parts a row or column of a closed block takes before each more costs a join: Fill's blocks are rows of two or three. */
export const CLOSED_ROW_MOST = 3;
/** How many seeds a region's closed blocks are tried with, and after how many failing from the first it gives up. */
export const CLOSED_TRIES = 48;
export const CLOSED_GIVE_UP = 4;
/** When blocks no longer close, how far (in gaps) a block may then hang short of its neighbour, centred, step by step: the last lets every set join. */
export const CLOSED_OPEN = [0.5, 1, 2, 4, Infinity] as const;
/** The widest and tallest shape (width over height) a closed group aims at, whatever its region's: the group takes the region's shape within these. */
export const CLOSED_SHAPE = [0.6, 2.2] as const;
/** How far past the group's size at its shape (its pieces' area, each with a gap round it) a closed block may grow, per joining step (closing, then open): lower keeps the group nearer the wall's shape, closing fewer sets at first. */
export const CLOSED_GROW = [1.1, 1.1, 1.1, 1.15, 1.25, 1.4, 1.6, Infinity] as const;
/** The fewest closed layouts a region keeps for Shuffle, taking looser closings when the least loosened are fewer. */
export const CLOSED_KEEP = 8;
/** How many joins closing tries at each step before backing up further (the search's breadth), and how many steps one closing may take in all: more closes more tight sets, slower when none does. */
export const CLOSED_BRANCH = 6;
export const CLOSED_NODES = 400;
/** The most frames a stack in a Mixed row holds (closed.ts): Fill's stacks are two or three high. */
export const CLOSED_STACK_MOST = 3;
