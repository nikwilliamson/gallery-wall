import { SX_PER_INCH, sx, type Sx } from '@salon/geometry';
import type { Violation } from '@salon/layout';

export type RowAlign = 'center' | 'top' | 'bottom';

/** Control values as typed in the form. */
export interface ParamText {
  readonly gap: string;
  readonly anchorY: string;
  readonly rowAlign: RowAlign;
  readonly seed: string;
  readonly seeds: string;
}

export interface Params {
  readonly gap: Sx;
  readonly anchorY: Sx;
  readonly rowAlign: RowAlign;
  readonly seed: number;
  /** How many consecutive seeds to run, starting at `seed`. */
  readonly seeds: number;
}

/** Seed 0 is Salon's best-ranked layout; Grid and Row ignore the seed. */
export const DEFAULT_PARAMS: ParamText = { gap: '2', anchorY: '57', rowAlign: 'center', seed: '0', seeds: '1' };
export const MAX_SEEDS = 64;

export type ParamsResult =
  | { readonly ok: true; readonly value: Params }
  | { readonly ok: false; readonly error: string };

function inchesField(text: string, label: string): Sx | string {
  const n = text.trim() === '' ? NaN : Number(text);
  if (!Number.isFinite(n) || n < 0) return `${label} must be a number of inches, zero or more.`;
  return sx(Math.round(n * SX_PER_INCH));
}

function intField(text: string, label: string, min: number, max: number): number | string {
  const n = text.trim() === '' ? NaN : Number(text);
  if (!Number.isInteger(n) || n < min || n > max) return `${label} must be a whole number from ${min} to ${max}.`;
  return n;
}

/** Inch inputs are rounded to the nearest sixteenth. */
export function parseParams(text: ParamText): ParamsResult {
  const gap = inchesField(text.gap, 'Gap');
  if (typeof gap === 'string') return { ok: false, error: gap };
  const anchorY = inchesField(text.anchorY, 'Anchor Y');
  if (typeof anchorY === 'string') return { ok: false, error: anchorY };
  const seed = intField(text.seed, 'Seed', 0, 0xffffffff);
  if (typeof seed === 'string') return { ok: false, error: seed };
  const seeds = intField(text.seeds, 'Seeds', 1, MAX_SEEDS);
  if (typeof seeds === 'string') return { ok: false, error: seeds };
  return { ok: true, value: { gap, anchorY, rowAlign: text.rowAlign, seed, seeds } };
}

/** Sixteenths as decimal inches, e.g. 40 -> `2.5"`. */
export function fmtInches(v: number): string {
  return `${Number((v / SX_PER_INCH).toFixed(4))}"`;
}

export function describeViolation(v: Violation): string {
  switch (v.kind) {
    case 'missing':
      return `${v.id} was not placed`;
    case 'unknown':
      return `${v.id} was placed but is not an item`;
    case 'duplicate':
      return `${v.id} was placed more than once`;
    case 'outside-zone':
      return `${v.id} is outside the zone`;
    case 'item-gap':
      return v.separation < 0
        ? `${v.a} and ${v.b} overlap by ${fmtInches(-v.separation)}`
        : `${v.a} and ${v.b} are only ${fmtInches(v.separation)} apart`;
    case 'obstacle-clearance':
      return v.separation < 0
        ? `${v.id} overlaps ${v.obstacle} by ${fmtInches(-v.separation)}`
        : `${v.id} is only ${fmtInches(v.separation)} from ${v.obstacle}`;
  }
}

/** Ids of the items to draw in the violation color. */
export function violatingIds(violations: readonly Violation[]): Set<string> {
  const ids = new Set<string>();
  for (const v of violations) {
    if (v.kind === 'item-gap') ids.add(v.a).add(v.b);
    else ids.add(v.id);
  }
  return ids;
}

export function badgeText(violationCount: number): string {
  if (violationCount === 0) return '0 overlaps';
  return violationCount === 1 ? '1 violation' : `${violationCount} violations`;
}

/** Which of Salon's ranked layouts a result is, e.g. `layout 3 of 16`. Empty for modes that have only one. */
export function variantLabel(variants: { readonly index: number; readonly count: number } | undefined): string {
  return variants === undefined ? '' : `layout ${variants.index + 1} of ${variants.count}`;
}

/**
 * True when an earlier run in the list already shows the same ranked layout: Salon's seeds wrap
 * around at the pool size, so a contact sheet longer than the pool repeats itself.
 */
export function isRepeat(
  variantIndexes: ReadonlyArray<number | undefined>,
  position: number,
): boolean {
  const mine = variantIndexes[position];
  return mine !== undefined && variantIndexes.indexOf(mine) < position;
}
