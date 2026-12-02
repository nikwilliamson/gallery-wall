import { memo } from 'react';
import { cueShapes, SCALE_CUE_NAMES, SCALE_CUE_SIZE, type ScaleCueKind } from '../scaleCue';
import type { CanvasTheme } from '../theme';
import { flipY } from '../viewport';

/**
 * The scale cue (WALL-6): a 6' person or a sofa standing on the floor, drawn in front of
 * the wall and behind the gallery pieces, in one faint flat colour so it never competes
 * with them. It is a picture only: nothing selects it and nothing collides with it. In
 * edit mode it can be dragged along the floor, which the canvas handles
 * (`useScaleCueDrag`); `data-kind="scale-cue"` is what that looks for.
 */
export const ScaleCueLayer = memo(function ScaleCueLayer({
  kind,
  x,
  wallHeight,
  interactive,
  theme,
  pxPerUnit,
}: {
  kind: ScaleCueKind;
  /** The cue's left edge, in wall units from the wall's left corner. */
  x: number;
  wallHeight: number;
  /** Edit mode: the cue shows a sideways-move cursor. */
  interactive: boolean;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const size = SCALE_CUE_SIZE[kind];
  const paint = {
    fill: theme.scaleCueFill,
    // The sofa is an outline drawing: its parts are told apart by a hairline. The person is one flat shape.
    stroke: kind === 'sofa' ? theme.scaleCueStroke : 'none',
    strokeWidth: theme.scaleCueStrokePx / pxPerUnit,
  };
  return (
    <g data-layer="scale-cue">
      <g
        data-kind="scale-cue"
        data-cue={kind}
        data-x={x}
        data-width={size.w}
        data-height={size.h}
        // One opacity for the whole figure, so overlapping parts do not show through each other.
        opacity={theme.scaleCueOpacity}
        cursor={interactive ? 'ew-resize' : undefined}
        pointerEvents={interactive ? undefined : 'none'}
      >
        <title>{`${SCALE_CUE_NAMES[kind]}, for scale. Drag to move it along the floor.`}</title>
        {cueShapes(kind).map((shape, i) =>
          shape.kind === 'ellipse' ? (
            <ellipse key={i} cx={x + shape.cx} cy={flipY(shape.cy, wallHeight)} rx={shape.rx} ry={shape.ry} {...paint} />
          ) : (
            <rect key={i} x={x + shape.x} y={flipY(shape.y + shape.h, wallHeight)} width={shape.w} height={shape.h} rx={shape.r} {...paint} />
          ),
        )}
      </g>
    </g>
  );
});
