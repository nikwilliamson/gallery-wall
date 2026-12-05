import { fixtureRect, formatLength, union, wallBounds } from '@salon/geometry';
import { memo, useMemo, type ReactNode, type Ref } from 'react';
import { areaList, overlappingAreas } from '../doc/areas';
import { selectCollisions, severityByItem, type Severity } from '../doc/collisions';
import { fixtureList } from '../doc/fixtures';
import { groupOf, isEffectivelyLocked, leafItemIds, lockingGroup, lockingShelf, selectionUnits } from '../doc/groups';
import { itemList } from '../doc/items';
import { liftProfile, stairsOf } from '../doc/stairsLayout';
import { wallRunClimbs } from '../doc/toLayoutRequest';
import { withItemRect } from '../doc/shelves';
import type { GalleryItem, LayoutAreaDoc, Rect, WallDoc } from '../doc/types';
import { previewCopyId } from '../interaction/preview';
import { liveEnteredGroup } from '../interaction/selection';
import type { MoveSet, PlacingPreview, Resizing } from '../store/transientStore';
import { AreasLayer } from './layers/AreasLayer';
import { CenterlineLayer } from './layers/CenterlineLayer';
import { FixturesLayer } from './layers/FixturesLayer';
import { GuidesLayer, type SelectionOutline } from './layers/GuidesLayer';
import { ItemsLayer } from './layers/ItemsLayer';
import { MovingLayer } from './layers/MovingLayer';
import { RoomLayer } from './layers/RoomLayer';
import { ScaleCueLayer } from './layers/ScaleCueLayer';
import { TrimLayer } from './layers/TrimLayer';
import { WallLayer } from './layers/WallLayer';
import type { ScaleCueKind } from './scaleCue';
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
  /**
   * Ids of the selected objects; each gets an outline. A selected group gets one dashed
   * outline around all its pieces, and its pieces none of their own.
   */
  selection?: readonly string[];
  /** The key object among them (SNAP-3), whose outline is heavier. */
  keyObjectId?: string | null;
  /** The group that is entered (GROUP-2): it shows a faint boundary, and pieces outside it are drawn fainter. */
  enteredGroupId?: string | null;
  /**
   * A drag in progress: these pieces are lifted into the moving layer, drawn where the drag
   * started. This prop stays the same object for the whole drag, so the wall is not
   * re-rendered as the pointer moves; `movingRef` is how the layer is kept on the pointer.
   */
  moving?: MoveSet | null;
  /** Goes on the moving layer's group, whose `transform` the caller drives. */
  movingRef?: Ref<SVGGElement>;
  /** A resize in progress: that item, or area, is drawn at this rect in place of its own. */
  resizing?: Pick<Resizing, 'id' | 'rect'> | null;
  /** Collisions as the drag would leave them, in place of the doc's own. */
  collisions?: ReadonlyMap<string, Severity> | null;
  /** A locked piece under the pointer: it shows its lock badge, as selected locked pieces do. */
  hoverLockedId?: string | null;
  /** A library piece held over the canvas: its outline is drawn where it would land. */
  placing?: PlacingPreview | null;
  /** Drawn last, in the guides layer: the marquee and the drag readout. */
  overlay?: ReactNode;
  /** The scale cue on show (WALL-6) and where its left edge is, drawn behind the gallery pieces. */
  scaleCue?: { readonly kind: ScaleCueKind; readonly x: number } | null;
  /**
   * A picture of the wall and nothing else (PNG export): the wall, its trim and features,
   * and the gallery pieces, with no areas, centerline, clearance halos, collision marks,
   * selection outlines, handles, lock badges, cursors or scale cue.
   */
  clean?: boolean;
  /** The image's accessible name. Left out: the wall's name and size. */
  label?: string;
  theme?: CanvasTheme;
}

/**
 * The wall drawn to scale: one viewBox unit is one sixteenth of an inch. Layers are in PRD
 * order, back to front: wall, trim, fixtures, the areas, the centerline, gallery items, guides;
 * and, only while something is being dragged, the moving layer between the last two. On the
 * canvas, the room (its floor) is drawn behind them all; the clean picture leaves it and the
 * areas out. Both forms draw the shadow each gallery piece casts, so the picture carries it too.
 * Everything is styled with presentation attributes from the theme, never CSS classes (A-29).
 */
const NO_COLLISIONS: ReadonlyMap<string, Severity> = new Map();

