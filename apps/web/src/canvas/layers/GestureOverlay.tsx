import { fixtureRect, sx } from '@salon/geometry';
import { useLayoutEffect, useRef } from 'react';
import { formatDocLength, formatDocSize } from '../../doc/display';
import type { WallDoc } from '../../doc/types';
import { boundsOf } from '../../interaction/move';
import { previewPieces } from '../../interaction/preview';
import { useTransientStore } from '../../store/useTransientStore';
import type { CanvasTheme } from '../theme';
import { PlacingGhost } from './GuidesLayer';
import { SnapOverlay } from './SnapOverlay';
import { rectToSvg, type Box } from '../viewport';

interface Shared {
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}

function Marquee({ box, wallHeight, theme, pxPerUnit }: Shared & { box: Box }) {
  return (
    <rect
      data-part="marquee"
      {...rectToSvg(box, wallHeight)}
      fill={theme.selectionStroke}
      fillOpacity={theme.marqueeFillOpacity}
      stroke={theme.selectionStroke}
      strokeWidth={theme.marqueeStrokePx / pxPerUnit}
    />
  );
}

/** Roughly how wide `text` is at the readout's size, in screen pixels, until the drawn text has been measured. */
const textWidthPx = (text: string, fontPx: number): number => text.length * fontPx * 0.5;

/** Space between the readout's text and the ends of its pill, in screen pixels. */
const PILL_PAD_PX = 8;

/**
 * The box around a multi-selection being dragged, with its size and where it is: width ×
 * height, then its left edge from the left corner and its bottom edge from the floor, in
 * the doc's display unit. Sized in screen pixels, so it reads the same at any zoom.
 */
