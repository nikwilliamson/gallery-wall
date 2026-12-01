import { fixtureRect, formatLength, sx, wallBounds } from '@salon/geometry';
import { memo } from 'react';
import { fixtureList, withOrigin } from '../doc/fixtures';
import { selectZone } from '../doc/selectors';
import type { WallDoc } from '../doc/types';
import type { FixtureMovePreview } from '../store/transientStore';
import { FixturesLayer } from './layers/FixturesLayer';
import { GuidesLayer } from './layers/GuidesLayer';
import { ItemsLayer } from './layers/ItemsLayer';
import { TrimLayer } from './layers/TrimLayer';
import { WallLayer } from './layers/WallLayer';
import { ZoneLayer } from './layers/ZoneLayer';
import { canvasTheme, type CanvasTheme } from './theme';
import type { Box } from './viewport';

/** `edit` is the planner canvas. `guide` and `print` arrive with the hang guide (v1.1). */
export type WallSvgMode = 'edit' | 'guide' | 'print';

export interface WallSvgProps {
  doc: WallDoc;
  mode: WallSvgMode;
  /**
   * The part of svg space to show (sixteenths, origin at the wall's top-left corner, +y down).
   * Defaults to the whole wall plus a small margin.
   */
  viewBox?: Box;
  /** Size of the `<svg>` element. Defaults to filling its container. */
  width?: number | string;
  height?: number | string;
  /**
   * Screen pixels per sixteenth. Hairlines, dashes and labels are sized from it so they
   * look the same at every zoom. Defaults to the theme's guess for a wall that fills a pane.
   */
  pxPerUnit?: number;
  /** Ids of the selected objects; each gets an outline. */
  selection?: readonly string[];
  /** A fixture drag in progress: that fixture is drawn where it would land. */
  fixtureMove?: FixtureMovePreview | null;
  theme?: CanvasTheme;
}

/**
 * The wall drawn to scale: one viewBox unit is one sixteenth of an inch. Layers are in PRD
 * order, back to front: wall, trim, fixtures, layout zone, gallery items, guides.
 * Everything is styled with presentation attributes from the theme, never CSS classes (A-29).
 */
export const WallSvg = memo(function WallSvg({
  doc,
  mode,
  viewBox,
  width = '100%',
  height = '100%',
  pxPerUnit,
  selection,
  fixtureMove = null,
  theme = canvasTheme,
}: WallSvgProps) {
  const bounds = wallBounds(doc.wall);
  const m = theme.defaultMargin;
  const box = viewBox ?? { x: -m, y: -m, w: bounds.w + 2 * m, h: bounds.h + 2 * m };
  const size = { system: doc.displayUnit, denominator: 16 } as const;
  const scale = pxPerUnit !== undefined && pxPerUnit > 0 ? pxPerUnit : theme.defaultPxPerUnit;

  // The doc's fixtures, with the one being dragged shown at its preview position.
  const fixtures = fixtureList(doc).map((f) =>
    fixtureMove !== null && fixtureMove.id === f.id
      ? withOrigin(f, { x: sx(fixtureMove.to.x), y: sx(fixtureMove.to.y) })
      : f,
  );
  const outlines = fixtures
    .filter((f) => selection?.includes(f.id) === true)
    .map((f) => ({ id: f.id, rect: fixtureRect(f) }));

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={`${doc.name}: wall ${formatLength(bounds.w, size)} wide by ${formatLength(bounds.h, size)} high`}
      data-mode={mode}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      width={width}
      height={height}
    >
      <WallLayer bounds={bounds} color={doc.wall.color} theme={theme} />
      <TrimLayer wall={doc.wall} wallHeight={bounds.h} theme={theme} pxPerUnit={scale} />
      <FixturesLayer
        fixtures={fixtures}
        bounds={bounds}
        clearance={doc.constraints.fixtureClearance}
        wallColor={doc.wall.color}
        labelFloor={doc.wall.trim.baseboard?.height ?? 0}
        interactive={mode === 'edit'}
        theme={theme}
        pxPerUnit={scale}
      />
      <ZoneLayer
        bounds={bounds}
        zone={selectZone(doc)}
        centerlineHeight={doc.constraints.centerlineHeight}
        theme={theme}
        pxPerUnit={scale}
      />
      <ItemsLayer />
      <GuidesLayer outlines={outlines} wallHeight={bounds.h} theme={theme} pxPerUnit={scale} />
    </svg>
  );
});
