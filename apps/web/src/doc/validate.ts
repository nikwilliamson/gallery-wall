/**
 * Checks on values typed into the wall, trim, fixture and item fields. Each returns a sentence
 * for the user, or null when the value is fine. Sign checks happen earlier, when the text
 * is parsed (`parseSize`, `parseDistance`); these are the checks that need the wall.
 */
import { MIN_AREA_SIDE } from './areas';
import { formatDocLength } from './display';
import { normalizeHex, openingFor, type Rotation, type Size } from './framing';
import { maxCornerRadius } from './objects';
import { maxBracketInset } from './shelves';
import { MAX_BAND, MAX_CONSTRAINT, MAX_DIAGONAL_INCHES, MAX_LENGTH, MAX_POSITION } from './limits';
import { diagonalFromOuter, MAX_TV_DIAGONAL, TV_UTILITY_NAMES, tvOuterSize, tvScreenOf, tvUtilityFits, type TvUtility } from './tv';
import { leavesWall } from './offWall';
import { sx } from '@salon/geometry';
import type { MatSpec, Rect, Sx, UnitSystem, Wall } from './types';

export type Check = (value: Sx) => string | null;

/** What is being checked against the wall, for the message. */
export interface CheckContext {
  /** The wall as a rect (`wallBounds`). */
  readonly wall: Rect;
  readonly unit: UnitSystem;
}

const high = ({ wall, unit }: CheckContext): string => formatDocLength(wall.h, unit);
const wide = ({ wall, unit }: CheckContext): string => formatDocLength(wall.w, unit);

// ── The bounds every saved wall is held to (`doc/limits.ts`) ──────

/**
 * What a typed length is: the size of something or a distance (`length`: up to 100 ft), a
 * coordinate (`position`: within 200 ft of the wall's corner either way), one of the wall's
 * spacing rules (`spacing`: up to 20 ft) or a band round a piece, like moulding, a mat
 * border or a bezel (`band`: up to 10 ft).
 */
export type LengthKind = 'length' | 'position' | 'spacing' | 'band';

const KIND_MAX: Record<LengthKind, number> = { length: MAX_LENGTH, position: MAX_POSITION, spacing: MAX_CONSTRAINT, band: MAX_BAND };

/**
 * The bound on a typed length of this kind. These are the limits a saved wall is checked
 * against when it is opened (`parseDoc`), so every length field applies this before any
 * other check: a value past it must never reach the doc, or the wall would not open again.
 */
export function checkLimit(kind: LengthKind, unit: UnitSystem): Check {
  const max = KIND_MAX[kind];
  const most = formatDocLength(sx(max), unit);
  return (value) => {
    if (Math.abs(value) <= max) return null;
    return kind === 'position' ? `That is too far from the wall: enter at most ${most} either way` : `That is too big: enter at most ${most}`;
  };
}

/**
 * Where a typed distance would put something (`PositionFields`): all of it has to stay
 * within 200 ft of the wall's corner along the axis that was typed. The distance itself is
 * not what is bounded, since it may be measured to the far edge or the centre. The whole
 * rect is held inside, not just its corner, because the rect may be a group's: every piece
 * in it has its own corner somewhere between the group's two edges.
 */
export function checkPositionLimit(axis: 'x' | 'y', unit: UnitSystem): (to: Rect) => string | null {
  const most = formatDocLength(sx(MAX_POSITION), unit);
  return (to) => {
    const low = to[axis];
    const high = low + (axis === 'x' ? to.w : to.h);
    return low >= -MAX_POSITION && high <= MAX_POSITION ? null : `That is too far from the wall: stay within ${most} of its corner`;
  };
}

/** Baseboard height, crown depth, chair rail height: trim cannot be taller than the wall. */
export function checkTrimHeight(name: string, ctx: CheckContext): Check {
  return (value) => (value > ctx.wall.h ? `${name} cannot be taller than the wall (${high(ctx)})` : null);
}

/**
 * The wall's height, checked against its trim the way trim is checked against the wall
 * (`checkTrimHeight`): the baseboard, the chair rail (or wainscot) and the crown each have
 * to fit under the ceiling. Without it, lowering the wall could leave trim taller than it.
 */
export function checkWallHeight(trim: Wall['trim'], unit: UnitSystem): Check {
  const { baseboard, chairRail, crown } = trim;
  const parts: Array<{ name: string; size: Sx }> = [
    ...(baseboard === null ? [] : [{ name: 'its baseboard', size: baseboard.height }]),
    ...(chairRail === null ? [] : [{ name: chairRail.mode === 'rail' ? 'its chair rail' : 'its wainscot', size: chairRail.height }]),
    ...(crown === null ? [] : [{ name: 'its crown', size: crown.depth }]),
  ];
  return (value) => {
    // The tallest one that does not fit: fixing that one fixes the message.
    const tallest = parts.filter((part) => part.size > value).sort((a, b) => b.size - a.size)[0];
    return tallest === undefined ? null : `The wall cannot be lower than ${tallest.name} (${formatDocLength(tallest.size, unit)})`;
  };
}