function MoveReadout({ doc, wallHeight, theme, pxPerUnit }: Shared & { doc: WallDoc }) {
  const moving = useTransientStore((s) => s.moving);
  const offset = useTransientStore((s) => s.moveOffset);
  const label = useRef<SVGTextElement>(null);
  const pill = useRef<SVGRectElement>(null);
  // The pill is fitted to the text as drawn: SVG has no box that sizes itself to its text.
  useLayoutEffect(() => {
    const text = label.current;
    const back = pill.current;
    if (text === null || back === null || typeof text.getComputedTextLength !== 'function') return;
    const width = text.getComputedTextLength() + (2 * PILL_PAD_PX) / pxPerUnit;
    if (!(width > 0)) return;
    back.setAttribute('x', String(Number(text.getAttribute('x')) - width / 2));
    back.setAttribute('width', String(width));
  });
  if (moving === null || moving.ids.length < 2) return null;

  const ids = new Set(moving.ids);
  const { items, fixtures } = previewPieces(doc, { ids: moving.ids, copy: false }, offset);
  const bounds = boundsOf([
    ...items.filter((item) => ids.has(item.id)).map((item) => item.rect),
    ...(moving.copy ? [] : fixtures.filter((f) => ids.has(f.id)).map(fixtureRect)),
  ]);
  if (bounds === null) return null;

  const unit = doc.displayUnit;
  const text = [
    formatDocSize(sx(bounds.w), sx(bounds.h), unit),
    `left edge ${formatDocLength(sx(bounds.x), unit)}`,
    `bottom edge ${formatDocLength(sx(bounds.y), unit)}`,
  ].join(' · ');

  const box = rectToSvg(bounds, wallHeight);
  // A little outside the pieces' own outlines, so the two do not run together.
  const pad = (theme.selectionOffsetPx + 4) / pxPerUnit;
  const font = theme.readoutFontPx / pxPerUnit;
  const pillH = (theme.readoutFontPx + 8) / pxPerUnit;
  const pillW = (textWidthPx(text, theme.readoutFontPx) + 2 * PILL_PAD_PX) / pxPerUnit;
  const cx = box.x + box.width / 2;
  const top = box.y + box.height + pad + theme.readoutGapPx / pxPerUnit;
  return (
    <g data-part="move-readout">
      <rect
        data-part="move-bounds"
        x={box.x - pad}
        y={box.y - pad}
        width={box.width + 2 * pad}
        height={box.height + 2 * pad}
        fill="none"
        stroke={theme.selectionStroke}
        strokeWidth={theme.selectionStrokePx / pxPerUnit}
        strokeDasharray={theme.moveBoundsDashPx.map((n) => n / pxPerUnit).join(' ')}
      />
      <rect ref={pill} x={cx - pillW / 2} y={top} width={pillW} height={pillH} rx={pillH / 2} fill={theme.readoutFill} />
      <text
        ref={label}
        data-part="move-readout-text"
        x={cx}
        y={top + pillH / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={font}
        fontFamily={theme.labelFontFamily}
        fill={theme.readoutText}
      >
        {text}
      </text>
    </g>
  );
}

/**
 * The size of the piece being resized, under it: width × height in the doc's display unit
 * and, when that is exactly a standard frame size, a tag naming it (`11 × 14`). Sized in
 * screen pixels and laid out from an estimate of the text's width, side by side.
 */
function ResizeReadout({ doc, wallHeight, theme, pxPerUnit }: Shared & { doc: WallDoc }) {
  const resizing = useTransientStore((s) => s.resizing);
  if (resizing === null) return null;
  const { rect, sizeName } = resizing;
  const text = formatDocSize(rect.w, rect.h, doc.displayUnit);
  const box = rectToSvg(rect, wallHeight);
  const px = 1 / pxPerUnit;
  const pillH = (theme.readoutFontPx + 8) * px;
  const sizeW = (textWidthPx(text, theme.readoutFontPx) + 2 * PILL_PAD_PX) * px;
  const tagW = sizeName === null ? 0 : (textWidthPx(sizeName, theme.readoutFontPx) + 2 * PILL_PAD_PX) * px;
  const between = sizeName === null ? 0 : 4 * px;
  const left = box.x + box.width / 2 - (sizeW + between + tagW) / 2;
  const top = box.y + box.height + (theme.selectionOffsetPx + theme.readoutGapPx) * px;
  const label = {
    y: top + pillH / 2,
    textAnchor: 'middle',
    dominantBaseline: 'central',
    fontSize: theme.readoutFontPx * px,
    fontFamily: theme.labelFontFamily,
  } as const;
  return (
    <g data-part="resize-readout">
      <rect x={left} y={top} width={sizeW} height={pillH} rx={pillH / 2} fill={theme.readoutFill} />
      <text data-part="resize-readout-text" x={left + sizeW / 2} {...label} fill={theme.readoutText}>
        {text}
      </text>
      {sizeName !== null && (
        <g data-part="size-tag">
          <rect
            x={left + sizeW + between}
            y={top}
            width={tagW}
            height={pillH}
            rx={pillH / 2}
            fill={theme.sizeTagFill}
            stroke={theme.selectionStroke}
            strokeWidth={px}
          />
          <text x={left + sizeW + between + tagW / 2} {...label} fontWeight={600} fill={theme.sizeTagText}>
            {sizeName}
          </text>
        </g>
      )}
    </g>
  );
}

/** The library piece held over the wall. Its own subscriber, so the wall is not re-rendered as it moves. */
function Placing(shared: Shared) {
  const placing = useTransientStore((s) => s.placing);
  return placing === null ? null : <PlacingGhost placing={placing} {...shared} />;
}

/**
 * What the gesture in flight draws over the wall: the ghost of a library piece, the smart
 * guides and gap readouts, the marquee, the bounding box and readout of a
 * multi-selection being dragged, and the size readout of a piece being resized. Each part reads the transient store itself, so these are
 * the only parts of the canvas that re-render on each frame of a gesture.
 */
export function GestureOverlay({ doc, selection, fixturesEditable, ...shared }: Shared & { doc: WallDoc; selection: readonly string[]; fixturesEditable: boolean }) {
  const marquee = useTransientStore((s) => s.marquee);
  return (
    <>
      <Placing {...shared} />
      <SnapOverlay doc={doc} selection={selection} fixturesEditable={fixturesEditable} {...shared} />
      {marquee !== null && <Marquee box={marquee} {...shared} />}
      <MoveReadout doc={doc} {...shared} />
      <ResizeReadout doc={doc} {...shared} />
    </>
  );
}
