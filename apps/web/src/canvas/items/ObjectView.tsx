import type { ObjectItem } from '../../doc/types';
import { flipY, rectToSvg } from '../viewport';
import { objectGeometry } from './itemGeometry';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/**
 * A sculpture or object (ITEM-7): one flat neutral shape with its label in the middle. The
 * shape is drawn inside the piece's bounding box, which is what collides (A-23): a
 * rectangle, a rounded rectangle, a circle, an ellipse or a polygon.
 */
export function ObjectView({ item, ...view }: ItemViewProps & { item: ObjectItem }) {
  const { wallHeight, theme } = view;
  const geometry = objectGeometry(item);
  const paint = { fill: theme.objectFill, ...hairline(view) };
  return (
    <>
      {geometry.shape === 'rect' && <rect data-part="body" {...rectToSvg(geometry.box, wallHeight)} {...paint} />}
      {geometry.shape === 'roundedRect' && <rect data-part="body" {...rectToSvg(geometry.box, wallHeight)} rx={geometry.radius} ry={geometry.radius} {...paint} />}
      {geometry.shape === 'circle' && <circle data-part="body" cx={geometry.cx} cy={flipY(geometry.cy, wallHeight)} r={geometry.r} {...paint} />}
      {geometry.shape === 'ellipse' && <ellipse data-part="body" cx={geometry.cx} cy={flipY(geometry.cy, wallHeight)} rx={geometry.rx} ry={geometry.ry} {...paint} />}
      {geometry.shape === 'polygon' && (
        <polygon data-part="body" points={geometry.points.map((p) => `${p.x},${flipY(p.y, wallHeight)}`).join(' ')} strokeLinejoin="round" {...paint} />
      )}
      <ItemLabel label={item.label} box={geometry.labelBox} {...view} />
    </>
  );
}
