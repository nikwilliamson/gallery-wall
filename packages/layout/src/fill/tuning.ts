/**
 * The fill's settings, in one place. Lengths are sixteenths of an inch. Each says what it trades off.
 */
import { sx, type Sx } from '@salon/geometry';

/**
 * The floor line the app passes as `floorY` (24" above the floor) when the person picks "Above 24"": no added frame
 * hangs lower, so a fill stops where furniture, skirting and feet begin. Lower fills further down the wall. By default
 * the app sends none, and the engine applies no default itself.
 */
export const FILL_FLOOR_DEFAULT: Sx = sx(384);
/** The frame cap the fill harness runs at (the app sends only the pieces the wall has left): higher fills big walls with more, smaller frames and costs more. */
export const FILL_ADDITIONS_DEFAULT = 40;
/** Share of a space's capacity a fill aims to cover: higher packs tighter, lower leaves more wall showing. */
export const TARGET_COVERAGE = { mosaic: 0.8, salon: 0.55 } as const;
/** Most a mosaic gap may stretch to close a column (3/8" extra per gap): higher closes more columns, less evenly. */
export const STRETCH_MAX = 6;
/** Long side below which a size is small (must equal the app's catalogue, checked in Task 12): moves sizes between bands. */
export const SIZE_BAND_SMALL_BELOW = 224;
/** Long side above which a size is large: moves sizes between the medium and large bands. */
export const SIZE_BAND_LARGE_ABOVE = 384;
/** How much each band counts toward each size preference: steeper curves honour the preference more strictly. */
export const PREFERENCE_WEIGHTS = {
  smaller: { small: 1, medium: 0.35, large: 0.1 },
  medium: { small: 0.35, medium: 1, large: 0.35 },
  larger: { small: 0.1, medium: 0.25, large: 1 },
} as const;
/** How far the largest piece's centre may sit from the centerline before `centre` reaches 0: lower pulls it in harder. */
export const CENTRE_REACH = 192;
/** How far below the centerline the low line sits: lower lets large frames hang nearer the floor. */
export const LOW_REACH = 288;
/** Long side from which a frame counts as large for the low line: lower lets fewer frames hang low. */
export const LOW_LARGE_SIDE = 256;
/** Share of the space height under which a cluster touching the ceiling line is penalised: higher penalises taller clusters too. */
export const CEILING_SPAN = 0.8;
/** Products offering a size from which it scores full `offers`: higher favours common sizes more. */
export const OFFERS_PLENTY = 4;
/** Weight of each term in the score, per style: coverage leads so a timid fill scores badly. */
export const FILL_WEIGHTS = {
  mosaic: { coverage: 10, gapEven: 3, composition: 4, lines: 2, preference: 7, cost: 1, offers: 1 },
  salon: { coverage: 10, gapEven: 2, composition: 5, lines: 3, preference: 3, cost: 1, offers: 1 },
} as const;
/** Most distinct fills Shuffle walks: more variety, more work per request. */
export const FILL_POOL_SIZE = 16;
/** The generators' fixed seed (the Shuffle seed only picks from the pool): changing it changes every pool. */
export const FILL_GENERATOR_SEED = 0xf111;
/** Two fills whose frames all sit within this of each other count as the same: higher makes the pool more varied. */
export const SAME_FILL_TOLERANCE = 16;
/** Mosaic candidates generated per request: more finds better fills, slower. */
export const MOSAIC_CANDIDATES = 96;
/** Most clear panels a mosaic tiles: more covers awkward walls (strips beside and above doors), slower and busier. */
export const MOSAIC_MAX_PANELS = 12;
/** Every how many columns a large cell may span two: lower breaks the grid more often. */
export const MOSAIC_SPAN_EVERY = 3;
/** Narrowest slot in a mosaic band as a share of its height, and shortest band as a share of the tallest: higher drops thin fillers, narrows more outlines. */
export const MOSAIC_SLOT_ASPECT = 0.35;
/** Shortest side of a mosaic panel other than the largest (8"): a strip this thin beside or above a door still takes a column or row of frames. Lower fills thinner strips, with more single columns. */
export const MOSAIC_PANEL_MIN_SIDE = 128;
/** Most slack either side of the smallest size a panel's shorter side must have (2"; the gap when that is less): higher makes wide-gap fills skip thinner strips. */
export const MOSAIC_PANEL_SLACK = 32;
/** Shortest the menu slots beside owned frames may be, as a share of their band (they hang from its top line): lower closes more bands beside owned frames, with more bare wall under the slots. */
export const MOSAIC_SIDE_SHORTEST = 0.6;
/** Narrowest the row of menu slots under a shorter owned frame may be, as a share of the frame's width: lower fills more such holes, with narrower rows. */
export const MOSAIC_UNDER_NARROWEST = 0.75;
/** Long side under which a frame is tiny (6"): no row is only tiny frames. Higher keeps more small frames out of rows. */
export const MOSAIC_TINY_BELOW = 96;
/**
 * Long side under which a size is left out of the mosaic, per size preference (10", 6", 6"), unless no other size fits
 * the space. 'smaller' wants every frame under 14" alike, so without its higher floor 5x7s tile the wall as a ruler.
 * Higher gives fewer, larger frames.
 */
