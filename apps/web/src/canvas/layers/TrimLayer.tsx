import { memo, useId } from 'react';
import { trimBands, trimIsKeepOut } from '../../doc/selectors';
import type { Wall } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY, rectToSvg } from '../viewport';

/**
 * Baseboard, crown and chair rail or wainscot, drawn to scale from `wall.trim`.
 * Each band is a fill plus a line along every edge that is not the floor or the ceiling.
 * Trim that counts as a keep-out carries a light diagonal hatch (`data-keep-out="true"`),
 * so it can be told from trim that pieces may hang over.
 */
export const TrimLayer = memo(function TrimLayer({
  wall,
  wallHeight,
  theme,
  pxPerUnit,
}: {
  wall: Wall;
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  // An id safe to use in `url(#…)` here and after the SVG is serialized.
  const hatchId = `keep-out-hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const spacing = theme.keepOutHatchSpacingPx / pxPerUnit;
  const bands = trimBands(wall).map((band) => ({ ...band, keepOut: trimIsKeepOut(wall, band.kind) }));

  return (
    <g data-layer="trim">
      {bands.some((b) => b.keepOut) && (
        <defs>
          <pattern
            id={hatchId}
            patternUnits="userSpaceOnUse"
            width={spacing}
            height={spacing}
            patternTransform="rotate(45)"
          >
            <line
              x1={0}
              x2={0}
              y1={0}
              y2={spacing}
              stroke={theme.keepOutHatchStroke}
              strokeOpacity={theme.keepOutHatchOpacity}
              strokeWidth={(theme.keepOutHatchWidthPx * 2) / pxPerUnit}
            />
          </pattern>
        </defs>
      )}
      {bands.map(({ kind, rect, keepOut }) => {
        const top = rect.y + rect.h;
        const edges = [rect.y > 0 ? rect.y : null, top < wallHeight ? top : null];
        return (
          <g key={kind} data-trim={kind} data-keep-out={keepOut}>
            <rect
              {...rectToSvg(rect, wallHeight)}
              fill={kind === 'wainscot' ? theme.wainscotFill : theme.trimFill}
              fillOpacity={kind === 'wainscot' ? theme.wainscotOpacity : 1}
            />
            {keepOut && <rect data-part="keep-out-hatch" {...rectToSvg(rect, wallHeight)} fill={`url(#${hatchId})`} />}
            {edges.map(
              (y) =>
                y !== null && (
                  <line
                    key={y}
                    x1={rect.x}
                    x2={rect.x + rect.w}
                    y1={flipY(y, wallHeight)}
                    y2={flipY(y, wallHeight)}
                    stroke={theme.trimStroke}
                    strokeWidth={theme.trimStrokeWidth}
                  />
                ),
            )}
          </g>
        );
      })}
    </g>
  );
});
