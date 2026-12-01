import type { Rect } from '../../doc/types';
import type { PlacingPreview } from '../../store/transientStore';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';

export interface SelectionOutline {
  readonly id: string;
  /** What is selected, in wall coordinates. */
  readonly rect: Rect;
}

/**
 * Selection chrome, on top of everything (UX-2 layer 6): an outline around each selected
 * object, and the true-scale ghost of a library piece being dragged onto the wall.
 * Smart guides and gap readouts arrive with M1.6.
 */
export function GuidesLayer({
  outlines,
  placing = null,
  wallHeight,
  theme,
  pxPerUnit,
}: {
  outlines: readonly SelectionOutline[];
  /** A library piece held over the canvas: drawn where it would land. */
  placing?: PlacingPreview | null;
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const offset = theme.selectionOffsetPx / pxPerUnit;
  const ghostBox = placing === null ? null : rectToSvg(placing.rect, wallHeight);
  const ghost = {
    fill: theme.ghostFill,
    fillOpacity: theme.ghostFillOpacity,
    stroke: theme.ghostStroke,
    strokeWidth: theme.ghostStrokePx / pxPerUnit,
    strokeDasharray: theme.ghostDashPx.map((n) => n / pxPerUnit).join(' '),
  };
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
      {placing !== null && ghostBox !== null && (
        <g data-part="placing-ghost" data-piece={placing.pieceId}>
          <rect {...ghostBox} {...ghost} fill={placing.shape === 'rect' ? ghost.fill : 'none'} />
          {placing.shape !== 'rect' && (
            <ellipse
              cx={ghostBox.x + ghostBox.width / 2}
              cy={ghostBox.y + ghostBox.height / 2}
              rx={(placing.shape === 'round' ? Math.min(ghostBox.width, ghostBox.height) : ghostBox.width) / 2}
              ry={(placing.shape === 'round' ? Math.min(ghostBox.width, ghostBox.height) : ghostBox.height) / 2}
              {...ghost}
              strokeDasharray={undefined}
            />
          )}
        </g>
      )}
    </g>
  );
}
