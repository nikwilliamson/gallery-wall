import { memo } from 'react';
import type { GalleryItem } from '../../doc/types';
import { useObjectArt } from '../../objectArt/useObjectArt';
import type { CanvasTheme, ShadowLayer } from '../theme';
import { flipY, rectToSvg, type Box } from '../viewport';
import { mirrorGeometry, objectGeometry, shelfGeometry, type WallPoint } from './itemGeometry';
import { ObjectArtSilhouette } from './ObjectArtView';

/** The outline a piece casts its shadow from, in wall coordinates. */
export type ShadowShape =
  | { readonly kind: 'rects'; readonly rects: readonly Box[]; readonly radius: number }
  | { readonly kind: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly kind: 'polygon'; readonly points: readonly WallPoint[] };

/**
 * The outline of what a piece casts its shadow from: its own outer shape (a round mirror's
 * circle, an object's rounded rectangle or polygon), and for a shelf its board and bracket
 * marks, never the label under it.
 */
export function shadowShapeOf(item: GalleryItem, theme: CanvasTheme): ShadowShape {
  switch (item.type) {
    case 'mirror': {
      const geometry = mirrorGeometry(item);
      if (geometry.shape === 'rect') return { kind: 'rects', rects: [geometry.outer], radius: 0 };
      return { kind: 'ellipse', ...geometry.outer };
    }
    case 'object': {
      const geometry = objectGeometry(item);
      switch (geometry.shape) {
        case 'rect':
          return { kind: 'rects', rects: [geometry.box], radius: 0 };
        case 'roundedRect':
          return { kind: 'rects', rects: [geometry.box], radius: geometry.radius };
        case 'circle':
          return { kind: 'ellipse', cx: geometry.cx, cy: geometry.cy, rx: geometry.r, ry: geometry.r };
        case 'ellipse':
          return { kind: 'ellipse', cx: geometry.cx, cy: geometry.cy, rx: geometry.rx, ry: geometry.ry };
        case 'polygon':
        case 'radial':
          return { kind: 'polygon', points: geometry.points };
      }
      break;
    }
    case 'shelf': {
      const { board, brackets } = shelfGeometry(item, theme.shelfBracketWidth, theme.shelfBracketDrop);
      return { kind: 'rects', rects: [board, ...brackets], radius: 0 };
    }
    case 'frame':
    case 'canvas':
    case 'tv':
      return { kind: 'rects', rects: [item.rect], radius: 0 };
  }
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** A rounded rectangle as one closed, clockwise subpath, so several in one path fill as their union. */
function roundedRectPath(x: number, y: number, w: number, h: number, radius: number): string {
  const r = round(Math.min(radius, w / 2, h / 2));
  const [l, t, rt, b] = [x, y, x + w, y + h].map(round) as [number, number, number, number];
  return `M${l + r} ${t}H${rt - r}A${r} ${r} 0 0 1 ${rt} ${t + r}V${b - r}A${r} ${r} 0 0 1 ${rt - r} ${b}H${l + r}A${r} ${r} 0 0 1 ${l} ${b - r}V${t + r}A${r} ${r} 0 0 1 ${l + r} ${t}Z`;
}

/** One copy of the outline, moved down and right by the layer's offset and grown outward by its `grow`. */
function Layer({ shape, layer, wallHeight, color, opacity }: { shape: ShadowShape; layer: ShadowLayer; wallHeight: number; color: string; opacity: number }) {
  const { dx, dy, grow: g } = layer;
  switch (shape.kind) {
    case 'rects': {
      const boxes = shape.rects.map((r) => rectToSvg(r, wallHeight));
      if (boxes.length === 1) {
        const b = boxes[0]!;
        return (
          <rect
            x={round(b.x - g + dx)}
            y={round(b.y - g + dy)}
            width={round(b.width + 2 * g)}
            height={round(b.height + 2 * g)}
            rx={round(shape.radius + g)}
            fill={color}
            fillOpacity={opacity}
          />
        );
      }
      const d = boxes.map((b) => roundedRectPath(b.x - g + dx, b.y - g + dy, b.width + 2 * g, b.height + 2 * g, shape.radius + g)).join('');
      return <path d={d} fill={color} fillOpacity={opacity} />;
    }
    case 'ellipse':
      return (
        <ellipse
          cx={round(shape.cx + dx)}
          cy={round(flipY(shape.cy, wallHeight) + dy)}
          rx={round(shape.rx + g)}
          ry={round(shape.ry + g)}
          fill={color}
          fillOpacity={opacity}
        />
      );
    case 'polygon':
      // A round-joined stroke as wide as twice the growth grows the polygon by it on every side.
      return (
        <polygon
          points={shape.points.map((p) => `${round(p.x + dx)},${round(flipY(p.y, wallHeight) + dy)}`).join(' ')}
          fill={color}
          stroke={color}
          strokeWidth={2 * g}
          strokeLinejoin="round"
          opacity={opacity}
        />
      );
  }
}

/**
 * The soft shadow a gallery piece casts on the wall: a few copies of its own outline behind
 * it, each lower, a little to the right, larger and fainter than the last (theme
 * `shadowLayers`). Plain shapes, no filter, so a full wall stays smooth to drag, pan and
 * zoom. Lengths are wall units, so the drop is the same real distance at every zoom; it
 * takes no clicks. A piece drawn fainter (outside the entered group) casts a fainter shadow.
 */
export const ItemShadow = memo(function ItemShadow({
  item,
  wallHeight,
  theme,
  dimmed = false,
}: {
  item: GalleryItem;
  wallHeight: number;
  theme: CanvasTheme;
  dimmed?: boolean;
}) {
  const shape = shadowShapeOf(item, theme);
  const fade = dimmed ? theme.outsideGroupOpacity : 1;
  // A catalogue piece with a drawing casts the drawing's silhouette, not its plain shape's.
  const art = useObjectArt(item.type === 'object' ? item.catalogRef?.id : null);
  if (art !== null) {
    const at = { ...rectToSvg(item.rect, wallHeight), rotation: item.rotation };
    return (
      <g data-shadow-for={item.id}>
        {theme.shadowLayers.map((layer, i) => (
          <ObjectArtSilhouette key={i} art={art} at={at} dx={layer.dx} dy={layer.dy} grow={layer.grow} color={theme.shadowColor} opacity={layer.opacity * fade} />
        ))}
      </g>
    );
  }
  return (
    <g data-shadow-for={item.id}>
      {theme.shadowLayers.map((layer, i) => (
        <Layer key={i} shape={shape} layer={layer} wallHeight={wallHeight} color={theme.shadowColor} opacity={layer.opacity * fade} />
      ))}
    </g>
  );
});
