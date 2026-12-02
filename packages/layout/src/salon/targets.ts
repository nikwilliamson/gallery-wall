/**
 * Target boxes: the outline each variant tries to fill.
 *
 * The greedy packer has no idea of a finished shape; left alone it grows a blob.
 * A target box gives it one. Frames are charged for sticking out of the target
 * and rewarded for lying on its edges, so the cluster ends up roughly that
 * rectangle. Different variants get different targets, which is where most of
 * the variety between layouts comes from.
 *
 * Region plan: one box whose area is what the frames need (each with half a
 * gap around it, divided by a fill ratio) at a given width-to-height ratio,
 * centered on the plan's axis at the anchor height and kept inside the region.
 *
 * Centerpiece plan: a "side box" that is the obstacle's keep-out plus one
 * column of a given width on each side. It is as tall as the obstacle, so the
 * columns line up with a TV's top and bottom; if that is more than the frames
 * need (a door), it is only as tall as they need, centered on the anchor
 * height. When the two columns cannot hold every frame and the obstacle is short
 * (not a door), a second box is added: a band above the obstacle, as wide as the
 * obstacle and as tall as the tallest left-over frame that fits there. Nothing is planned below a centerpiece:
 * under a TV there is furniture.
 */
import type { LayoutItem } from '../types';
import { ceilQ, clamp, floorQ, grow, right, roundQ, top, type Box } from './box';
import { isShortCenter, type Env, type Fixture, type Plan } from './plan';

/** The area the frames need, each with half a gap around it. */
export function haloArea(items: readonly LayoutItem[], gap: number): number {
  let area = 0;
  for (const it of items) area += (it.w + gap) * (it.h + gap);
  return area;
}

/** Region plan: a box of area `need` and proportions `aspect` (w : h), on the plan's anchor, inside the region. */
export function regionTarget(env: Env, plan: Plan, need: number, aspect: number): Box {
  const { gap, q } = env;
  const r = plan.region;
  // Sized with the half-gap halo on, clipped to the region, then the halo comes off.
  let w = Math.sqrt(need * aspect);
  let h = need / Math.max(1, w);
  if (w > r.w + gap) {
    w = r.w + gap;
    h = need / w;
  }
  if (h > r.h + gap) {
    h = r.h + gap;
    w = Math.min(r.w + gap, need / h);
  }
  w = Math.max(q, floorQ(w - gap, q));
  h = Math.max(q, floorQ(h - gap, q));
  const xLo = ceilQ(r.x, q);
  const yLo = ceilQ(r.y, q);
  const x = clamp(roundQ(plan.axisX - w / 2, q), xLo, Math.max(xLo, floorQ(right(r) - w, q)));
  const y = clamp(roundQ(plan.anchorY - h / 2, q), yLo, Math.max(yLo, floorQ(top(r) - h, q)));
  return { x, y, w, h };
}

/**
 * Centerpiece plan: the side box first, then the band above it if one is needed.
 * `side` is the width of the column on each side; `bySize` are the frames,
 * largest area first.
 */
export function centerTargets(
  env: Env,
  center: Fixture,
  anchorY: number,
  need: number,
  side: number,
  bySize: readonly LayoutItem[],
): Box[] {
  const { zone, gap, q } = env;
  const o = center.box;
  const keepOut = grow(o, center.clearance);
  const s = clamp(side, 0, Math.min(keepOut.x - zone.x, right(zone) - right(keepOut)));
  let y0 = Math.max(o.y, zone.y);
  let y1 = Math.min(top(o), top(zone));
  let band: Box | null = null;
  const columns = 2 * s * (y1 - y0);
  if (columns > need) {
    // More room beside the obstacle than the frames need: a shorter box about the anchor height.
    const h = need / (2 * s);
    const cy = clamp(anchorY, y0 + h / 2, y1 - h / 2);
    y0 = cy - h / 2;
    y1 = cy + h / 2;
  } else {
    // The columns take the largest frames that fit them; the rest go in a row above.
    // Only a short obstacle (a TV) has a band above it; above a door the wall is left bare.
    const bandAllowed = isShortCenter(env, center, bySize);
    let used = 0;
    let tallest = 0;
    const roomAbove = top(zone) - top(keepOut);
    for (const it of bySize) {
      const a = (it.w + gap) * (it.h + gap);
      if (used + a <= columns && it.w <= s) used += a;
      else if (bandAllowed && it.h <= roomAbove) tallest = Math.max(tallest, it.h);
    }
    if (tallest > 0) band = { x: ceilQ(o.x, q), y: ceilQ(top(keepOut), q), w: Math.max(q, floorQ(o.w, q)), h: tallest };
  }
  const ya = ceilQ(y0, q);
  const sideBox: Box = {
    x: ceilQ(keepOut.x - s, q),
    y: ya,
    w: Math.max(q, floorQ(keepOut.w + 2 * s, q)),
    h: Math.max(q, floorQ(y1, q) - ya),
  };
  return band === null ? [sideBox] : [sideBox, band];
}
