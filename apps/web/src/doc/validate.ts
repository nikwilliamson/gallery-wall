/**
 * Checks on values typed into the wall, trim and fixture fields. Each returns a sentence
 * for the user, or null when the value is fine. Sign checks happen earlier, when the text
 * is parsed (`parseSize`, `parseDistance`); these are the checks that need the wall.
 */
import { formatDocLength } from './display';
import type { Rect, Sx, UnitSystem } from './types';

export type Check = (value: Sx) => string | null;

/** What is being checked against the wall, for the message. */
export interface CheckContext {
  /** The wall as a rect (`wallBounds`). */
  readonly wall: Rect;
  readonly unit: UnitSystem;
}

const high = ({ wall, unit }: CheckContext): string => formatDocLength(wall.h, unit);
const wide = ({ wall, unit }: CheckContext): string => formatDocLength(wall.w, unit);

/** Baseboard height, crown depth, chair rail height: trim can't be taller than the wall. */
export function checkTrimHeight(name: string, ctx: CheckContext): Check {
  return (value) => (value > ctx.wall.h ? `${name} can't be taller than the wall (${high(ctx)})` : null);
}

/** A chair rail band can't be thicker than the rail is high. */
export function checkRailThickness(railHeight: Sx, unit: UnitSystem): Check {
  return (value) =>
    value > railHeight ? `The rail can't be thicker than its height (${formatDocLength(railHeight, unit)})` : null;
}

/** A door, window or fixture can't be wider than the wall. `name` is "A door", "A window"… */
export function checkWidthFits(name: string, ctx: CheckContext): Check {
  return (value) => (value > ctx.wall.w ? `${name} can't be wider than the wall (${wide(ctx)})` : null);
}

/** A door, window or fixture can't be taller than the wall. */
export function checkHeightFits(name: string, ctx: CheckContext): Check {
  return (value) => (value > ctx.wall.h ? `${name} can't be taller than the wall (${high(ctx)})` : null);
}

/** A circle has to fit the wall both ways. */
export function checkDiameterFits(name: string, ctx: CheckContext): Check {
  const limit = Math.min(ctx.wall.w, ctx.wall.h);
  return (value) => (value > limit ? `${name} can't be bigger than the wall (${wide(ctx)} × ${high(ctx)})` : null);
}

/** Casing wider than the opening it frames is a typo, not a door. */
export function checkCasing(openingWidth: Sx, unit: UnitSystem): Check {
  return (value) =>
    value > openingWidth ? `Casing can't be wider than the opening (${formatDocLength(openingWidth, unit)})` : null;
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
