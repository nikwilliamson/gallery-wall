import { liftAt, type LiftProfile } from '@salon/layout';
import { sx } from '@salon/geometry';
import { memo } from 'react';
import type { Rect, Sx } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY } from '../viewport';

/**
 * The faint dashed line at `centerlineHeight` (UX-2 layer 4): the height an arrangement is
 * centred on. Nothing is drawn when that height is not on the wall.
 *
 * With a `liftProfile` (a wall with stairs, when arrangements follow them) the line is a
 * polyline at `baseHeight + centerlineHeight + lift(x)`: where a climbing arrangement is
 * centred. `liftProfile` is the profile of `liftProfile(doc, stairs)`, and `baseHeight` the
 * stairs' own.
 */
export const CenterlineLayer = memo(function CenterlineLayer({
  bounds,
  centerlineHeight,
  baseHeight = sx(0),
  liftProfile,
  theme,
}: {
  bounds: Rect;
  centerlineHeight: Sx;
  baseHeight?: Sx;
  liftProfile?: LiftProfile;
  theme: CanvasTheme;
}) {
  // An empty profile lifts nothing: the straight line.
  if (liftProfile?.length === 0) liftProfile = undefined;
  const onWall = centerlineHeight > 0 && centerlineHeight < bounds.h;
  const style = {
    stroke: theme.centerlineStroke,
    strokeWidth: theme.centerlineStrokeWidth,
    strokeDasharray: theme.centerlineDash,
    strokeOpacity: theme.centerlineOpacity,
  };
  const right = bounds.x + bounds.w;
  const xs = liftProfile === undefined ? [] : [bounds.x, ...liftProfile.map(([x]) => x).filter((x) => x > bounds.x && x < right), right];
  return (
    <g data-layer="centerline" pointerEvents="none">
      {onWall && liftProfile === undefined && (
        <line data-guide="centerline" x1={bounds.x} x2={right} y1={flipY(centerlineHeight, bounds.h)} y2={flipY(centerlineHeight, bounds.h)} {...style} />
      )}
      {onWall && liftProfile !== undefined && (
        <polyline
          data-guide="centerline"
          points={xs.map((x) => `${x},${flipY(baseHeight + centerlineHeight + liftAt(liftProfile, x), bounds.h)}`).join(' ')}
          fill="none"
          {...style}
        />
      )}
    </g>
  );
});
