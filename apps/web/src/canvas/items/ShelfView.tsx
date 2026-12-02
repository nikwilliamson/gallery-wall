import type { ShelfItem } from '../../doc/types';
import { rectToSvg } from '../viewport';
import { shelfGeometry } from './itemGeometry';
import { pieceShadowId } from './pieceShadow';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/** How far under the board a press still picks the shelf up, in screen pixels. */
const GRIP_PX = 6;

/**
 * A shelf (ITEM-6): a slim board seen edge on, as long as the shelf and as thick, with a
 * small mark under it at each bracket. The marks and the label hang below the piece's
 * bounding box, which is the board alone, and take no clicks: the board is what collides,
 * and it (with a thin strip under it) is what is picked up.
 */
export function ShelfView({ item, shadow = true, ...view }: ItemViewProps & { item: ShelfItem; shadow?: boolean }) {
  const { wallHeight, theme, pxPerUnit } = view;
  const { board, brackets, labelBox } = shelfGeometry(item, theme.shelfBracketWidth, theme.shelfBracketDrop);
  return (
    <>
      {/* The shadow falls from the brackets and the board only: on the label it would blur the text. */}
      <g filter={shadow ? `url(#${pieceShadowId(item.rect)})` : undefined}>
        <g data-part="brackets" pointerEvents="none">
          {brackets.map((bracket) => (
            <rect key={bracket.x} data-part="bracket" {...rectToSvg(bracket, wallHeight)} fill={theme.shelfBracketFill} />
          ))}
        </g>
        <rect data-part="board" {...rectToSvg(board, wallHeight)} fill={theme.shelfFill} {...hairline(view)} />
      </g>
      {/* A board 3/4" thick is a few pixels at most: a clear strip under it makes it easy to pick up. */}
      <rect data-part="grip" {...rectToSvg({ x: board.x, y: board.y - GRIP_PX / pxPerUnit, w: board.w, h: GRIP_PX / pxPerUnit }, wallHeight)} fill="transparent" />
      <ItemLabel label={item.label} box={labelBox} {...view} />
    </>
  );
}
