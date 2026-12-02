/** Shared builders and checks for the Symmetric tests. Lengths are whole sixteenths unless a name says inches. */
import type { LayoutItem, LayoutOptions, Placement } from '../src';
import { ANCHOR_Y, framesOf, GAP, type Frame } from './salon.helpers';

export const symmetricOpts = (seed = 0, extra: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'symmetric',
  gap: GAP,
  anchorY: ANCHOR_Y,
  seed,
  ...extra,
});

/**
 * Twice the x of the vertical line the frames are exactly mirror-symmetric about, or null when
 * there is none. Symmetric means: every frame is centered on the line, or another frame of the
 * same size sits at the mirrored x and the same y. If such a line exists it is the middle of the
 * bounding box, so that is the only one tested. Frames in the same place count once each.
 */
export function mirrorAxis2(frames: readonly Frame[]): number | null {
  if (frames.length === 0) return null;
  const a2 = Math.min(...frames.map((f) => f.x)) + Math.max(...frames.map((f) => f.x + f.w));
  const key = (x: number, f: Frame): string => `${x},${f.y},${f.w},${f.h}`;
  const count = new Map<string, number>();
  for (const f of frames) count.set(key(f.x, f), (count.get(key(f.x, f)) ?? 0) + 1);
  const mirrored = frames.every((f) => count.get(key(a2 - f.x - f.w, f)) === count.get(key(f.x, f)));
  return mirrored ? a2 : null;
}

/** The frames centered on the axis, and those wholly right of it. */
export function sides(frames: readonly Frame[], a2: number): { center: Frame[]; right: Frame[]; left: Frame[] } {
  return {
    center: frames.filter((f) => 2 * f.x + f.w === a2),
    right: frames.filter((f) => 2 * f.x + f.w > a2),
    left: frames.filter((f) => 2 * f.x + f.w < a2),
  };
}

export const placedFrames = (items: readonly LayoutItem[], placements: readonly Placement[]): Frame[] => framesOf(items, placements);
