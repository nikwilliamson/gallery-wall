import type { ReactNode } from 'react';
import type { Rect } from '../../doc/types';
import { HANDLES, handleDirection, type Handle } from '../../interaction/resize';
import type { PlacingPreview } from '../../store/transientStore';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';

export interface SelectionOutline {
  readonly id: string;
  /** What is selected, in wall coordinates. */
  readonly rect: Rect;
  /** The key object: the piece the others align to. Its outline is heavier. */
  readonly isKey?: boolean;
  /** A group: one dashed outline around all its pieces, in place of an outline on each. */
  readonly group?: boolean;
}

interface Shared {
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}

/** One outline per selected object, a little outside it. Also drawn inside the moving layer. */
export function SelectionOutlines({ outlines, wallHeight, theme, pxPerUnit }: Shared & { outlines: readonly SelectionOutline[] }) {
  return (
    <>
      {outlines.map(({ id, rect, isKey = false, group = false }) => {
        const box = rectToSvg(rect, wallHeight);
        // The key object's heavier line grows outward, so the gap inside it stays the same.
        const offset = (theme.selectionOffsetPx + (isKey ? (theme.keyObjectStrokePx - theme.selectionStrokePx) / 2 : 0)) / pxPerUnit;
        return (
          <rect
            key={id}
            data-selection-for={id}
            data-selection-kind={group ? 'group' : undefined}
            data-key-object={isKey ? 'true' : undefined}
            strokeDasharray={group ? theme.groupDashPx.map((n) => n / pxPerUnit).join(' ') : undefined}
            x={box.x - offset}
            y={box.y - offset}
            width={box.width + 2 * offset}
            height={box.height + 2 * offset}
            fill="none"
            stroke={theme.selectionStroke}
            strokeWidth={(isKey ? theme.keyObjectStrokePx : theme.selectionStrokePx) / pxPerUnit}
            pointerEvents="none"
          />
        );
      })}
    </>
  );
}

/**
 * The lock badge (LOCK-2): a padlock on a small disc, pinned inside the piece's top-right
 * corner at a fixed size on screen. Drawn in a 16-unit box and scaled, with presentation
 * attributes only. The canvas also puts it on a selected wall feature outside the wall-features step.
 */
export function LockBadge({ id, rect, title = 'Locked', wallHeight, theme, pxPerUnit }: Shared & SelectionOutline & { title?: string }) {
  const box = rectToSvg(rect, wallHeight);
  const size = theme.lockBadgePx / pxPerUnit;
  const inset = 3 / pxPerUnit;
  // Inside the corner where the piece is big enough to hold it; centred on the corner where it is not.
  const fits = box.width >= size + 2 * inset && box.height >= size + 2 * inset;
  const x = fits ? box.x + box.width - size - inset : box.x + box.width - size / 2;
  const y = fits ? box.y + inset : box.y - size / 2;
  return (
    <g data-lock-for={id} transform={`translate(${x} ${y}) scale(${size / 16})`}>
      <title>{title}</title>
      <circle cx={8} cy={8} r={7.5} fill={theme.lockBadgeFill} stroke={theme.lockBadgeStroke} strokeWidth={0.75} />
      <path d="M5.75 7.5 V6 a2.25 2.25 0 0 1 4.5 0 V7.5" fill="none" stroke={theme.lockGlyphFill} strokeWidth={1.25} strokeLinecap="round" />
      <rect x={4.5} y={7.25} width={7} height={5} rx={1} fill={theme.lockGlyphFill} />
    </g>
  );
}

/**
 * A wall feature that is no longer wholly on the wall (G6: the wall was made smaller under
 * it): a red dashed box round it, casing and all, and a tag that says so, at a fixed size
 * on screen. The tag sits over the feature's top-left corner, or just inside the box when
 * that corner is above the wall.
 */
