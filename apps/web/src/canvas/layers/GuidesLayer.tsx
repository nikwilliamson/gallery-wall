import type { Rect } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';

export interface SelectionOutline {
  readonly id: string;
  /** What is selected, in wall coordinates. */
  readonly rect: Rect;
}

/**
 * Selection chrome, on top of everything (UX-2 layer 6): an outline around each selected
 * object. Smart guides and gap readouts arrive with M1.4 and M1.6.
 */
export function GuidesLayer({
  outlines,
  wallHeight,
  theme,
  pxPerUnit,
}: {
  outlines: readonly SelectionOutline[];
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const offset = theme.selectionOffsetPx / pxPerUnit;
  return (
    <g data-layer="guides" pointerEvents="none">
      {outlines.map(({ id, rect }) => {
        const box = rectToSvg(rect, wallHeight);
        return (
          <rect
            key={id}
            data-selection-for={id}
            x={box.x - offset}
            y={box.y - offset}
            width={box.width + 2 * offset}
            height={box.height + 2 * offset}
            fill="none"
            stroke={theme.selectionStroke}
            strokeWidth={theme.selectionStrokePx / pxPerUnit}
          />
        );
      })}
    </g>
  );
}
