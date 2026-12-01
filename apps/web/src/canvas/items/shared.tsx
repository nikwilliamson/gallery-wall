import type { CanvasTheme } from '../theme';
import { rectToSvg, type Box } from '../viewport';
import { fitLabel } from './itemGeometry';

/** What every item renderer is given besides its item. */
export interface ItemViewProps {
  wallHeight: number;
  theme: CanvasTheme;
  /** Screen pixels per viewBox unit, for the parts drawn at a fixed screen size. */
  pxPerUnit: number;
}

/** The hairline drawn between an item's parts. */
export function hairline({ theme, pxPerUnit }: Pick<ItemViewProps, 'theme' | 'pxPerUnit'>) {
  return {
    stroke: theme.itemStroke,
    strokeOpacity: theme.itemStrokeOpacity,
    strokeWidth: theme.itemStrokePx / pxPerUnit,
  };
}

/**
 * An item's label, centred in `box` (wall coordinates): cut short with an ellipsis when it
 * is too long for the box on screen, and left out when the box is too small to hold it.
 */
export function ItemLabel({
  label,
  box,
  wallHeight,
  theme,
  pxPerUnit,
  part = 'label',
  fill = theme.itemLabelFill,
  fontPx = theme.labelFontPx,
}: ItemViewProps & {
  label: string;
  box: Box;
  /** `data-part`, for a second piece of text on the same item (a caption). */
  part?: string;
  /** For text on a dark part (a TV's screen). */
  fill?: string;
  fontPx?: number;
}) {
  const text = fitLabel(label, box.w * pxPerUnit, box.h * pxPerUnit, fontPx);
  if (text === null) return null;
  const at = rectToSvg(box, wallHeight);
  return (
    <text
      data-part={part}
      x={at.x + at.width / 2}
      y={at.y + at.height / 2}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={fontPx / pxPerUnit}
      fontFamily={theme.labelFontFamily}
      fill={fill}
      pointerEvents="none"
    >
      {text}
    </text>
  );
}