/**
 * A wall feature's typed position (G6): where it would be, casing included (`outer`), has to
 * be wholly on the wall. `name` is the feature's own name; `cased` says its casing counts.
 */
export function checkFeatureOnWall(name: string, cased: boolean, ctx: CheckContext): (outer: Rect) => string | null {
  const with_ = cased ? ', casing included' : '';
  return (outer) => {
    const leaves = leavesWall(outer, ctx.wall);
    if (leaves === null) return null;
    return leaves === 'x'
      ? `That puts ${name} off the wall. It has to stay between the wall's two ends (${wide(ctx)} apart)${with_}.`
      : `That puts ${name} off the wall. It has to stay between the floor and the ceiling (${high(ctx)})${with_}.`;
  };
}

/** A chair rail band cannot be thicker than the rail is high. */
export function checkRailThickness(railHeight: Sx, unit: UnitSystem): Check {
  return (value) =>
    value > railHeight ? `The rail cannot be thicker than its height (${formatDocLength(railHeight, unit)})` : null;
}

/** A door, window or fixture cannot be wider than the wall. `name` is "A door", "A window"… */
export function checkWidthFits(name: string, ctx: CheckContext): Check {
  return (value) => (value > ctx.wall.w ? `${name} cannot be wider than the wall (${wide(ctx)})` : null);
}

/** A door, window or fixture cannot be taller than the wall. */
export function checkHeightFits(name: string, ctx: CheckContext): Check {
  return (value) => (value > ctx.wall.h ? `${name} cannot be taller than the wall (${high(ctx)})` : null);
}

/** A circle has to fit the wall both ways. */
export function checkDiameterFits(name: string, ctx: CheckContext): Check {
  const limit = Math.min(ctx.wall.w, ctx.wall.h);
  return (value) => (value > limit ? `${name} cannot be bigger than the wall (${wide(ctx)} × ${high(ctx)})` : null);
}

/** Casing wider than the opening it frames is a typo, not a door. */
export function checkCasing(openingWidth: Sx, unit: UnitSystem): Check {
  return (value) =>
    value > openingWidth ? `Casing cannot be wider than the opening (${formatDocLength(openingWidth, unit)})` : null;
}

/** An area's width (`'w'`) or height (`'h'`): at least `MIN_AREA_SIDE`, and no bigger than the wall that way. */
export function checkAreaSide(axis: 'w' | 'h', ctx: CheckContext): Check {
  return (value) => {
    if (value < MIN_AREA_SIDE) return `An area is at least ${formatDocLength(MIN_AREA_SIDE, ctx.unit)} each way`;
    if (axis === 'w' && value > ctx.wall.w) return `An area cannot be wider than the wall (${wide(ctx)})`;
    if (axis === 'h' && value > ctx.wall.h) return `An area cannot be taller than the wall (${high(ctx)})`;
    return null;
  };
}

/** The centerline has to be on the wall. */
export function checkCenterline(ctx: CheckContext): Check {
  return (value) => (value >= ctx.wall.h ? `The centerline has to be below the ceiling (${high(ctx)})` : null);
}

/** Gaps and margins: anything up to the wall's smaller side. */
export function checkSpacing(ctx: CheckContext): Check {
  const limit = Math.min(ctx.wall.w, ctx.wall.h);
  return (value) => (value > limit ? `That is bigger than the wall (${wide(ctx)} × ${high(ctx)})` : null);
}

/** A frame as it would be with the typed value applied. */
export interface FrameTrial {
  readonly outer: Size;
  readonly frameWidth: Sx;
  readonly mat: MatSpec | null;
  /** Which way up the frame hangs; the mat turns with it. Left out: unrotated. */
  readonly rotation?: Rotation;
}

/**
 * Moulding and mat have to leave something to look at (ITEM-2). `apply` builds the frame the
 * typed value would give; `what` names the field for the message: "that width", "a mat that wide".
 */
export function checkLeavesOpening(what: string, apply: (value: Sx) => FrameTrial): Check {
  return (value) => {
    const { outer, frameWidth, mat, rotation } = apply(value);
    if (openingFor(outer, frameWidth, mat, rotation) !== null) return null;
    return mat === null ? `The moulding leaves no opening at ${what}` : `The moulding and mat leave no opening at ${what}`;
  };
}

/**
 * A band all the way round (a mirror's frame, a floater frame plus its gap) has to leave a
 * middle. `apply` gives the piece's size and the band's full width for the typed value.
 */
