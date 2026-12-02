/**
 * The bounds `parseDoc` holds a wall to (`doc/schema.ts`). They are deliberately far
 * beyond any real wall: their job is to keep a damaged or hostile file from reaching code
 * that assumes sane numbers (canvas sizes, the layout engine, the PNG export), not to
 * police what a user may plan. Lengths are whole sixteenths of an inch, like every length
 * in the doc.
 */

const FOOT = 12 * 16;

/** The longest any one thing may be: a wall, a piece, a wall feature, trim. 100 ft. */
export const MAX_LENGTH = 100 * FOOT;

/** How far from the wall's bottom-left corner anything may be placed, either way. 200 ft. */
export const MAX_POSITION = 200 * FOOT;

/** The largest spacing rule: minimum gap, edge margin, fixture clearance, centerline height. 20 ft. */
export const MAX_CONSTRAINT = 20 * FOOT;

/** The widest band round a piece: a frame's moulding, a mat border, a floater frame, a TV's bezel. 10 ft. */
export const MAX_BAND = 10 * FOOT;

/** The largest TV diagonal a doc may hold, in inches. (The inspector's own limit is lower.) */
export const MAX_DIAGONAL_INCHES = 200;

export const MAX_ITEMS = 500;
export const MAX_FIXTURES = 200;
export const MAX_GROUPS = 200;

/** A piece's or wall feature's label, a group's name, the wall's name: characters. */
export const MAX_LABEL_LENGTH = 200;
