import { SX_PER_INCH, sx, type Sx, type UnitSystem } from './units';

export type ParseLengthResult = { ok: true; value: Sx } | { ok: false; error: string };

const MM_PER_INCH = 25.4;
const SX_PER_MM = SX_PER_INCH / MM_PER_INCH;

/** Sixteenths per one of each accepted unit, keyed by every spelling we accept. */
const UNIT_FACTORS: ReadonlyMap<string, number> = new Map([
  ['"', SX_PER_INCH],
  ['in', SX_PER_INCH],
  ['inch', SX_PER_INCH],
  ['inches', SX_PER_INCH],
  ['mm', SX_PER_MM],
  ['cm', SX_PER_MM * 10],
  ['m', SX_PER_MM * 1000],
]);

const SX_PER_FOOT = SX_PER_INCH * 12;

// Between the whole number and the fraction: whitespace, or one hyphen with nothing round
// it (`57-1/4`). A spaced hyphen (`5 - 1/2`) reads as a subtraction, so it is not accepted.
const MIXED_OR_FRACTION = /^(?:(\d+)(?:\s+|-))?(\d+)\s*\/\s*(\d+)/;
const LOOSE_HYPHEN = /^\d+\s*-[\s-]*\d+\s*\//;
const LOOSE_HYPHEN_ERROR = 'Write a mixed number as 5 1/2 or 5-1/2, with no spaces around the hyphen';
const DECIMAL = /^(?:\d+\.?\d*|\.\d+)/;
const FEET_UNIT = /^(?:feet|foot|ft|')/;
const INCH_UNIT_OR_NOTHING = /^(?:"|inches|inch|in)?$/;

type NumberRead = { ok: true; value: number; rest: string } | { ok: false; error: string };

/** Reads one unsigned number (mixed fraction, fraction or decimal) off the front of `s`. */
function readNumber(s: string): NumberRead {
  const frac = MIXED_OR_FRACTION.exec(s);
  if (!frac && LOOSE_HYPHEN.test(s)) return { ok: false, error: LOOSE_HYPHEN_ERROR };
  if (frac) {
    const denominator = Number(frac[3]);
    if (denominator === 0) return { ok: false, error: 'A fraction cannot have a zero denominator' };
    const whole = Number(frac[1] ?? 0);
    return {
      ok: true,
      value: whole + Number(frac[2]) / denominator,
      rest: s.slice(frac[0].length).trim(),
    };
  }
  const dec = DECIMAL.exec(s);
  if (dec) return { ok: true, value: Number(dec[0]), rest: s.slice(dec[0].length).trim() };
  return { ok: false, error: `Expected a number but found "${s}"` };
}

function normalise(input: string): string {
  return input
    .replace(/[′‘’]/g, "'")
    .replace(/[″“”]|''/g, '"')
    .replace(/−/g, '-')
    .trim()
    .toLowerCase();
}

/** Total length in (unrounded) sixteenths, or an error message. */
function readSixteenths(s: string, system: UnitSystem): number | string {
  const first = readNumber(s);
  if (!first.ok) return first.error;

  const feet = FEET_UNIT.exec(first.rest);
  if (feet) {
    const total = first.value * SX_PER_FOOT;
    // Allow `4' 9"`, `4'9"` and the builder's `4'-9"`.
    const after = first.rest.slice(feet[0].length).replace(/^\s*-?\s*/, '');
    if (after === '') return total;
    const second = readNumber(after);
    if (!second.ok) return second.error;
    if (!INCH_UNIT_OR_NOTHING.test(second.rest)) {
      return `Expected inches after feet but found "${second.rest}"`;
    }
    return total + second.value * SX_PER_INCH;
  }

  if (first.rest === '') {
    return first.value * (system === 'imperial' ? SX_PER_INCH : SX_PER_MM);
  }
  const factor = UNIT_FACTORS.get(first.rest);
  if (factor === undefined) return `Unrecognised unit "${first.rest}"`;
  return first.value * factor;
}

/**
 * Parses a typed length into sixteenths of an inch.
 *
 * Input with an explicit unit (`57 1/4"`, `4' 9 1/4"`, `4ft 9in`, `145 cm`, `1450mm`, `1.45 m`)
 * is read in that unit whatever `system` is. A bare number or fraction (`57 1/4`, `57.25`,
 * `57-1/4`, `3/8`) is read in the `system` default: inches for imperial, millimetres for metric.
 *
 * The result is rounded to the nearest sixteenth (half away from zero), so `57.3` and all metric
 * input are accepted and quantised rather than rejected.
 *
 * Negative values (a single leading `-`) parse successfully: this function only reads lengths,
 * and callers decide whether a negative size or coordinate is allowed.
 *
 * Never throws; failures come back as `{ ok: false, error }` with a human-readable message.
 */
export function parseLength(input: string, system: UnitSystem): ParseLengthResult {
  let s = normalise(input);
  if (s === '') return { ok: false, error: 'Enter a length' };

  let sign = 1;
  if (s.startsWith('-') || s.startsWith('+')) {
    if (s.startsWith('-')) sign = -1;
    s = s.slice(1).trim();
  }

  const sixteenths = readSixteenths(s, system);
  if (typeof sixteenths === 'string') return { ok: false, error: sixteenths };

  const rounded = Math.round(sixteenths);
  if (!Number.isSafeInteger(rounded)) return { ok: false, error: 'That length is too large' };
  return { ok: true, value: sx(rounded === 0 ? 0 : sign * rounded) };
}
