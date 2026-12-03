import { resolveColor } from '../../doc/framing';
import type { FrameItem } from '../../doc/types';
import { rectToSvg } from '../viewport';
import { artTint } from './artTint';
import { frameGeometry } from './itemGeometry';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/**
 * A frame: moulding in the frame colour, the mat in the mat colour, and the opening in its
 * pale tint (`artTint`) carrying the label, with a hairline at each step in. A frame with a
 * photo shows it in the opening, filling it and cropped to fit, in place of the label. Drawn as hung:
 * the rect is already the as-hung box (A-2), and `rotation` says which way up the content is, so a
 * frame turned to 90° shows its mat's bottom width on the left. The label stays upright.
 */
export function FrameView({ item, ...view }: ItemViewProps & { item: FrameItem }) {
  const { wallHeight, theme } = view;
  const { outer, sight, opening, hasMat } = frameGeometry(item);
  const line = hairline(view);
  return (
    <>
      <rect data-part="moulding" {...rectToSvg(outer, wallHeight)} fill={resolveColor(item.frameColor)} {...line} />
      {hasMat && item.mat !== null && (
        <rect data-part="mat" {...rectToSvg(sight, wallHeight)} fill={resolveColor(item.mat.color)} {...line} />
      )}
      <rect data-part="opening" data-rotation={item.rotation} {...rectToSvg(opening, wallHeight)} fill={artTint(item.id, theme.artTints)} {...line} />
      {typeof item.photo === 'string' && opening.w > 0 && opening.h > 0 ? (
        <>
          <image data-part="photo" href={item.photo} {...rectToSvg(opening, wallHeight)} preserveAspectRatio="xMidYMid slice" />
          <rect {...rectToSvg(opening, wallHeight)} fill="none" {...line} />
        </>
      ) : (
        <ItemLabel label={item.label} box={opening} {...view} />
      )}
    </>
  );
}
