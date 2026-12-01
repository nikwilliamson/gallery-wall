import { trimBands } from '../../doc/selectors';
import type { Wall } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY, rectToSvg } from '../viewport';

/**
 * Baseboard, crown and chair rail or wainscot, drawn to scale from `wall.trim`.
 * Each band is a fill plus a line along every edge that is not the floor or the ceiling.
 */
export function TrimLayer({ wall, wallHeight, theme }: { wall: Wall; wallHeight: number; theme: CanvasTheme }) {
  return (
    <g data-layer="trim">
      {trimBands(wall).map(({ kind, rect }) => {
        const top = rect.y + rect.h;
        const edges = [rect.y > 0 ? rect.y : null, top < wallHeight ? top : null];
        return (
          <g key={kind} data-trim={kind}>
            <rect
              {...rectToSvg(rect, wallHeight)}
              fill={kind === 'wainscot' ? theme.wainscotFill : theme.trimFill}
              fillOpacity={kind === 'wainscot' ? theme.wainscotOpacity : 1}
            />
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
}