export const MOSAIC_SMALLEST = { smaller: 160, medium: 96, larger: 96 } as const;
/** Band stacks drawn per panel per candidate, the largest outline kept: more covers better, slower. */
export const MOSAIC_STACK_TRIES = 6;
/** Anchor pieces a dense salon starts from, per preference: more anchors, fewer small frames. */
export const SALON_ANCHORS = { smaller: 1, medium: 1, larger: 2 } as const;
/** Share of the target coverage the anchors take: higher gives bolder anchors and fewer frames. */
export const SALON_ANCHOR_SHARE = 0.45;
/** Most frames a dense salon arranges: higher fills larger walls, slower. */
export const SALON_MAX_FRAMES = 48;
/** Rounds of drop-and-re-run when the set does not fit: more rounds fit more, slower. */
export const SALON_ROUNDS = 4;
/** Rounds of closing pockets after arranging: more rounds pack tighter, slower. */
export const SALON_CLOSE_ROUNDS = 2;
/** What a point of `gridness` costs a candidate under each looser look: higher leads the pool with less regular hangs, at some cost in coverage. */
export const LOOK_GRID_WEIGHT = { mixed: 6, organic: 10 } as const;
/** Candidates generated per request under the looser looks: more finds better fills, slower. */
export const LOOSE_CANDIDATES = 32;
/** Step between the widths and heights a section, tier or block may take (1"): lower closes more walls exactly, slower. */
export const LOOSE_STEP = 16;
/** Widest a section of an organic panel may be (88"): higher lets tier lines run further before they break. */
export const LOOSE_SECTION_MAX = 1408;
/** Tallest tier of an organic section (64") and widest block of a tier (48"): higher allows larger groups, slower. */
export const LOOSE_TIER_MAX = 1024;
export const LOOSE_BLOCK_MAX = 768;
/** Narrowest a block may be as a share of its tier's height: higher drops tall thin columns of small frames. */
export const LOOSE_BLOCK_ASPECT = 0.45;
/** What organic aims a section's width, a tier's height and a block's width at, per size preference: larger gives bigger groups and frames. */
export const LOOSE_TARGETS = {
  smaller: { section: 640, tier: 352, block: 240 },
  medium: { section: 800, tier: 480, block: 336 },
  larger: { section: 960, tier: 640, block: 448 },
} as const;
/** How much a pick the same as the last one counts, and one the same as the one before that (or as one in the row below): lower repeats less, closes fewer lengths the preferred way. */
export const LOOSE_REPEAT = 0.08;
export const LOOSE_REPEAT_NEAR = 0.4;
/** Share of slots that take a stack when a single frame would also close them, per look: higher breaks row lines more often. */
export const LOOSE_STACK_SHARE = { mixed: 0.3, organic: 0.45 } as const;
/** Share of organic blocks one frame can fill that take that frame, and how much such a block's width is favoured: higher gives more large anchors. */
export const LOOSE_ANCHOR_SHARE = 0.6;
export const LOOSE_ANCHOR_PULL = 2;
/** Most a gap may stretch to close a cut under each looser look: higher lets larger frames close more lengths, with gaps less even. */
export const LOOSE_STRETCH = { mixed: 6, organic: 10 } as const;
/**
 * How much narrower than its column a frame in a column one frame wide may be, and how much shorter than its slot a
 * single frame in a row (3/4", centred): higher gives columns and rows more sizes, with edges less even. Without it a
 * tall row under 'mixed' has only the one or two sizes of its exact height, and fills with stacks of small frames.
 */
