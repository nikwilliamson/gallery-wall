import { SX_PER_INCH, type Sx, type UnitSystem } from './units';

export interface FormatLengthOptions {
  system: UnitSystem;
  /** Finest imperial fraction shown. Ignored for metric. Defaults to 8. */
  denominator?: 8 | 16;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Formats sixteenths for display.
 *
 * Imperial: fractional inches with a reduced fraction and a trailing `"` (`57 1/4"`, `3/8"`,
 * `57"`), never feet. Rounding to the chosen denominator is half away from zero.
 * Metric: whole millimetres (`1448 mm`).
 */
export function formatLength(v: Sx, opts: FormatLengthOptions): string {
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);

  if (opts.system === 'metric') {
    // 25.4 / 16 === 127 / 80, kept as integers so the product is exact before rounding.
    const mm = Math.round((abs * 127) / (SX_PER_INCH * 5));
    return `${mm === 0 ? '' : sign}${mm} mm`;
  }

  const denominator = opts.denominator ?? 8;
  const parts = Math.round((abs * denominator) / SX_PER_INCH);
  if (parts === 0) return '0"';

  const whole = Math.floor(parts / denominator);
  const numerator = parts % denominator;
  if (numerator === 0) return `${sign}${whole}"`;

  const divisor = gcd(numerator, denominator);
  const fraction = `${numerator / divisor}/${denominator / divisor}`;
  return whole === 0 ? `${sign}${fraction}"` : `${sign}${whole} ${fraction}"`;
}
