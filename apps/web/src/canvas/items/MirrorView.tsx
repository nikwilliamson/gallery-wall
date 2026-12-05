import { resolveColor } from '../../doc/framing';
import type { MirrorItem } from '../../doc/types';
import { flipY, rectToSvg, type Box } from '../viewport';
import { mirrorGeometry, type Ellipse } from './itemGeometry';
import { Glint, hairline, ItemLabel, type ItemViewProps } from './shared';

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
      {showGlint && <Glint at={at} theme={theme} pxPerUnit={pxPerUnit} />}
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
