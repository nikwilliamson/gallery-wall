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
export const MAX_AREAS = 20;

/** A piece's or wall feature's label, a group's name, the wall's name: characters. */
export const MAX_LABEL_LENGTH = 200;

/** The longest photo a frame may carry, as the characters of its data URL: about 1.5 MB of picture. */
export const MAX_PHOTO_LENGTH = 2_000_000;

/** The counts `parseDoc` caps. A wall over any of them is saved but will not open again. */
export interface CountedDoc {
  readonly items: Readonly<Record<string, unknown>>;
  readonly fixtures: Readonly<Record<string, unknown>>;
  readonly groups: Readonly<Record<string, unknown>>;
  readonly areas: Readonly<Record<string, unknown>>;
}

/** How many more of something may be added on top of what the doc holds. */
export interface Adding {
  items?: number;
  fixtures?: number;
  groups?: number;
  areas?: number;
}

/**
 * One sentence for each count that `doc`, plus what is about to be added, would take past
 * what the schema allows; empty when it fits. The sentences are for the user.
 */
export function limitProblems(doc: CountedDoc, adding: Adding = {}): string[] {
  const counts: Array<[number, number, string]> = [
    [Object.keys(doc.items).length + (adding.items ?? 0), MAX_ITEMS, 'pieces'],
    [Object.keys(doc.fixtures).length + (adding.fixtures ?? 0), MAX_FIXTURES, 'wall features'],
    [Object.keys(doc.groups).length + (adding.groups ?? 0), MAX_GROUPS, 'groups'],
    [Object.keys(doc.areas).length + (adding.areas ?? 0), MAX_AREAS, 'areas'],
  ];
  return counts.filter(([n, max]) => n > max).map(([, max, what]) => `A wall holds at most ${max} ${what}.`);
}

/**
 * Whether `doc` (plus `adding`, if given) is within the counts the schema will accept when
 * the wall is next opened. The app must check this before a commit that adds pieces, wall
 * features or groups: autosave writes whatever the store holds, and a wall saved over a
 * limit is refused by `parseDoc` on the next load, which the user sees as a damaged wall.
 */
export function withinLimits(doc: CountedDoc, adding: Adding = {}): boolean {
  return limitProblems(doc, adding).length === 0;
}

const HELD: ReadonlyArray<[keyof CountedDoc, number, string]> = [
  ['items', MAX_ITEMS, 'pieces'],
  ['fixtures', MAX_FIXTURES, 'wall features'],
  ['groups', MAX_GROUPS, 'groups'],
  ['areas', MAX_AREAS, 'areas'],
];

/**
 * What to tell the user when adding `adding` to `doc` would take a count past its limit:
 * "A wall can hold up to 500 pieces. Remove some before adding more." Null when it fits.
 * Every action that adds pieces, wall features, groups or areas asks this first and,
 * given a sentence, adds nothing and shows it (`uiStore.notice`). Only what is being added
 * is looked at: a wall that is somehow over a limit already can still be added to in the
 * others.
 */
export function addingProblem(doc: CountedDoc, adding: Adding): string | null {
  for (const [name, max, what] of HELD) {
    const more = adding[name] ?? 0;
    if (more > 0 && Object.keys(doc[name]).length + more > max) return `A wall can hold up to ${max} ${what}. Remove some before adding more.`;
  }
  return null;
}

/** The same question about a doc that was worked out whole (a duplicate, a new group): `next` is `doc` with things added. */
export function growthProblem(doc: CountedDoc, next: CountedDoc): string | null {
  const more = (name: keyof CountedDoc): number => Math.max(0, Object.keys(next[name]).length - Object.keys(doc[name]).length);
  return addingProblem(doc, { items: more('items'), fixtures: more('fixtures'), groups: more('groups'), areas: more('areas') });
}

/** Said when a copy or a move would land further from the wall than a saved wall may hold anything. */
export const TOO_FAR_NOTICE = 'That would put a piece more than 200 ft from the wall’s corner. Bring it closer first.';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A coordinate the schema accepts: within `MAX_POSITION` of the wall's corner, either way. */
export function positionWithinLimits(at: { readonly x: number; readonly y: number }): boolean {
  return Math.abs(at.x) <= MAX_POSITION && Math.abs(at.y) <= MAX_POSITION;
}

/** A rect the schema accepts for a piece or a wall feature: its corner near enough, each side from 1/16" to `MAX_LENGTH`. */
export function rectWithinLimits(r: Box): boolean {
  return positionWithinLimits(r) && r.w >= 1 && r.h >= 1 && r.w <= MAX_LENGTH && r.h <= MAX_LENGTH;
}

/** `n` held within `MAX_POSITION` of the wall's corner. */
export function clampPosition(n: number): number {
  return Math.max(-MAX_POSITION, Math.min(MAX_POSITION, n));
}
