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
 * An item's label, centred in `box` (wall coordinates): whole, or not drawn at all when the
 * box on screen is too small to hold it. A stub ("Fram…") says nothing and reads as noise;
 * the piece's name is still in its `<title>`.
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
  if (text === null || text !== label.trim()) return null;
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

/** How far in from the glass's bounding box the glint starts and ends, as fractions of it. */
const GLINT = { from: 0.24, to: 0.42 } as const;

/** Two short diagonal strokes on glass (`at`, in SVG coordinates): a mirror and not an empty frame. */
export function Glint({ at, theme, pxPerUnit }: Pick<ItemViewProps, 'theme' | 'pxPerUnit'> & { at: { x: number; y: number; width: number; height: number } }) {
  return (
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
  );
}
