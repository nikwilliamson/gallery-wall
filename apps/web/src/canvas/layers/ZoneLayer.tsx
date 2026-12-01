import type { Rect, Sx } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY, rectToSvg } from '../viewport';

/**
 * The layout zone as a dashed rectangle (UX-2 layer 4), with the faint dashed line at
 * `centerlineHeight` it is centred on. `data-zone` holds the zone in wall coordinates as
 * `x,y,w,h` sixteenths. Nothing is drawn for the zone when there is none.
 */
export function ZoneLayer({
  bounds,
  zone,
  centerlineHeight,
  theme,
  pxPerUnit,
}: {
  bounds: Rect;
  zone: Rect | null;
  centerlineHeight: Sx;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const onWall = centerlineHeight > 0 && centerlineHeight < bounds.h;
  const y = flipY(centerlineHeight, bounds.h);
  const box = zone === null ? null : rectToSvg(zone, bounds.h);
  const fontSize = theme.labelFontPx / pxPerUnit;
  const inset = 6 / pxPerUnit;
  // The label needs the zone to be a little bigger than itself.
  const labelFits = box !== null && box.width * pxPerUnit >= 90 && box.height * pxPerUnit >= 28;

  return (
    <g data-layer="zone" pointerEvents="none">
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
      {zone !== null && box !== null && (
        <>
          <rect
            data-part="zone"
            data-zone={`${zone.x},${zone.y},${zone.w},${zone.h}`}
            {...box}
            fill="none"
            stroke={theme.zoneStroke}
            strokeOpacity={theme.zoneOpacity}
            strokeWidth={theme.zoneStrokePx / pxPerUnit}
            strokeDasharray={theme.zoneDashPx.map((n) => n / pxPerUnit).join(' ')}
          />
          {labelFits && (
            <text
              data-part="zone-label"
              x={box.x + inset}
              y={box.y + inset}
              dominantBaseline="hanging"
              fontSize={fontSize}
              fontFamily={theme.labelFontFamily}
              fill={theme.zoneStroke}
              fillOpacity={theme.zoneOpacity}
            >
              Layout zone
            </text>
          )}
        </>
      )}
    </g>
  );
}
