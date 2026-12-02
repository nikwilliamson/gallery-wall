import { memo } from 'react';
import type { Rect } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY } from '../viewport';

/** Seams are drawn only this many wall-widths out from the wall: past that the floor is plain, and the path stays short. */
const SEAM_REACH = 3;

/**
 * The room the wall stands in (canvas only, never the PNG export): a wood floor from the
 * wall's floor line down, running far past the wall each way so it fills the pane at any
 * zoom, with a hairline seam every `floorSeamSpacing`. It takes no pointer events, so a
 * press on the floor is a press on the empty canvas, as before.
 */
export const RoomLayer = memo(function RoomLayer({ bounds, theme, pxPerUnit }: { bounds: Rect; theme: CanvasTheme; pxPerUnit: number }) {
  // A wall-width, or its height if that is larger, so a tall narrow wall gets as much floor as a wide one.
  const unit = Math.max(bounds.w, bounds.h);
  const reach = theme.roomReach * unit;
  const floorY = flipY(bounds.y, bounds.h);

  const seamDepth = SEAM_REACH * unit;
  const spacing = theme.floorSeamSpacing;
  const first = Math.ceil((bounds.x - seamDepth) / spacing);
  const last = Math.floor((bounds.x + bounds.w + seamDepth) / spacing);
  let seams = '';
  for (let i = first; i <= last; i++) seams += `M${i * spacing} ${floorY}V${floorY + seamDepth}`;

  return (
    <g data-layer="room" pointerEvents="none">
      <rect data-part="floor" x={bounds.x - reach} y={floorY} width={bounds.w + 2 * reach} height={reach} fill={theme.floorFill} />
      <path
        data-part="seams"
        d={seams}
        fill="none"
        stroke={theme.floorSeamStroke}
        strokeOpacity={theme.floorSeamOpacity}
        strokeWidth={theme.floorSeamPx / pxPerUnit}
      />
    </g>
  );
});
