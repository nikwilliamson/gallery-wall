import type { ReactNode } from 'react';
import type { Rect } from '../../doc/types';
import type { PlacingPreview } from '../../store/transientStore';
import type { CanvasTheme } from '../theme';
import { rectToSvg } from '../viewport';

export interface SelectionOutline {
  readonly id: string;
  /** What is selected, in wall coordinates. */
  readonly rect: Rect;
}

interface Shared {
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}

/** One outline per selected object, a little outside it. Also drawn inside the moving layer. */
export function SelectionOutlines({ outlines, wallHeight, theme, pxPerUnit }: Shared & { outlines: readonly SelectionOutline[] }) {
  const offset = theme.selectionOffsetPx / pxPerUnit;
  return (
    <>
      {outlines.map(({ id, rect }) => {
        const box = rectToSvg(rect, wallHeight);
        return (
          <rect
            key={id}
            data-selection-for={id}
            x={box.x - offset}
            y={box.y - offset}
            width={box.width + 2 * offset}
            height={box.height + 2 * offset}
            fill="none"
            stroke={theme.selectionStroke}
            strokeWidth={theme.selectionStrokePx / pxPerUnit}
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
 * attributes only.
 */
function LockBadge({ id, rect, wallHeight, theme, pxPerUnit }: Shared & SelectionOutline) {
  const box = rectToSvg(rect, wallHeight);
  const size = theme.lockBadgePx / pxPerUnit;
  const inset = 3 / pxPerUnit;
  // Inside the corner where the piece is big enough to hold it; centred on the corner where it is not.
  const fits = box.width >= size + 2 * inset && box.height >= size + 2 * inset;
  const x = fits ? box.x + box.width - size - inset : box.x + box.width - size / 2;
  const y = fits ? box.y + inset : box.y - size / 2;
  return (
    <g data-lock-for={id} transform={`translate(${x} ${y}) scale(${size / 16})`}>
      <title>Locked</title>
      <circle cx={8} cy={8} r={7.5} fill={theme.lockBadgeFill} stroke={theme.lockBadgeStroke} strokeWidth={0.75} />
      <path d="M5.75 7.5 V6 a2.25 2.25 0 0 1 4.5 0 V7.5" fill="none" stroke={theme.lockGlyphFill} strokeWidth={1.25} strokeLinecap="round" />
      <rect x={4.5} y={7.25} width={7} height={5} rx={1} fill={theme.lockGlyphFill} />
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
 * object, the lock badge on locked pieces that are selected or under the pointer, and
 * whatever the canvas draws for the gesture in flight (`children`: smart guides and gap
 * readouts, the marquee, the moving selection's readout, the ghost of a library piece).
 */
export function GuidesLayer({
  outlines,
  locks = [],
  placing = null,
  wallHeight,
  theme,
  pxPerUnit,
  children,
}: Shared & {
  outlines: readonly SelectionOutline[];
  /** Locked pieces that show their lock badge. */
  locks?: readonly SelectionOutline[];
  /** A library piece to draw where it would land. The canvas draws its own, in `children`. */
  placing?: PlacingPreview | null;
  children?: ReactNode;
}) {
  const shared: Shared = { wallHeight, theme, pxPerUnit };
  return (
    <g data-layer="guides" pointerEvents="none">
      <SelectionOutlines outlines={outlines} {...shared} />
      {locks.map((lock) => (
        <LockBadge key={lock.id} {...lock} {...shared} />
      ))}
      {placing !== null && <PlacingGhost placing={placing} {...shared} />}
      {children}
    </g>
  );
}
