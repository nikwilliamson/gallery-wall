declare const sxBrand: unique symbol;

/** A length or coordinate in integer sixteenths of an inch. */
export type Sx = number & { readonly [sxBrand]: true };

export const SX_PER_INCH = 16;

export type UnitSystem = 'imperial' | 'metric';

/** Brands an integer as sixteenths. Throws on a non-integer so drift can't enter the model. */
export function sx(n: number): Sx {
  if (!Number.isInteger(n)) throw new RangeError(`Expected whole sixteenths, got ${n}`);
  return n as Sx;
}

/** Converts inches to sixteenths. Throws if the value is not a whole number of sixteenths. */
export function inches(n: number): Sx {
  return sx(n * SX_PER_INCH);
}

/** Converts inches to the nearest sixteenth. */
export function inchesRounded(n: number): Sx {
  return sx(Math.round(n * SX_PER_INCH));
}
