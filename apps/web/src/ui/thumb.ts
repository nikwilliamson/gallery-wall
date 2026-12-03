/** Pixels per sixteenth of an inch in the library: 36" is 50px. */
export const LIBRARY_SCALE = 50 / (36 * 16);

/** A size in sixteenths drawn at `scale` pixels each: whole pixels, no side under `minPx`. */
export function thumbSize(w: number, h: number, scale: number, minPx = 3): { w: number; h: number } {
  return { w: Math.max(minPx, Math.round(w * scale)), h: Math.max(minPx, Math.round(h * scale)) };
}

/** A Layers row's thumbnail slot: the largest piece on the wall fills it along its longer side. */
export const ROW_THUMB_PX = 20;
/** No row's thumbnail is shorter than this along its longer side, however small its piece. */
export const ROW_THUMB_MIN_PX = 7;
/** Nor thinner than this along its shorter side (a shelf's board). */
const ROW_THUMB_THIN_PX = 3;

/**
 * A Layers row's thumbnail size, to one scale for the whole wall: the piece whose longer side
 * is `largest` (sixteenths) comes to `ROW_THUMB_PX`, and a smaller piece comes out smaller, so
 * a 5 × 7 beside a 24 × 36 looks the smaller. The longer side goes with the square root of
 * the piece's share of the largest (its area's share, for pieces of one shape): in plain
 * proportion, one big piece (a TV) would bring every frame down to the minimum, all alike.
 * A tiny piece is brought up to `ROW_THUMB_MIN_PX` along its longer side, keeping its shape.
 */
export function rowThumbSize(w: number, h: number, largest: number): { w: number; h: number } {
  const longer = Math.max(w, h);
  if (longer <= 0 || largest <= 0) return { w: ROW_THUMB_MIN_PX, h: ROW_THUMB_MIN_PX };
  const long = Math.min(ROW_THUMB_PX, Math.max(ROW_THUMB_MIN_PX, Math.round(Math.sqrt(longer / largest) * ROW_THUMB_PX)));
  const short = Math.max(ROW_THUMB_THIN_PX, Math.round((Math.min(w, h) / longer) * long));
  return w >= h ? { w: long, h: short } : { w: short, h: long };
}