export function OffWallMark({ id, rect, wallHeight, theme, pxPerUnit }: Shared & SelectionOutline) {
  const box = rectToSvg(rect, wallHeight);
  const px = 1 / pxPerUnit;
  const text = 'Off the wall';
  const font = theme.dimensionFontPx;
  const w = (text.length * font * 0.56 + 10) * px;
  const h = (font + 6) * px;
  return (
    <g data-off-wall-for={id}>
      <title>This no longer fits on the wall</title>
      <rect
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        fill="none"
        stroke={theme.collisionRed}
        strokeWidth={1.5 * px}
        strokeDasharray={`${5 * px} ${3 * px}`}
      />
      <rect x={box.x} y={box.y + 3 * px} width={w} height={h} rx={3 * px} fill={theme.collisionRed} />
      <text
        x={box.x + w / 2}
        y={box.y + 3 * px + h / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={font * px}
        fontFamily={theme.labelFontFamily}
        fontWeight={600}
        fill={theme.readoutText}
      >
        {text}
      </text>
    </g>
  );
}

/**
 * The boundary of the group that is entered (GROUP-2): a faint dotted box a little outside
 * its pieces, so it is plain which pieces a click now picks one at a time.
 */
function EnteredBoundary({ id, rect, wallHeight, theme, pxPerUnit }: Shared & SelectionOutline) {
  const box = rectToSvg(rect, wallHeight);
  const offset = (theme.selectionOffsetPx + 5) / pxPerUnit;
  return (
    <rect
      data-entered-group={id}
      x={box.x - offset}
      y={box.y - offset}
      width={box.width + 2 * offset}
      height={box.height + 2 * offset}
      rx={3 / pxPerUnit}
      fill="none"
      stroke={theme.selectionStroke}
      strokeOpacity={theme.enteredStrokeOpacity}
      strokeWidth={theme.selectionStrokePx / pxPerUnit}
      strokeDasharray={theme.enteredDashPx.map((n) => n / pxPerUnit).join(' ')}
    />
  );
}

const HANDLE_CURSORS: Record<Handle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

/**
 * The eight resize handles of the one selected piece (SEL-5): small squares on its
 * selection outline, the same size on screen at every zoom. Each carries `data-handle` for
 * hit-testing, and takes the pointer although the rest of this layer does not. On a piece
 * too small on screen to hold all eight apart, the edge handles give way to the corners.
 */
function ResizeHandles({ id, rect, wallHeight, theme, pxPerUnit }: Shared & SelectionOutline) {
  const box = rectToSvg(rect, wallHeight);
  const offset = theme.selectionOffsetPx / pxPerUnit;
  const size = theme.handlePx / pxPerUnit;
  const x0 = box.x - offset;
  const y0 = box.y - offset;
  const w = box.width + 2 * offset;
  const h = box.height + 2 * offset;
  const roomFor = (length: number): boolean => length * pxPerUnit >= theme.handlePx * 3.5;
  return (
    <g data-part="resize-handles" data-handles-for={id}>
      {HANDLES.map((handle) => {
        const d = handleDirection(handle);
        if ((d.x === 0 && !roomFor(w)) || (d.y === 0 && !roomFor(h))) return null;
        // Wall y points up and svg y down: the top handles are at the smaller y.
        const cx = x0 + ((d.x + 1) / 2) * w;
        const cy = y0 + ((1 - d.y) / 2) * h;
        return (
          <rect
            key={handle}
            data-handle={handle}
            data-handle-for={id}
            x={cx - size / 2}
            y={cy - size / 2}
            width={size}
            height={size}
            fill={theme.handleFill}
            stroke={theme.selectionStroke}
            strokeWidth={theme.selectionStrokePx / pxPerUnit}
            cursor={HANDLE_CURSORS[handle]}
            pointerEvents="all"
          />
        );
      })}
    </g>
  );
}

/** The true-scale outline of a library piece held over the wall, where it would land. */
export function PlacingGhost({ placing, wallHeight, theme, pxPerUnit }: Shared & { placing: PlacingPreview }) {
  const ghostBox = rectToSvg(placing.rect, wallHeight);
  const ghost = {
    fill: theme.ghostFill,
    fillOpacity: theme.ghostFillOpacity,
    stroke: theme.ghostStroke,
    strokeWidth: theme.ghostStrokePx / pxPerUnit,
    strokeDasharray: theme.ghostDashPx.map((n) => n / pxPerUnit).join(' '),
  };
  return (
    <g data-part="placing-ghost" data-piece={placing.pieceId}>
      <rect {...ghostBox} {...ghost} fill={placing.shape === 'rect' ? ghost.fill : 'none'} />
      {placing.shape !== 'rect' && (
        <ellipse
          cx={ghostBox.x + ghostBox.width / 2}
          cy={ghostBox.y + ghostBox.height / 2}
          rx={(placing.shape === 'round' ? Math.min(ghostBox.width, ghostBox.height) : ghostBox.width) / 2}
          ry={(placing.shape === 'round' ? Math.min(ghostBox.width, ghostBox.height) : ghostBox.height) / 2}
          {...ghost}
          strokeDasharray={undefined}
        />
      )}
    </g>
  );
}

/**
 * Selection chrome, on top of everything (UX-2 layer 6): an outline around each selected
 * object, the lock badge on locked pieces that are selected or under the pointer, the
 * resize handles of a single selected piece, and
 * whatever the canvas draws for the gesture in flight (`children`: smart guides and gap
 * readouts, the marquee, the moving selection's readout, the ghost of a library piece).
 */
export function GuidesLayer({
  outlines,
  locks = [],
  handles = null,
  entered = null,
  placing = null,
  wallHeight,
  theme,
  pxPerUnit,
  children,
}: Shared & {
  outlines: readonly SelectionOutline[];
  /** Locked pieces that show their lock badge. */
  locks?: readonly SelectionOutline[];
  /** The piece that shows resize handles. */
  handles?: SelectionOutline | null;
  /** The group that is entered, and its bounding box. */
  entered?: SelectionOutline | null;
  /** A library piece to draw where it would land. The canvas draws its own, in `children`. */
  placing?: PlacingPreview | null;
  children?: ReactNode;
}) {
  const shared: Shared = { wallHeight, theme, pxPerUnit };
  return (
    <g data-layer="guides" pointerEvents="none">
      {entered !== null && <EnteredBoundary {...entered} {...shared} />}
      <SelectionOutlines outlines={outlines} {...shared} />
      {locks.map((lock) => (
        <LockBadge key={lock.id} {...lock} {...shared} />
      ))}
      {placing !== null && <PlacingGhost placing={placing} {...shared} />}
      {children}
      {handles !== null && <ResizeHandles {...handles} {...shared} />}
    </g>
  );
}