export function checkBandFits(message: string, apply: (value: Sx) => { size: Size; band: number }): Check {
  return (value) => {
    const { size, band } = apply(value);
    return 2 * band >= Math.min(size.w, size.h) ? message : null;
  };
}

/** A typed custom colour: the `#rrggbb` to store, or a sentence saying what is wrong with it. */
export function parseHexColor(input: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = normalizeHex(input);
  return value === null ? { ok: false, error: 'Enter a hex colour like #8a6f4d' } : { ok: true, value };
}

// ── TVs ───────────────────────────────────────────────────────────

/** What is behind the TV, for a message: "the outlet", "the cable box". */
const behind = (utility: TvUtility): string => `the ${TV_UTILITY_NAMES[utility.kind].toLowerCase()}`;

/**
 * A typed TV diagonal, in inches: above zero, at most 150", and big enough that what is
 * marked behind the TV still fits inside its outline. `aspect` is the screen's shape.
 */
export function checkTvDiagonal(bezel: Sx, aspect: number, utility: TvUtility | null): (diagonalInches: number) => string | null {
  return (diagonal) => {
    if (!Number.isFinite(diagonal) || diagonal <= 0) return 'Enter a diagonal greater than zero';
    if (diagonal > MAX_TV_DIAGONAL) return `A TV cannot be bigger than ${MAX_TV_DIAGONAL}"`;
    const outer = tvOuterSize(diagonal, bezel, aspect);
    if (tvScreenOf(outer.w, outer.h, bezel) === null) return 'Enter a bigger diagonal';
    if (utility !== null && (utility.offset.w > outer.w || utility.offset.h > outer.h)) return `A TV that small doesn't cover ${behind(utility)}`;
    return null;
  };
}

/** Said when a typed width, height or bezel would leave a screen bigger than any saved wall may hold. */
const TV_TOO_BIG = `That makes the screen bigger than ${MAX_DIAGONAL_INCHES}" corner to corner`;

/**
 * A TV's width or height has to leave a screen inside the bezel, one no bigger than 200"
 * corner to corner (the diagonal follows the outline), and still cover what is marked behind it.
 */
export function checkTvSide(bezel: Sx, utility: TvUtility | null, apply: (value: Sx) => Size): Check {
  return (value) => {
    const outer = apply(value);
    if (tvScreenOf(outer.w, outer.h, bezel) === null) return 'The bezel leaves no screen at that size';
    if (diagonalFromOuter(outer.w, outer.h, bezel) > MAX_DIAGONAL_INCHES) return TV_TOO_BIG;
    if (utility !== null && (utility.offset.w > outer.w || utility.offset.h > outer.h)) return `A TV that small doesn't cover ${behind(utility)}`;
    return null;
  };
}

/** A bezel has to leave a screen, and not one over 200" (a thinner bezel on a locked TV means more screen). `apply` gives the TV's outline with the typed bezel. */
export function checkTvBezel(apply: (bezel: Sx) => Size | null): Check {
  return (value) => {
    const outer = apply(value);
    if (outer === null || tvScreenOf(outer.w, outer.h, value) === null) return 'A bezel that wide leaves no screen';
    return diagonalFromOuter(outer.w, outer.h, value) > MAX_DIAGONAL_INCHES ? TV_TOO_BIG : null;
  };
}

/**
 * What is behind the TV has to be behind it: the marker must lie within the TV's outline.
 * `apply` gives the marker's rect (from the TV's left and bottom edges) for the typed value.
 */
export function checkTvUtility(utility: TvUtility, outer: Size, unit: UnitSystem, apply: (value: Sx) => Rect): Check {
  return (value) => {
    if (tvUtilityFits(apply(value), outer)) return null;
    const name = TV_UTILITY_NAMES[utility.kind];
    const { w, h } = utility.offset;
    const room = `${formatDocLength(outer.w, unit)} × ${formatDocLength(outer.h, unit)}`;
    return `${name} (${formatDocLength(w, unit)} × ${formatDocLength(h, unit)}) has to stay behind the TV (${room})`;
  };
}

// ── Objects and shelves ───────────────────────────────────────────

/** A rounded rectangle's corners can be no rounder than half its shorter side. */
export function checkCornerRadius(size: Size, unit: UnitSystem): Check {
  const limit = maxCornerRadius(size);
  return (value) => (value > limit ? `The radius cannot be more than half the shorter side (${formatDocLength(limit, unit)})` : null);
}

/** A shelf's outer brackets are set in from its ends, and must not meet in the middle. */
export function checkBracketInset(length: Sx, unit: UnitSystem): Check {
  const limit = maxBracketInset(length);
  return (value) => (value > limit ? `The brackets would meet: at most ${formatDocLength(limit, unit)} on a shelf this long` : null);
}
