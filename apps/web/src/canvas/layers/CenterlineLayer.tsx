import { memo } from 'react';
import type { Rect, Sx } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY } from '../viewport';

/**
 * The faint dashed line at `centerlineHeight` (UX-2 layer 4): the height an arrangement is
 * centred on. Nothing is drawn when that height is not on the wall.
 */
export const CenterlineLayer = memo(function CenterlineLayer({ bounds, centerlineHeight, theme }: { bounds: Rect; centerlineHeight: Sx; theme: CanvasTheme }) {
  const onWall = centerlineHeight > 0 && centerlineHeight < bounds.h;
  const y = flipY(centerlineHeight, bounds.h);
  return (
    <g data-layer="centerline" pointerEvents="none">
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
});
