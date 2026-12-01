import type { Rect, Sx } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY } from '../viewport';

/**
 * The layout zone and the height it is centred on. For now only the faint dashed line at
 * `centerlineHeight`; the dashed zone rectangle arrives with M1.2.
 */
export function ZoneLayer({
  bounds,
  centerlineHeight,
  theme,
}: {
  bounds: Rect;
  centerlineHeight: Sx;
  theme: CanvasTheme;
}) {
  const onWall = centerlineHeight > 0 && centerlineHeight < bounds.h;
  const y = flipY(centerlineHeight, bounds.h);
  return (
    <g data-layer="zone">
      {onWall && (
        <line
          data-guide="centerline"
          x1={bounds.x}
          x2={bounds.x + bounds.w}
          y1={y}
          y2={y}
          stroke={theme.centerlineStroke}
          strokeWidth={theme.centerlineStrokeWidth}
          strokeDasharray={theme.centerlineDash}
          strokeOpacity={theme.centerlineOpacity}
        />
      )}
    </g>
  );
}
