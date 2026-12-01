import { memo } from 'react';
import type { Rect } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';

/**
 * The wall itself: filled with the wall colour and outlined. The outline is drawn just
 * outside the wall, so the coloured surface is exactly the wall's size and later layers
 * (trim, fixtures at the floor) never paint over it.
 */
export const WallLayer = memo(function WallLayer({ bounds, color, theme }: { bounds: Rect; color: string; theme: CanvasTheme }) {
  const surface = rectToSvg(bounds, bounds.h);
  const half = theme.wallStrokeWidth / 2;
  return (
    <g data-layer="wall">
      <rect data-part="surface" {...surface} fill={color} />
      <rect
        data-part="outline"
        x={surface.x - half}
        y={surface.y - half}
        width={surface.width + theme.wallStrokeWidth}
        height={surface.height + theme.wallStrokeWidth}
        fill="none"
        stroke={theme.wallStroke}
        strokeWidth={theme.wallStrokeWidth}
      />
    </g>
  );
});
