import { memo } from 'react';
import type { Severity } from '../../doc/collisions';
import { itemName } from '../../doc/items';
import type { GalleryItem } from '../../doc/types';
import { CanvasView } from '../items/CanvasView';
import { FrameView } from '../items/FrameView';
import { MirrorView } from '../items/MirrorView';
import { ObjectView } from '../items/ObjectView';
import { ItemShadow } from '../items/ItemShadow';
import type { ItemViewProps } from '../items/shared';
import { ShelfView } from '../items/ShelfView';
import { TvView } from '../items/TvView';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';

function ItemView({ item, ...view }: ItemViewProps & { item: GalleryItem }) {
  switch (item.type) {
    case 'frame':
      return <FrameView item={item} {...view} />;
    case 'canvas':
      return <CanvasView item={item} {...view} />;
    case 'mirror':
      return <MirrorView item={item} {...view} />;
    case 'tv':
      return <TvView item={item} {...view} />;
    case 'shelf':
      return <ShelfView item={item} {...view} />;
    case 'object':
      return <ObjectView item={item} {...view} />;
  }
}

/**
 * One item's group. Memoized on the item object and the few values it is drawn from, so a
 * commit that leaves this item alone (Immer keeps its object) or a selection change does
 * not redraw it.
 */
const ItemGroup = memo(function ItemGroup({
  item,
  collision,
  interactive,
  pinned,
  dimmed,
  wallHeight,
  theme,
  pxPerUnit,
}: ItemViewProps & { item: GalleryItem; collision: Severity | undefined; interactive: boolean; pinned: boolean; dimmed: boolean }) {
  return (
    <g
      data-id={item.id}
      data-kind="item"
      data-type={item.type}
      data-shape={item.type === 'mirror' || item.type === 'object' ? item.shape : undefined}
      data-parent={item.parentId ?? undefined}
      data-collision={collision}
      data-locked={item.locked || pinned ? 'true' : undefined}
      data-group={item.groupId ?? undefined}
      data-dimmed={dimmed ? 'true' : undefined}
      data-rotation={item.rotation}
      opacity={dimmed ? theme.outsideGroupOpacity : undefined}
      cursor={interactive ? (item.locked || pinned ? 'default' : 'move') : undefined}
    >
      <title>{itemName(item)}</title>
      <ItemView item={item} wallHeight={wallHeight} theme={theme} pxPerUnit={pxPerUnit} />
    </g>
  );
});

/**
 * Gallery items (UX-2 layer 5), back to front in the order given (`itemOrder`). Each item's
 * group carries `data-id`, `data-kind="item"` and `data-type` for hit-testing. Behind them
 * all, in a group of their own, the shadows the pieces cast (`ItemShadow`), one per piece in
 * the same order: kept out of the item groups so a piece's box and hit area stay its own.
 * On top of them all, one outline per colliding item: solid red for an overlap, dashed
 * amber for too close (A-8).
 * The outline is the item's bounding box, which is what collides whatever its shape (A-23).
 */
export function ItemsLayer({
  items,
  collisions,
  wallHeight,
  interactive,
  marks = true,
  pinned,
  dimmed,
  theme,
  pxPerUnit,
}: {
  items: readonly GalleryItem[];
  /** Items that do not drag because a lock holds them or their group (LOCK-2). Left out: only each item's own lock counts. */
  pinned?: ReadonlySet<string>;
  /** Items outside the group that is entered: drawn a little fainter. */
  dimmed?: ReadonlySet<string>;
  /** The worst collision of each item that has one. */
  collisions: ReadonlyMap<string, Severity>;
  wallHeight: number;
  /** Edit mode: unlocked items show a move cursor. */
  interactive: boolean;
  /** Whether colliding items get their outlines. Off for a picture of the wall (PNG export). */
  marks?: boolean;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const inset = theme.collisionStrokePx / pxPerUnit / 2;
  return (
    <g data-layer="items">
      <g data-part="shadows" pointerEvents="none">
        {items.map((item) => (
          <ItemShadow key={item.id} item={item} wallHeight={wallHeight} theme={theme} dimmed={dimmed?.has(item.id) === true} />
        ))}
      </g>
      {items.map((item) => (
        <ItemGroup
          key={item.id}
          item={item}
          collision={collisions.get(item.id)}
          interactive={interactive}
          pinned={pinned?.has(item.id) === true}
          dimmed={dimmed?.has(item.id) === true}
          wallHeight={wallHeight}
          theme={theme}
          pxPerUnit={pxPerUnit}
        />
      ))}
      {marks && <g data-part="collisions" pointerEvents="none">
        {items.map((item) => {
          const severity = collisions.get(item.id);
          if (severity === undefined) return null;
          const box = rectToSvg(item.rect, wallHeight);
          return (
            <rect
              key={item.id}
              data-collision-for={item.id}
              data-severity={severity}
              // Drawn just inside the edge, so two overlapping items' outlines both stay visible.
              x={box.x + inset}
              y={box.y + inset}
              width={Math.max(0, box.width - 2 * inset)}
              height={Math.max(0, box.height - 2 * inset)}
              fill="none"
              stroke={severity === 'red' ? theme.collisionRed : theme.collisionAmber}
              strokeWidth={theme.collisionStrokePx / pxPerUnit}
              // Not colour alone: an overlap is a solid line, too close a dashed one.
              strokeDasharray={severity === 'amber' ? theme.collisionAmberDashPx.map((n) => n / pxPerUnit).join(' ') : undefined}
            />
          );
        })}
      </g>}
    </g>
  );
}
