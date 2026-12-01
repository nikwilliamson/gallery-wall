import { resolveColor } from '../../doc/framing';
import type { CanvasItem } from '../../doc/types';
import { rectToSvg } from '../viewport';
import { canvasGeometry } from './itemGeometry';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/**
 * A canvas or unframed piece: a flat neutral face with the label. With a floater frame, a
 * thin frame in its colour sits outside a dark shadow gap around the face.
 */
export function CanvasView({ item, ...view }: ItemViewProps & { item: CanvasItem }) {
  const { wallHeight, theme } = view;
  const { outer, recess, face } = canvasGeometry(item);
  const line = hairline(view);
  return (
    <>
      {item.floater !== null && recess !== null && (
        <>
          <rect data-part="floater" {...rectToSvg(outer, wallHeight)} fill={resolveColor(item.floater.color)} {...line} />
          <rect data-part="gap" {...rectToSvg(recess, wallHeight)} fill={theme.floaterGapFill} />
        </>
      )}
      <rect data-part="face" {...rectToSvg(face, wallHeight)} fill={theme.canvasFill} {...line} />
      <ItemLabel label={item.label} box={face} {...view} />
    </>
  );
}