export const WallSvg = memo(function WallSvg({
  doc,
  mode,
  viewBox,
  width = '100%',
  height = '100%',
  pxPerUnit,
  selection,
  keyObjectId = null,
  enteredGroupId = null,
  moving = null,
  movingRef,
  resizing = null,
  collisions: liveCollisions = null,
  hoverLockedId = null,
  placing = null,
  overlay,
  scaleCue = null,
  clean = false,
  label,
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
  const { allFixtures, allItems, allAreas, lifted, fixtures, items, areas, movingFixtures, movingItems, movingAreas, overlapping } = useMemo(() => {
    const allFixtures = fixtureList(doc);
    const allAreas = areaList(doc).map((area): LayoutAreaDoc => (resizing !== null && area.id === resizing.id ? { ...area, rect: resizing.rect } : area));
    // A shelf being resized shows what is on it riding its top edge, as a release will leave it.
    const resizingShelf = resizing !== null && doc.items[resizing.id as GalleryItem['id']]?.type === 'shelf';
    const shown = resizing !== null && resizingShelf ? withItemRect(doc, resizing.id, resizing.rect) : doc;
    const allItems = itemList(shown).map((item): GalleryItem => (resizing !== null && item.id === resizing.id ? { ...item, rect: resizing.rect } : item));
    const lifted = new Set(moving?.ids ?? []);
    // A plain drag lifts its pieces out of their layers. A copy drag leaves the originals
    // where they are and lifts stand-in copies of the items.
    const leaves = moving === null || moving.copy;
    return {
      allFixtures,
      allItems,
      allAreas,
      lifted,
      fixtures: leaves ? allFixtures : allFixtures.filter((f) => !lifted.has(f.id)),
      items: leaves ? allItems : allItems.filter((item) => !lifted.has(item.id)),
      // An area is never copied: an Alt-drag of one does not start.
      areas: leaves ? allAreas : allAreas.filter((area) => !lifted.has(area.id)),
      movingAreas: moving === null || moving.copy ? [] : allAreas.filter((area) => lifted.has(area.id)),
      overlapping: new Set<string>(overlappingAreas(doc)),
      movingFixtures: moving === null || moving.copy ? [] : allFixtures.filter((f) => lifted.has(f.id)),
      movingItems: allItems
        .filter((item) => lifted.has(item.id))
        .map((item): GalleryItem => (moving?.copy === true ? { ...item, id: previewCopyId(item.id) as GalleryItem['id'], locked: false } : item)),
    };
  }, [doc, moving, resizing]);

  // At rest the collisions are the doc's own (memoized); mid-drag they follow the preview.
  const collisions = clean ? NO_COLLISIONS : (liveCollisions ?? severityByItem(selectCollisions(doc)));
  const interactive = mode === 'edit' && !clean;

  // Outlines, locks and the entered group are worked out from the doc and the selection,
  // not on every frame of a drag: the moving layer carries its outlines along by itself.
  const chrome = useMemo(() => {
    const rectOf = new Map<string, Rect>(allItems.map((item) => [item.id, item.rect]));
    const boxOf = (ids: readonly string[]): Rect | null =>
      union(
        ids.flatMap((id) => {
          const rect = rectOf.get(id);
          return rect === undefined ? [] : [rect];
        }),
      );
    const copying = moving?.copy === true;
    const staying: SelectionOutline[] = allFixtures.filter((f) => selection?.includes(f.id) === true && !lifted.has(f.id)).map((f) => ({ id: f.id, rect: fixtureRect(f) }));
    const travelling: SelectionOutline[] = [];
    // A selected area has a plain outline, as a piece does; a dragged one carries its own along.
    for (const area of allAreas) {
      if (selection?.includes(area.id) === true) (lifted.has(area.id) ? travelling : staying).push({ id: area.id, rect: area.rect });
    }
    const locks: SelectionOutline[] = [];
    const locked = new Set<string>();
    for (const unit of selectionUnits(doc, selection ?? [])) {
      const leafIds = unit.leaves.map((leaf) => leaf.id);
      const rect = boxOf(leafIds);
      if (rect === null) continue;
      // The moving pieces carry their own outlines; in a copy drag the originals give theirs up to the copies.
      const moves = leafIds.some((id) => lifted.has(id));
      const outline: SelectionOutline = { id: moves && copying ? previewCopyId(unit.id) : unit.id, rect, isKey: unit.id === keyObjectId, ...(unit.kind === 'group' ? { group: true } : {}) };
      (moves ? travelling : staying).push(outline);
      // A locked group shows one badge on its outline; a locked piece its own, in a selected group too.
      if (mode !== 'edit' || moves) continue;
      if (unit.kind === 'group' && unit.group.locked) locks.push({ id: unit.id, rect });
      for (const leaf of unit.leaves) {
        if (!leaf.locked || locked.has(leaf.id)) continue;
        locked.add(leaf.id);
        locks.push({ id: leaf.id, rect: rectOf.get(leaf.id) ?? leaf.rect });
      }
    }
    // A locked piece under the pointer shows its lock; a piece held by its group shows the group's.
    if (mode === 'edit' && hoverLockedId !== null && !lifted.has(hoverLockedId) && !locks.some((lock) => lock.id === hoverLockedId)) {
      const hovered = allItems.find((item) => item.id === hoverLockedId);
      const holder = hovered === undefined || hovered.locked ? null : lockingGroup(doc, hovered.id);
      const holderBox = holder === null ? null : boxOf(leafItemIds(doc, holder.id));
      if (hovered?.locked === true) locks.push({ id: hovered.id, rect: hovered.rect });
      else if (holder !== null && holderBox !== null && !locks.some((lock) => lock.id === holder.id)) locks.push({ id: holder.id, rect: holderBox });
      else if (hovered !== undefined && holder === null) {
        // A piece on a locked shelf shows the shelf's lock.
        const shelf = lockingShelf(doc, hovered.id);
        if (shelf !== null && !locks.some((lock) => lock.id === shelf.id)) locks.push({ id: shelf.id, rect: rectOf.get(shelf.id) ?? shelf.rect });
      }
    }

    const enteredId = liveEnteredGroup(doc, enteredGroupId);
    const enteredLeaves = enteredId === null ? [] : leafItemIds(doc, enteredId);
    const enteredBox = boxOf(enteredLeaves);
    const inside = new Set<string>(enteredLeaves);
    return {
      staying,
      travelling,
      locks,
      entered: enteredId === null || enteredBox === null ? null : { id: enteredId, rect: enteredBox },
      dimmed: enteredId === null ? undefined : new Set(allItems.filter((item) => !inside.has(item.id)).map((item) => item.id)),
      pinned: new Set(allItems.filter((item) => !item.locked && isEffectivelyLocked(doc, item.id)).map((item) => item.id)),
    };
  }, [doc, allItems, allFixtures, allAreas, lifted, moving, selection, keyObjectId, enteredGroupId, hoverLockedId, mode]);

  // The selected areas, whose tabs take the selection blue.
  const selectedAreas = useMemo(() => new Set<string>(allAreas.filter((area) => selection?.includes(area.id) === true).map((area) => area.id)), [allAreas, selection]);

  // Resize handles: on the one selected gallery item, unless a lock holds it or it is being
  // dragged. A group has none: it does not resize. An area has them, whenever it is selected.
  const only = mode === 'edit' && selection?.length === 1 && moving === null ? allItems.find((item) => item.id === selection[0]) : undefined;
  const onlyArea = mode === 'edit' && !clean && selection?.length === 1 && moving === null ? allAreas.find((area) => area.id === selection[0]) : undefined;
  const handles =
    onlyArea !== undefined
      ? { id: onlyArea.id, rect: onlyArea.rect }
      : only === undefined || groupOf(doc, only.id) !== undefined || isEffectivelyLocked(doc, only.id)
        ? null
        : { id: only.id, rect: only.rect };

  // On a wall with stairs the centreline climbs with them where Arrange over the wall would (`wallRunClimbs`): Follow the
  // stairs on, the look's layout Row or Organic, no usable layout areas. Elsewhere the pieces hang level, and so does the line.
  const climbing = useMemo(() => {
    const stairs = stairsOf(doc);
    if (stairs === null || !wallRunClimbs(doc)) return null;
    // Nothing climbs when the profile is empty: the normal straight line then.
    const profile = liftProfile(doc, stairs);
    return profile.length === 0 ? null : { baseHeight: stairs.baseHeight, profile };
  }, [doc]);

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
      aria-label={label ?? `${doc.name}: wall ${formatLength(bounds.w, size)} wide by ${formatLength(bounds.h, size)} high`}
      data-mode={mode}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      width={width}
      height={height}
    >
      {!clean && <RoomLayer bounds={bounds} theme={theme} pxPerUnit={scale} />}
      <WallLayer bounds={bounds} color={doc.wall.color} theme={theme} />
      <TrimLayer wall={doc.wall} wallHeight={bounds.h} theme={theme} pxPerUnit={scale} />
      <FixturesLayer fixtures={fixtures} interactive={interactive} halos={!clean} {...fixtureLayer} />
      {!clean && <AreasLayer areas={areas} overlapping={overlapping} selected={selectedAreas} interactive={interactive} wallHeight={bounds.h} theme={theme} pxPerUnit={scale} />}
      {!clean && <CenterlineLayer bounds={bounds} centerlineHeight={doc.constraints.centerlineHeight} baseHeight={climbing?.baseHeight} liftProfile={climbing?.profile} theme={theme} />}
      {!clean && scaleCue !== null && (
        <ScaleCueLayer kind={scaleCue.kind} x={scaleCue.x} wallHeight={bounds.h} interactive={interactive} theme={theme} pxPerUnit={scale} />
      )}
      <ItemsLayer
        items={items}
        collisions={collisions}
        wallHeight={bounds.h}
        interactive={interactive}
        marks={!clean}
        pinned={chrome.pinned}
        dimmed={chrome.dimmed}
        theme={theme}
        pxPerUnit={scale}
      />
      {moving !== null && (
        <MovingLayer
          groupRef={movingRef}
          items={movingItems}
          fixtures={movingFixtures}
          areas={movingAreas}
          overlapping={overlapping}
          floorBound={moving.floorBound}
          outlines={chrome.travelling}
          collisions={collisions}
          {...fixtureLayer}
        />
      )}
      {!clean && <GuidesLayer
        outlines={chrome.staying}
        locks={chrome.locks}
        handles={handles}
        entered={chrome.entered}
        placing={placing}
        wallHeight={bounds.h}
        theme={theme}
        pxPerUnit={scale}
      >
        {overlay}
      </GuidesLayer>}
    </svg>
  );
});
