import type { CanvasTheme } from '../theme';

/** The shadow filter for a piece at least `SHADOW_STEPS`' last step (8") on each side. */
export const PIECE_SHADOW_ID = 'salon-piece-shadow';

/**
 * Piece sizes (wall units, per side) at which the shadow filter's region steps. A filter
 * region is a fraction of the piece's box, but the shadow needs the same absolute room
 * around every piece, so a small piece needs a bigger fraction. Each side of a piece picks
 * the largest step it reaches (the smallest step below 1"), and gets the filter whose region
 * gives a piece that size the whole shadow: the room around a piece is then never short,
 * and at most twice what it needs (below the last step), so no piece filters a big buffer.
 */
export const SHADOW_STEPS = [16, 32, 64, 128] as const;
type Step = (typeof SHADOW_STEPS)[number];
const LAST: Step = SHADOW_STEPS[SHADOW_STEPS.length - 1]!;

function stepFor(size: number): Step {
  let step: Step = SHADOW_STEPS[0];
  for (const s of SHADOW_STEPS) if (size >= s) step = s;
  return step;
}

/** The id of the shadow filter for a piece of this as-hung size. */
export function pieceShadowId(size: { readonly w: number; readonly h: number }): string {
  return shadowIdFor(stepFor(size.w), stepFor(size.h));
}

function shadowIdFor(w: Step, h: Step): string {
  return w === LAST && h === LAST ? PIECE_SHADOW_ID : `${PIECE_SHADOW_ID}-${w}x${h}`;
}

/**
 * The room the shadow needs around a piece, in wall units: past the blur's reach (3σ) on
 * every side, plus the offset on the side it falls to.
 */
export function shadowMargins(theme: CanvasTheme): { side: number; top: number; bottom: number } {
  const reach = 3 * theme.shadowBlur;
  return { side: Math.abs(theme.shadowDx) + reach, top: reach, bottom: Math.max(0, theme.shadowDy) + reach };
}

/** The filter region, as fractions of the piece's box, that holds the whole shadow of a piece `w` by `h`. */
export function shadowRegion(w: number, h: number, theme: CanvasTheme): { x: number; y: number; width: number; height: number } {
  const { side, top, bottom } = shadowMargins(theme);
  return { x: -side / w, y: -top / h, width: 1 + (2 * side) / w, height: 1 + (top + bottom) / h };
}

/** The shadow filters, one per pair of steps, for a `<defs>`. Presentation attributes only (A-29). */
export function PieceShadowFilters({ theme }: { theme: CanvasTheme }) {
  return SHADOW_STEPS.flatMap((w) =>
    SHADOW_STEPS.map((h) => {
      const region = shadowRegion(w, h, theme);
      return (
        <filter key={`${w}x${h}`} id={shadowIdFor(w, h)} x={region.x} y={region.y} width={region.width} height={region.height}>
          <feDropShadow
            dx={theme.shadowDx}
            dy={theme.shadowDy}
            stdDeviation={theme.shadowBlur}
            floodColor={theme.shadowColor}
            floodOpacity={theme.shadowOpacity}
          />
        </filter>
      );
    }),
  );
}
