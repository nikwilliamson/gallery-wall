import { memo, useId } from 'react';
import type { LayoutAreaDoc } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';
import { CHAR_WIDTH } from '../items/itemGeometry';
import { areaTabTop } from './areaTab';

const NO_IDS: ReadonlySet<string> = new Set();

/** A rough width for a line of the tab's text, in screen pixels: there is no measuring SVG text before it is drawn, so it is the item labels' estimate of a character's width. */
const textWidthPx = (text: string, fontPx: number): number => text.length * fontPx * CHAR_WIDTH;

/** What the tab says: the area's name, after a warning sign when it overlaps another layout area. */
export function areaTabText(area: Pick<LayoutAreaDoc, 'name'>, overlaps: boolean): string {
  return overlaps ? `⚠︎ ${area.name}` : area.name;
}

interface Shared {
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
  /** Edit mode: the outline and the tab take the pointer and show the move cursor. */
  interactive: boolean;
}

function AreaShape({
  area,
  overlaps,
  selected,
  hatchId,
  wallHeight,
  theme,
  pxPerUnit,
  interactive,
}: Shared & {
  area: LayoutAreaDoc;
  /** A layout area that overlaps another: drawn in amber, with a warning sign on its tab. */
  overlaps: boolean;
  /** Selected: its tab takes the selection blue (the selection outline and handles are drawn over it, as for a piece). */
  selected: boolean;
  /** The keep-clear hatch pattern, for a keep-clear area. */
  hatchId: string;
}) {
  const box = rectToSvg(area.rect, wallHeight);
  const px = 1 / pxPerUnit;
  const clear = area.kind === 'clear';
  const stroke = overlaps ? theme.collisionAmber : clear ? theme.clearAreaStroke : theme.areaStroke;
  const tabStroke = selected ? theme.selectionStroke : stroke;
  const tabText = overlaps ? theme.collisionAmber : selected ? theme.sizeTagText : clear ? theme.clearAreaTabText : theme.areaTabText;
  const text = areaTabText(area, overlaps);
  const font = theme.areaTabFontPx * px;
  const pad = theme.areaTabPadPx * px;
  const tabW = textWidthPx(text, theme.areaTabFontPx) * px + 2 * pad;
  const tabH = (theme.areaTabFontPx + 6) * px;
  // Above the outline, where the frames inside cannot cover it, with a gap that keeps it
  // clear of the selection outline; just inside it when that would leave the wall.
  const gap = theme.areaTabGapPx * px;
  const above = areaTabTop(box.y, tabH + gap);
  const tab = { y: above.outside ? above.y : box.y + gap, outside: above.outside };
  const kindName = clear ? 'Keep-clear area' : 'Layout area';
  return (
    <g
      data-kind="area"
      data-id={area.id}
      data-area-kind={area.kind}
      data-overlaps={overlaps ? 'true' : undefined}
      cursor={interactive ? 'move' : undefined}
    >
      <title>{`${area.name} (${kindName}${overlaps ? ', overlaps another layout area' : ''})`}</title>
      {/* The inside is never a target: pieces in the area, and empty wall there, are pressed as if it were not drawn. */}
      <rect
        data-part="area-fill"
        {...box}
        fill={clear ? `url(#${hatchId})` : theme.areaFill}
        fillOpacity={clear ? 1 : theme.areaFillOpacity}
        pointerEvents="none"
      />
      <rect
        data-part="area-outline"
        {...box}
        fill="none"
        stroke={stroke}
        strokeWidth={theme.areaStrokePx * px}
        strokeDasharray={theme.areaDashPx.map((n) => n * px).join(' ')}
        pointerEvents="none"
      />
      {/* A band along the outline, wider than it looks, so the edge is easy to catch. */}
      <rect
        data-part="area-hit"
        {...box}
        fill="none"
        stroke="transparent"
        strokeWidth={theme.areaHitPx * px}
        pointerEvents={interactive ? 'stroke' : 'none'}
      />
      <g data-part="area-tab" data-tab-outside={tab.outside ? 'true' : 'false'} pointerEvents={interactive ? 'all' : 'none'}>
        <rect
          x={box.x}
          y={tab.y}
          width={tabW}
          height={tabH}
          rx={theme.areaTabRadiusPx * px}
          fill={theme.areaTabFill}
          fillOpacity={theme.areaTabFillOpacity}
          stroke={tabStroke}
          strokeWidth={theme.areaTabStrokePx * px}
        />
        <text
          x={box.x + pad}
          y={tab.y + tabH / 2}
          dominantBaseline="central"
          fontSize={font}
          fontFamily={theme.labelFontFamily}
          fontWeight={500}
          fill={tabText}
        >
          {text}
        </text>
      </g>
    </g>
  );
}

/**
 * The layout and keep-clear areas (`doc.areas`), drawn over the wall features and under
 * the centerline and the gallery pieces. Planning marks, not part of the wall: the canvas
 * leaves them out of a picture of the wall (PNG export). Each carries `data-kind="area"`,
 * `data-id` and `data-area-kind` for hit-testing; only its outline and its name tab take
 * the pointer, so everything inside it is pressed and marquee-selected as before. The tab
 * sits just above the outline, left-aligned with it (`areaTabTop`), so frames inside the
 * area do not cover it, with a small gap; next to the ceiling it goes just inside.
 *
 * `part` names the group instead of `data-layer` when these are drawn inside another
 * layer: the moving layer, while an area is dragged.
 */
export const AreasLayer = memo(function AreasLayer({
  areas,
  overlapping,
  selected = NO_IDS,
  part,
  ...shared
}: Shared & {
  /** In `areaOrder`. */
  areas: readonly LayoutAreaDoc[];
  /** Ids of the layout areas that overlap another (`overlappingAreas`). */
  overlapping: ReadonlySet<string>;
  /** Ids of the selected areas. */
  selected?: ReadonlySet<string>;
  part?: string;
}) {
  // An id safe to use in `url(#…)`.
  const hatchId = `area-hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const spacing = shared.theme.keepOutHatchSpacingPx / shared.pxPerUnit;
  const { theme, pxPerUnit } = shared;
  return (
    <g {...(part === undefined ? { 'data-layer': 'areas' } : { 'data-part': part })}>
      {areas.some((area) => area.kind === 'clear') && (
        <defs>
          <pattern id={hatchId} patternUnits="userSpaceOnUse" width={spacing} height={spacing} patternTransform="rotate(45)">
            <line
              x1={0}
              x2={0}
              y1={0}
              y2={spacing}
              stroke={theme.keepOutHatchStroke}
              strokeOpacity={theme.keepOutHatchOpacity}
              strokeWidth={(theme.keepOutHatchWidthPx * 2) / pxPerUnit}
            />
          </pattern>
        </defs>
      )}
      {areas.map((area) => (
        <AreaShape key={area.id} area={area} overlaps={overlapping.has(area.id)} selected={selected.has(area.id)} hatchId={hatchId} {...shared} />
      ))}
    </g>
  );
});
