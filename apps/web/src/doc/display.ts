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
