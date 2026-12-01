import { resolveColor } from '../../doc/framing';
import type { FrameItem } from '../../doc/types';
import { rectToSvg } from '../viewport';
import { frameGeometry } from './itemGeometry';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/**
 * A frame: moulding in the frame colour, the mat in the mat colour, and the opening as a
 * neutral fill carrying the label, with a hairline at each step in. Drawn as hung:
 * `rotation` only records which way up the artwork is, and the rect is already as-hung (A-2).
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
      <rect data-part="opening" {...rectToSvg(opening, wallHeight)} fill={theme.openingFill} {...line} />
      <ItemLabel label={item.label} box={opening} {...view} />
    </>
  );
}
