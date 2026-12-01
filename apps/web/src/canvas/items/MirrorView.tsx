import { resolveColor } from '../../doc/framing';
import type { MirrorItem } from '../../doc/types';
import { flipY, rectToSvg, type Box } from '../viewport';
import { mirrorGeometry, type Ellipse } from './itemGeometry';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/** How far in from the glass's bounding box the glint starts and ends, as fractions of it. */
const GLINT = { from: 0.24, to: 0.42 } as const;

const boundsOf = (e: Ellipse): Box => ({ x: e.cx - e.rx, y: e.cy - e.ry, w: 2 * e.rx, h: 2 * e.ry });

/**
 * A mirror: a frame ring in the frame colour around pale glass, as a rectangle, a circle
 * inscribed in the bounding box, or an ellipse filling it. Two short diagonal strokes on
 * the glass mark it as a mirror and not an empty frame.
 */
export function MirrorView({ item, ...view }: ItemViewProps & { item: MirrorItem }) {
  const { wallHeight, theme, pxPerUnit } = view;
  const geometry = mirrorGeometry(item);
  const line = hairline(view);
  const frameFill = resolveColor(item.frameColor);
  const glass = geometry.shape === 'rect' ? geometry.glass : boundsOf(geometry.glass);
  const at = rectToSvg(glass, wallHeight);
  const showGlint = Math.min(glass.w, glass.h) * pxPerUnit >= 24;

  return (
    <>
      {geometry.shape === 'rect' ? (
        <>
          <rect data-part="frame" {...rectToSvg(geometry.outer, wallHeight)} fill={frameFill} {...line} />
          <rect data-part="glass" {...at} fill={theme.glassFill} {...line} />
        </>
      ) : (
        <>
          <Round part="frame" shape={geometry.shape} e={geometry.outer} wallHeight={wallHeight} fill={frameFill} line={line} />
          <Round part="glass" shape={geometry.shape} e={geometry.glass} wallHeight={wallHeight} fill={theme.glassFill} line={line} />
        </>
      )}
      {showGlint && (
        <g data-part="glint" stroke={theme.glintStroke} strokeOpacity={theme.glintOpacity} strokeLinecap="round" pointerEvents="none">
          {[0, 0.07].map((shift) => (
            <line
              key={shift}
              x1={at.x + at.width * (GLINT.from + shift)}
              y1={at.y + at.height * (GLINT.to + shift)}
              x2={at.x + at.width * (GLINT.to + shift)}
              y2={at.y + at.height * (GLINT.from + shift)}
              strokeWidth={(shift === 0 ? 2 : 1.25) / pxPerUnit}
            />
          ))}
        </g>
      )}
      {/* Under the glint, in the lower part of the glass, where a round mirror is still wide. */}
      <ItemLabel
        label={item.label}
        box={{ x: glass.x + glass.w * 0.12, y: glass.y + glass.h * 0.14, w: glass.w * 0.76, h: glass.h * 0.36 }}
        {...view}
      />
    </>
  );
}

function Round({
  part,
  shape,
  e,
  wallHeight,
  fill,
  line,
}: {
  part: 'frame' | 'glass';
  shape: 'round' | 'oval';
  e: Ellipse;
  wallHeight: number;
  fill: string;
  line: ReturnType<typeof hairline>;
}) {
  const cy = flipY(e.cy, wallHeight);
  return shape === 'round' ? (
    <circle data-part={part} cx={e.cx} cy={cy} r={e.rx} fill={fill} {...line} />
  ) : (
    <ellipse data-part={part} cx={e.cx} cy={cy} rx={e.rx} ry={e.ry} fill={fill} {...line} />
  );
}
