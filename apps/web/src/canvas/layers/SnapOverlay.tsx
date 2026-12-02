import { sx, type SnapGuide } from '@salon/geometry';
import { useMemo } from 'react';
import { formatDocLength } from '../../doc/display';
import type { FixtureId, ItemId, WallDoc } from '../../doc/types';
import { hoverMeasure, type HoverMeasure } from '../../interaction/measure';
import { gapGuideSide, restingReadouts, SIDES, type MarkedReadouts, type Side } from '../../interaction/snap';
import { useTransientStore } from '../../store/useTransientStore';
import { labelHeightPx, labelWidthPx, layoutDimension } from '../dimension';
import type { CanvasTheme } from '../theme';
import { flipY, rectToSvg, type Point } from '../viewport';

interface Shared {
  wallHeight: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}

type Mark = 'exact' | 'under' | 'plain';

/**
 * One measurement: a line between two edges with a tick at each end and a label. `exact`
 * (the standard gap to a piece, the fixture clearance to a wall feature) is in the guide
 * colour and `under` in amber; the rest are neutral (`readoutMark`).
 * Presentation attributes only (A-29).
 */
function Dimension({
  from,
  to,
  text,
  mark,
  wallHeight,
  theme,
  pxPerUnit,
  always = false,
  ...rest
}: Shared & { from: Point; to: Point; text: string; mark: Mark; /** Too short to draw as a line (touching, say): the label is still shown. */ always?: boolean } & Record<`data-${string}`, string>) {
  const svg = (p: Point): Point => ({ x: p.x, y: flipY(p.y, wallHeight) });
  const layout = layoutDimension(svg(from), svg(to), text, pxPerUnit, {
    fontPx: theme.dimensionFontPx,
    tickPx: theme.dimensionTickPx,
    minPx: theme.dimensionMinPx,
  });
  if (layout === null && !always) return null;
  const colour = mark === 'exact' ? theme.guideStroke : mark === 'under' ? theme.collisionAmber : theme.dimensionStroke;
  const stroke = { stroke: colour, strokeWidth: theme.dimensionStrokePx / pxPerUnit };
  // With no room for a line, the label alone sits just above the point the two edges meet at.
  const w = labelWidthPx(text, theme.dimensionFontPx) / pxPerUnit;
  const h = labelHeightPx(theme.dimensionFontPx) / pxPerUnit;
  const at = svg(from);
  const label = layout?.label ?? { x: at.x - w / 2, y: at.y - h - 4 / pxPerUnit, w, h };
  return (
    <g {...rest} data-state={mark}>
      {layout !== null && <line {...layout.line} {...stroke} strokeOpacity={mark === 'plain' ? 0.7 : 1} />}
      {layout?.ticks.map((tick, i) => (
        <line key={i} {...tick} {...stroke} />
      ))}
      <rect
        x={label.x}
        y={label.y}
        width={label.w}
        height={label.h}
        rx={3 / pxPerUnit}
        fill={mark === 'plain' ? theme.dimensionLabelFill : colour}
        stroke={mark === 'plain' ? theme.dimensionLabelStroke : colour}
        strokeWidth={0.75 / pxPerUnit}
      />
      <text
        x={label.x + label.w / 2}
        y={label.y + label.h / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={theme.dimensionFontPx / pxPerUnit}
        fontFamily={theme.labelFontFamily}
        fontWeight={mark === 'plain' ? 400 : 600}
        fill={mark === 'plain' ? theme.dimensionLabelText : theme.dimensionMarkedText}
      >
        {text}
      </text>
    </g>
  );
}

/** A guide the moving piece has snapped to: a hairline through it and whatever it lines up with. */
function GuideLine({ guide, wallHeight, theme, pxPerUnit }: Shared & { guide: SnapGuide }) {
  const at = guide.pos2 / 2;
  const over = theme.guideOvershootPx / pxPerUnit;
  const ends =
    guide.axis === 'x'
      ? { x1: at, x2: at, y1: flipY(guide.to, wallHeight) - over, y2: flipY(guide.from, wallHeight) + over }
      : { x1: guide.from - over, x2: guide.to + over, y1: flipY(at, wallHeight), y2: flipY(at, wallHeight) };
  return <line data-guide={guide.kind} data-axis={guide.axis} {...ends} stroke={theme.guideStroke} strokeWidth={theme.guideStrokePx / pxPerUnit} />;
}

/** A 'gap' guide: the standard gap, drawn as a dimension between the two edges with its value. */
function GapGuide({ guide, unit, ...shared }: Shared & { guide: SnapGuide; unit: WallDoc['displayUnit'] }) {
  const side = gapGuideSide(guide);
  if (side === null || guide.edge === undefined) return null;
  const at = guide.pos2 / 2;
  const mid = Math.floor((guide.from + guide.to) / 2);
  const [from, to] = guide.axis === 'x' ? [{ x: at, y: mid }, { x: guide.edge, y: mid }] : [{ x: mid, y: at }, { x: mid, y: guide.edge }];
  const text = formatDocLength(sx(Math.abs(at - guide.edge)), unit);
  return <Dimension data-guide="gap" data-side={side} from={from} to={to} text={text} mark="exact" {...shared} />;
}

function Readouts({ readouts, doc, ...shared }: Shared & { readouts: MarkedReadouts; doc: WallDoc }) {
  return (
    <>
      {SIDES.map((side: Side) => {
        const readout = readouts[side];
        if (readout === undefined) return null;
        return (
          <Dimension
            key={side}
            data-readout={side}
            data-to={readout.toId}
            data-to-kind={readout.toKind}
            from={readout.from}
            to={readout.to}
            text={formatDocLength(readout.distance, doc.displayUnit)}
            mark={readout.mark}
            {...shared}
          />
        );
      })}
    </>
  );
}

/**
 * Hover-to-measure: with something selected and the pointer over another object, the
 * distance between the two (`interaction/measure.ts`), a light outline on the hovered object
 * so it is clear what is measured to, and, for a diagonal pair, a thin dashed extension from
 * the hovered object's edge to each line's end. Two that overlap get a tag saying so.
 */
function Measure({ measure, unit, ...shared }: Shared & { measure: HoverMeasure; unit: WallDoc['displayUnit'] }) {
  const { wallHeight, theme, pxPerUnit } = shared;
  const px = 1 / pxPerUnit;
  const box = rectToSvg(measure.to, wallHeight);
  const pad = 2 * px;
  const tagText = 'Overlapping';
  const tagW = labelWidthPx(tagText, theme.dimensionFontPx) * px;
  const tagH = labelHeightPx(theme.dimensionFontPx) * px;
  return (
    <g data-part="measure" data-to={measure.hoveredId} data-to-kind={measure.hoveredKind}>
      <rect
        data-part="measure-target"
        x={box.x - pad}
        y={box.y - pad}
        width={box.width + 2 * pad}
        height={box.height + 2 * pad}
        fill="none"
        stroke={theme.selectionStroke}
        strokeOpacity={0.55}
        strokeWidth={theme.selectionStrokePx * px}
      />
      {measure.lines === null ? (
        <g data-part="measure-overlap">
          <rect x={box.x + box.width / 2 - tagW / 2} y={box.y - tagH - 5 * px} width={tagW} height={tagH} rx={3 * px} fill={theme.collisionAmber} />
          <text
            x={box.x + box.width / 2}
            y={box.y - tagH / 2 - 5 * px}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={theme.dimensionFontPx * px}
            fontFamily={theme.labelFontFamily}
            fontWeight={600}
            fill={theme.dimensionMarkedText}
          >
            {tagText}
          </text>
        </g>
      ) : (
        measure.lines.map((line) => (
          <g key={line.axis}>
            {line.extension !== null && (
              <line
                data-part="measure-extension"
                x1={line.extension.from.x}
                y1={flipY(line.extension.from.y, wallHeight)}
                x2={line.extension.to.x}
                y2={flipY(line.extension.to.y, wallHeight)}
                stroke={theme.dimensionStroke}
                strokeOpacity={0.7}
                strokeWidth={theme.dimensionStrokePx * px}
                strokeDasharray={`${3 * px} ${3 * px}`}
              />
            )}
            <Dimension data-measure={line.axis} from={line.from} to={line.to} text={formatDocLength(sx(line.distance), unit)} mark={line.mark} always {...shared} />
          </g>
        ))
      )}
    </g>
  );
}

/**
 * Smart guides and gap readouts (SNAP-1, SNAP-2). While a piece or a selection is dragged,
 * or a library piece is held over the wall, it draws the lines the moving box has snapped
 * to and the gap on each of its four sides, to the nearest thing of any kind: a gallery
 * piece, a wall feature or the wall's edge. At rest, the four gaps of a single selected
 * piece, and of a single selected wall feature while the wall is open for editing
 * (`fixturesEditable`): in planning a wall feature is part of the wall and shows none. It reads the transient store itself, so a frame of a drag re-renders this and
 * nothing else on the wall.
 */
export function SnapOverlay({ doc, selection, fixturesEditable, ...shared }: Shared & { doc: WallDoc; selection: readonly string[]; fixturesEditable: boolean }) {
  const guides = useTransientStore((s) => s.guides);
  const live = useTransientStore((s) => s.readouts);
  const inGesture = useTransientStore((s) => s.moving !== null || s.placing !== null || s.resizing !== null);
  const marquee = useTransientStore((s) => s.marquee !== null);
  // The object under the pointer: only this overlay follows it, so hovering redraws nothing else.
  const hoveredId = useTransientStore((s) => s.hoveredId);
  const measure = useMemo(() => (inGesture || marquee ? null : hoverMeasure(doc, selection, hoveredId)), [doc, selection, hoveredId, inGesture, marquee]);
  const only = selection.length === 1 ? selection[0] : undefined;
  const resting = useMemo(
    () => {
      if (only === undefined) return null;
      const shows = doc.items[only as ItemId] !== undefined || (fixturesEditable && doc.fixtures[only as FixtureId] !== undefined);
      return shows ? restingReadouts(doc, only) : null;
    },
    [doc, only, fixturesEditable],
  );
  // While a measurement to the hovered object shows, it stands in for the four gaps at rest.
  const readouts = inGesture ? live : measure !== null ? null : resting;
  return (
    <g data-part="snap">
      {guides.map((guide) =>
        guide.kind === 'gap' ? (
          <GapGuide key={`${guide.axis}:${guide.pos2}:gap:${guide.sourceId}`} guide={guide} unit={doc.displayUnit} {...shared} />
        ) : (
          <GuideLine key={`${guide.axis}:${guide.pos2}:${guide.kind}`} guide={guide} {...shared} />
        ),
      )}
      {readouts !== null && <Readouts readouts={readouts} doc={doc} {...shared} />}
      {measure !== null && <Measure measure={measure} unit={doc.displayUnit} {...shared} />}
    </g>
  );
}
