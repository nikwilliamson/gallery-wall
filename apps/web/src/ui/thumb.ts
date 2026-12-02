/** Pixels per sixteenth of an inch in the library: 36" is 50px. */
export const LIBRARY_SCALE = 50 / (36 * 16);

/** A size in sixteenths drawn at `scale` pixels each: whole pixels, no side under `minPx`. */
export function thumbSize(w: number, h: number, scale: number, minPx = 3): { w: number; h: number } {
  return { w: Math.max(minPx, Math.round(w * scale)), h: Math.max(minPx, Math.round(h * scale)) };
}

/** The scale at which the longer side comes to `boxPx`. */
export function fitScale(w: number, h: number, boxPx: number): number {
  const longer = Math.max(w, h);
  return longer > 0 ? boxPx / longer : 0;
}