export const LOOSE_RAGGED = 12;
/** A panel side or a block width under this (18") is thin: two frames across it would both be small, so one is preferred. Higher gives more single rows and columns, with more wall left beside them. */
export const LOOSE_THIN = 288;
/** How near the best outline (by what it covers) another must come for a candidate to take it instead: lower varies Shuffle's fills more, covering a little less. */
export const LOOSE_OUTLINE_NEAR = 0.9;
/**
 * Under each preference, a panel side under this is thin to its outline (as LOOSE_THIN is to a block): one frame may
 * span it, a little short, where any closing that needs two frames across counts for less. Under 'larger' (40") two
 * large frames do not fit across such a side with a gap between, so it would otherwise fill with pairs of medium ones.
 */
export const LOOSE_THIN_OUTLINE = { smaller: 288, medium: 288, larger: 640 } as const;
/** Share of thin blocks wide enough for two frames that are tiled as a column of single frames all the same: higher gives fewer pairs of small frames. */
export const LOOSE_COLUMN_SHARE = 0.6;
/**
 * Long side under which a size is left out of the looser looks, per size preference (10", 7.5" and 14"): higher gives
 * fewer, larger frames and leaves more corners bare. Under 'larger' it is the small band's edge (SIZE_BAND_SMALL_BELOW):
 * a looser look cuts most of a wall into stacks of rows, which small sizes otherwise fill, so "Mostly larger" hung mostly
 * small frames. Without them, those stacks take medium and large ones, and close the wall better.
 */
export const LOOSE_SMALLEST = { smaller: 160, medium: 120, larger: 224 } as const;
/** Long side, in gaps, under which a size is also left out of the looser looks (at a 6" gap, under 12"): higher keeps small frames out of wide-gap fills, and leaves more corners bare. */
export const LOOSE_SMALLEST_GAPS = 2.5;
/** Lengths this close (1/2") read as the same when the looser looks avoid repeats: higher treats more sizes as one. */
export const LOOSE_ALIKE = 8;
/** Share of a panel's area its frames must cover without the smallest sizes; under it the panel is tiled again with them: higher brings small frames back more often. */
export const LOOSE_BARE = 0.35;
/**
 * How far a focal frame's centre (`focal`, under 'organic') may sit from the space's centre across and from the centerline
 * up and down (4"): where an obstacle or the space's edge keeps it off the exact centre, it may move this far and no
 * further, else the next largest size is tried. Higher keeps larger focal frames on awkward walls, less centred.
 */
export const FOCAL_REACH: Sx = sx(64);
/** Shortest a frame in a single row (`maxRows: 1`, under 'mixed') may be, as a share of the row's height: lower varies the row's heights more, with shorter frames beside tall ones. */
export const LINE_SHORTEST = 0.6;
/** Row heights a single row tries, drawn in turn, before its panel is left bare: more fills awkward panels more often, slower. */
export const LINE_TRIES = 3;
