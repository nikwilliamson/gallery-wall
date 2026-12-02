/** How a doc's lengths are shown to and read from the user. Pure; shared by every panel and readout. */
import { formatLength, parseLength, type ParseLengthResult } from '@salon/geometry';
import type { Sx, UnitSystem } from './types';

/**
 * Formats a stored length in the doc's display unit. Imperial shows sixteenths, so the
 * text is exactly the stored value and an input always shows what was saved (A-5).
 */
export function formatDocLength(value: Sx, unit: UnitSystem): string {
  return formatLength(value, { system: unit, denominator: 16 });
}

/** `width × height`, each in the doc's display unit. */
export function formatDocSize(width: Sx, height: Sx, unit: UnitSystem): string {
  return `${formatDocLength(width, unit)} × ${formatDocLength(height, unit)}`;
}

/**
 * Parses a typed size (a width, a height). A bare number is read in `unit`.
 * Zero and negative values are rejected, as is anything that rounds to zero.
 */
export function parseSize(input: string, unit: UnitSystem): ParseLengthResult {
  const parsed = parseLength(input, unit);
  if (!parsed.ok) return parsed;
  if (parsed.value <= 0) return { ok: false, error: 'Enter a size greater than zero' };
  return parsed;
}

/**
 * Parses a typed distance or position (a gap, a margin, a distance from the left corner).
 * Like `parseSize`, but zero is allowed.
 */
export function parseDistance(input: string, unit: UnitSystem): ParseLengthResult {
  const parsed = parseLength(input, unit);
  if (!parsed.ok) return parsed;
  if (parsed.value < 0) return { ok: false, error: 'Enter a value that is not negative' };
  return parsed;
}

/**
 * Parses a typed coordinate (an item's left or bottom edge). Any length is allowed, negative
 * included: a piece may hang past the wall's corner, and that is flagged, not refused (A-7).
 */
export function parsePosition(input: string, unit: UnitSystem): ParseLengthResult {
  return parseLength(input, unit);
}

/** A fixture or preset's size as text: `36" × 80"`, or `5 1/2" dia.` for a circle. */
export function formatShapeSize(shape: 'rect' | 'circle', width: Sx, height: Sx, unit: UnitSystem): string {
  return shape === 'circle' ? `${formatDocLength(width, unit)} dia.` : formatDocSize(width, height, unit);
}

/**
 * The wall in a sentence, for the canvas image's accessible name: its name and size, then
 * how many pieces are on it and how many of those have a collision warning. An empty wall
 * is just its name and size.
 */
export function describeWall(name: string, width: Sx, height: Sx, unit: UnitSystem, pieces: number, colliding: number): string {
  const wall = `${name}: wall ${formatDocLength(width, unit)} wide by ${formatDocLength(height, unit)} high`;
  if (pieces <= 0) return wall;
  const count = `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}`;
  return colliding <= 0 ? `${wall}, ${count}` : `${wall}, ${count}, ${colliding} with a collision warning`;
}
