import { fixtureRect, formatLength, wallBounds } from '@salon/geometry';
import { memo, useMemo, type ReactNode, type Ref } from 'react';
import { selectCollisions, severityByItem, type Severity } from '../doc/collisions';
import { fixtureList } from '../doc/fixtures';
import { itemList } from '../doc/items';
import type { GalleryItem, WallDoc } from '../doc/types';
import { previewCopyId } from '../interaction/preview';
import type { MoveSet, PlacingPreview, Resizing } from '../store/transientStore';
import { CenterlineLayer } from './layers/CenterlineLayer';
import { FixturesLayer } from './layers/FixturesLayer';
import { GuidesLayer } from './layers/GuidesLayer';
import { ItemsLayer } from './layers/ItemsLayer';
import { MovingLayer } from './layers/MovingLayer';
import { TrimLayer } from './layers/TrimLayer';
import { WallLayer } from './layers/WallLayer';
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
  /** The key object among them (SNAP-3), whose outline is heavier. */
  keyObjectId?: string | null;
  /**
   * A drag in progress: these pieces are lifted into the moving layer, drawn where the drag
   * started. This prop stays the same object for the whole drag, so the wall is not
   * re-rendered as the pointer moves; `movingRef` is how the layer is kept on the pointer.
   */
  moving?: MoveSet | null;
  /** Goes on the moving layer's group, whose `transform` the caller drives. */
  movingRef?: Ref<SVGGElement>;
  /** A resize in progress: that item is drawn at this rect in place of its own. */
  resizing?: Pick<Resizing, 'id' | 'rect'> | null;
  /** Collisions as the drag would leave them, in place of the doc's own. */
  collisions?: ReadonlyMap<string, Severity> | null;
  /** A locked piece under the pointer: it shows its lock badge, as selected locked pieces do. */
  hoverLockedId?: string | null;
  /** A library piece held over the canvas: its outline is drawn where it would land. */
  placing?: PlacingPreview | null;
  /** Drawn last, in the guides layer: the marquee and the drag readout. */
  overlay?: ReactNode;
  theme?: CanvasTheme;
}

/**
 * The wall drawn to scale: one viewBox unit is one sixteenth of an inch. Layers are in PRD
 * order, back to front: wall, trim, fixtures, the centerline, gallery items, guides; and,
 * only while something is being dragged, the moving layer between the last two.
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
  keyObjectId = null,
  moving = null,
  movingRef,
  resizing = null,
  collisions: liveCollisions = null,
  hoverLockedId = null,
  placing = null,
  overlay,
  theme = canvasTheme,
}: WallSvgProps) {
  // Kept the same object from render to render, so the layers under it that have not changed are skipped.
  const bounds = useMemo(() => wallBounds(doc.wall), [doc.wall]);
  const m = theme.defaultMargin;
  const box = viewBox ?? { x: -m, y: -m, w: bounds.w + 2 * m, h: bounds.h + 2 * m };
  const size = { system: doc.displayUnit, denominator: 16 } as const;
  const scale = pxPerUnit !== undefined && pxPerUnit > 0 ? pxPerUnit : theme.defaultPxPerUnit;

  // What is drawn in which layer changes with the doc and when a drag starts or ends, not
  // as the drag goes on: a re-render for new collision colours reuses all of this.
  const { allFixtures, allItems, lifted, fixtures, items, movingFixtures, movingItems } = useMemo(() => {
    const allFixtures = fixtureList(doc);
    const allItems = itemList(doc).map((item): GalleryItem => (resizing !== null && item.id === resizing.id ? { ...item, rect: resizing.rect } : item));
    const lifted = new Set(moving?.ids ?? []);
    // A plain drag lifts its pieces out of their layers. A copy drag leaves the originals
    // where they are and lifts stand-in copies of the items.
    const leaves = moving === null || moving.copy;
    return {
      allFixtures,
      allItems,
      lifted,
      fixtures: leaves ? allFixtures : allFixtures.filter((f) => !lifted.has(f.id)),
      items: leaves ? allItems : allItems.filter((item) => !lifted.has(item.id)),
      movingFixtures: moving === null || moving.copy ? [] : allFixtures.filter((f) => lifted.has(f.id)),
      movingItems: allItems
        .filter((item) => lifted.has(item.id))
        .map((item): GalleryItem => (moving?.copy === true ? { ...item, id: previewCopyId(item.id) as GalleryItem['id'], locked: false } : item)),
    };
  }, [doc, moving, resizing]);

  // At rest the collisions are the doc's own (memoized); mid-drag they follow the preview.
  const collisions = liveCollisions ?? severityByItem(selectCollisions(doc));

  const isSelected = (id: string): boolean => selection?.includes(id) === true;
  // The moving pieces carry their own outlines; in a copy drag the originals give theirs up to the copies.
  const outlines = [
    ...allFixtures.filter((f) => isSelected(f.id) && !lifted.has(f.id)).map((f) => ({ id: f.id, rect: fixtureRect(f) })),
    ...allItems
      .filter((item) => isSelected(item.id) && !lifted.has(item.id))
      .map((item) => ({ id: item.id, rect: item.rect, isKey: item.id === keyObjectId })),
  ];
  const locks =
    mode !== 'edit'
      ? []
      : items
          .filter((item) => item.locked && (isSelected(item.id) || item.id === hoverLockedId))
          .map((item) => ({ id: item.id, rect: item.rect }));

  // Resize handles: on the one selected gallery item, unless it is locked or being dragged.
  const only = mode === 'edit' && selection?.length === 1 && moving === null ? allItems.find((item) => item.id === selection[0]) : undefined;
  const handles = only === undefined || only.locked ? null : { id: only.id, rect: only.rect };

  const fixtureLayer = {
    bounds,
    clearance: doc.constraints.fixtureClearance,
    wallColor: doc.wall.color,
    labelFloor: doc.wall.trim.baseboard?.height ?? 0,
    theme,
    pxPerUnit: scale,
  };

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
      <FixturesLayer fixtures={fixtures} interactive={mode === 'edit'} {...fixtureLayer} />
      <CenterlineLayer bounds={bounds} centerlineHeight={doc.constraints.centerlineHeight} theme={theme} />
      <ItemsLayer
        items={items}
        collisions={collisions}
        wallHeight={bounds.h}
        interactive={mode === 'edit'}
        theme={theme}
        pxPerUnit={scale}
      />
      {moving !== null && (
        <MovingLayer
          groupRef={movingRef}
          items={movingItems}
          fixtures={movingFixtures}
          floorBound={moving.floorBound}
          keyObjectId={keyObjectId}
          collisions={collisions}
          {...fixtureLayer}
        />
      )}
      <GuidesLayer outlines={outlines} locks={locks} handles={handles} placing={placing} wallHeight={bounds.h} theme={theme} pxPerUnit={scale}>
        {overlay}
      </GuidesLayer>
    </svg>
  );
});
