import { memo, useId } from 'react';
import { doorStyle, fixtureRect, pitchLine, stairProfile, sx, type StairsFixture } from '@salon/geometry';
import { clearanceHalo, fixtureBody, panelsOfDoor } from '../../doc/fixtures';
import type { DoorFixture, Fixture, Rect, SmallFixture, Sx, WindowFixture } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY, rectToSvg } from '../viewport';

interface Shared {
  wallHeight: number;
  theme: CanvasTheme;
  /** Screen pixels per viewBox unit, for the parts drawn at a fixed screen size. */
  pxPerUnit: number;
}

function Label({ text, x, y, baseline, theme, pxPerUnit }: Omit<Shared, 'wallHeight'> & {
  text: string;
  x: number;
  /** svg y of the text's reference line. */
  y: number;
  baseline: 'central' | 'hanging' | 'auto';
}) {
  return (
    <text
      data-part="label"
      x={x}
      y={y}
      textAnchor="middle"
      dominantBaseline={baseline}
      fontSize={theme.labelFontPx / pxPerUnit}
      fontFamily={theme.labelFontFamily}
      fill={theme.labelFill}
      pointerEvents="none"
    >
      {text}
    </text>
  );
}

/** Where along its height a door or window carries its name, as a fraction up from its bottom edge. */
const OPENING_LABEL_AT = 0.62;

/** Whether the fixture is big enough on screen, and named, to be labelled. */
function isLabelled(fixture: Fixture, theme: CanvasTheme, pxPerUnit: number): boolean {
  const body = fixtureBody(fixture);
  return fixture.label !== '' && Math.max(body.w, body.h) * pxPerUnit >= theme.labelMinSizePx;
}

function HingedDoor({ door, wallHeight, theme, pxPerUnit }: Shared & { door: DoorFixture }) {
  const stroke = { stroke: theme.fixtureStroke, strokeWidth: theme.fixtureStrokePx / pxPerUnit };
  const opening = rectToSvg(fixtureBody(door), wallHeight);
  // A knob, so the opening reads as a door: 36" up where it fits, 3" in from the right edge.
  const knobY = Math.min(36 * 16, door.height / 2);
  const knobInset = Math.min(3 * 16, door.width / 4);
  return (
    <>
      <rect data-part="casing" {...rectToSvg(fixtureRect(door), wallHeight)} fill={theme.casingFill} {...stroke} />
      <rect data-part="opening" {...opening} fill={theme.doorFill} {...stroke} />
      <circle
        data-part="knob"
        cx={opening.x + opening.width - knobInset}
        cy={flipY(knobY, wallHeight)}
        r={Math.min(16, door.width / 12)}
        fill={theme.fixtureStroke}
      />
    </>
  );
}

/**
 * A folding door shut, in elevation: the opening divided into its panels by hinge lines,
 * a heavier line where two pairs meet, and a pull on each leading panel. The lines break
 * around the door's name, which sits on the middle of the opening.
 */
function FoldingDoor({ door, wallHeight, theme, pxPerUnit }: Shared & { door: DoorFixture }) {
  const stroke = { stroke: theme.fixtureStroke, strokeWidth: theme.fixtureStrokePx / pxPerUnit };
  const body = fixtureBody(door);
  const opening = rectToSvg(body, wallHeight);
  const { panels, folds, meeting, pulls } = panelsOfDoor(door);

  // svg y runs down: a line goes from the top of the opening to its bottom, less the label's band.
  const top = opening.y;
  const bottom = opening.y + opening.height;
  const labelY = flipY(body.y + body.h * OPENING_LABEL_AT, wallHeight);
  const gap = isLabelled(door, theme, pxPerUnit) ? (theme.labelFontPx * 0.9) / pxPerUnit : 0;
  const spans: Array<[number, number]> =
    gap > 0 && labelY - gap > top && labelY + gap < bottom ? [[top, labelY - gap], [labelY + gap, bottom]] : [[top, bottom]];
  const line = (part: 'fold' | 'meeting', x: number, widthPx: number) =>
    spans.map(([y1, y2]) => (
      <line
        key={`${part}:${x}:${y1}`}
        data-part={part}
        x1={x}
        x2={x}
        y1={y1}
        y2={y2}
        stroke={theme.fixtureStroke}
        strokeWidth={widthPx / pxPerUnit}
      />
    ));

  // Each leaf is a two-panel door: an upper and a lower recess either side of a rail, which
  // sits at the height of the door's name so the name is never written across an outline.
  const inset = theme.doorPanelInset;
  const rail = Math.max(inset / 2, gap);
  const recesses: Array<[number, number]> = [[top + inset, labelY - rail], [labelY + rail, bottom - inset]];
  const pullRadius = Math.min(16, (panels[0]?.w ?? 0) / 8);
  return (
    <>
      <rect data-part="casing" {...rectToSvg(fixtureRect(door), wallHeight)} fill={theme.casingFill} {...stroke} />
      <rect data-part="opening" {...opening} fill={theme.doorFill} {...stroke} />
      {panels.map((panel, i) => {
        const p = rectToSvg(panel, wallHeight);
        // A recessed-panel hint, once the leaf is wide enough on screen to hold one.
        const recessed = panel.w * pxPerUnit >= theme.doorPanelInsetMinPx && panel.w > 2 * inset;
        return (
          <g key={panel.x} data-part="panel" data-panel={i}>
            {recessed &&
              recesses.map(
                ([y1, y2]) =>
                  y2 > y1 && (
                    <rect
                      key={y1}
                      data-part="panel-inset"
                      x={p.x + inset}
                      y={y1}
                      width={p.width - 2 * inset}
                      height={y2 - y1}
                      fill="none"
                      stroke={theme.fixtureStroke}
                      strokeOpacity={theme.doorPanelInsetOpacity}
                      strokeWidth={theme.doorPanelInsetStrokePx / pxPerUnit}
                    />
                  ),
              )}
          </g>
        );
      })}
      {folds.map((x) => line('fold', x, theme.doorFoldStrokePx))}
      {meeting !== null && line('meeting', meeting, theme.doorMeetingStrokePx)}
      {pulls.map((pull) => (
        <circle
          key={pull.x}
          data-part="pull"
          cx={pull.x}
          cy={flipY(pull.y, wallHeight)}
          r={pullRadius}
          fill={theme.fixtureStroke}
        />
      ))}
    </>
  );
}

function Door(props: Shared & { door: DoorFixture }) {
  return doorStyle(props.door) === 'hinged' ? <HingedDoor {...props} /> : <FoldingDoor {...props} />;
}

function Window({ window: win, wallHeight, theme, pxPerUnit }: Shared & { window: WindowFixture }) {
  const stroke = { stroke: theme.fixtureStroke, strokeWidth: theme.fixtureStrokePx / pxPerUnit };
  const opening = rectToSvg(fixtureBody(win), wallHeight);
  const sashY = opening.y + opening.height / 2;
  return (
    <>
      <rect data-part="casing" {...rectToSvg(fixtureRect(win), wallHeight)} fill={theme.casingFill} {...stroke} />
      <rect data-part="opening" {...opening} fill={theme.windowFill} {...stroke} />
      <line data-part="sash" x1={opening.x} x2={opening.x + opening.width} y1={sashY} y2={sashY} {...stroke} />
    </>
  );
}

/** A point list as an svg path's `d`, in svg coordinates. */
const pathOf = (pts: ReadonlyArray<{ x: number; y: number }>, wallHeight: number): string =>
  pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${flipY(p.y, wallHeight)}`).join(' ');

/**
 * A flight of stairs in elevation: the stepped mass from the lower floor to the upper, a
 * nosing mark on each tread, the skirt board along the nosing line and the rail above it.
 * The parts the flight leaves out (no skirt, no rail) are not drawn.
 */
function Stairs({ stairs, wallHeight, wallWidth, theme, pxPerUnit }: Shared & { stairs: StairsFixture; wallWidth: Sx }) {
  const stroke = { stroke: theme.fixtureStroke, strokeWidth: theme.fixtureStrokePx / pxPerUnit };
  const profile = stairProfile(stairs, wallWidth);
  const line = pitchLine(stairs, wallWidth);
  const last = profile[profile.length - 1];
  const first = profile[0];
  // The mass is closed down to the floor at both ends of the profile.
  const body =
    first === undefined || last === undefined
      ? ''
      : `${pathOf(profile, wallHeight)} L${last.x} ${flipY(0, wallHeight)} L${first.x} ${flipY(0, wallHeight)} Z`;
  // Each tread's nosing: a short line at the top of its riser, out over the step below.
  const dir = stairs.rises === 'right' ? -1 : 1;
  const nosings: Array<{ x: number; y: number }> = [];
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (a.x === b.x && a.y !== b.y) nosings.push({ x: a.x, y: Math.max(a.y, b.y) });
  }
  // The mass is hatched like a keep-clear area (AreasLayer): the no-zone it is.
  const hatchId = `stairs-hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const spacing = theme.keepOutHatchSpacingPx / pxPerUnit;
  const upTo = (offset: number) => line.map((p) => ({ x: p.x, y: p.y + offset }));
  return (
    <>
      <defs>
        <pattern id={hatchId} patternUnits="userSpaceOnUse" width={spacing} height={spacing} patternTransform="rotate(45)">
          <line x1={0} x2={0} y1={0} y2={spacing} stroke={theme.keepOutHatchStroke} strokeOpacity={theme.keepOutHatchOpacity} strokeWidth={(theme.keepOutHatchWidthPx * 2) / pxPerUnit} />
        </pattern>
      </defs>
      <path data-part="body" d={body} fill={`url(#${hatchId})`} {...stroke} />
      {stairs.skirt !== null && (
        <path
          data-part="skirt"
          d={`${pathOf(upTo(stairs.skirt.height), wallHeight)} ${[...line].reverse().map((p) => `L${p.x} ${flipY(p.y, wallHeight)}`).join(' ')} Z`}
          fill={theme.stairsSkirtFill}
          fillOpacity={theme.stairsSkirtOpacity}
          {...stroke}
        />
      )}
      {nosings.map((n) => (
        <line
          key={`${n.x}:${n.y}`}
          data-part="nosing"
          x1={n.x}
          x2={n.x + dir * stairs.nosing}
          y1={flipY(n.y, wallHeight)}
          y2={flipY(n.y, wallHeight)}
          stroke={theme.fixtureStroke}
          strokeWidth={theme.stairsNosingStrokePx / pxPerUnit}
        />
      ))}
      {stairs.rail !== null && (
        <polyline
          data-part="rail"
          points={upTo(stairs.rail.height).map((p) => `${p.x},${flipY(p.y, wallHeight)}`).join(' ')}
          fill="none"
          stroke={theme.stairsRailStroke}
          strokeWidth={theme.stairsRailStrokePx / pxPerUnit}
        />
      )}
    </>
  );
}

function Small({ fixture, wallHeight, theme, pxPerUnit }: Shared & { fixture: SmallFixture }) {
  const stroke = { stroke: theme.fixtureStroke, strokeWidth: theme.fixtureStrokePx / pxPerUnit };
  const box = rectToSvg(fixture.rect, wallHeight);
  if (fixture.shape === 'circle') {
    return (
      <circle
        data-part="body"
        cx={box.x + box.width / 2}
        cy={box.y + box.height / 2}
        r={Math.min(box.width, box.height) / 2}
        fill={theme.fixtureFill}
        {...stroke}
      />
    );
  }
  return <rect data-part="body" {...box} rx={Math.min(4, box.width / 8, box.height / 8)} fill={theme.fixtureFill} {...stroke} />;
}

/** Past this the halo is too far from the fixture for the name to sit outside it. */
const MAX_LABEL_OFFSET_PX = 24;

function FixtureLabel({
  fixture,
  clearance,
  floor,
  wallHeight,
  theme,
  pxPerUnit,
}: Shared & {
  fixture: Fixture;
  clearance: number;
  /** Labels stay above this height: the top of the baseboard, or the floor. */
  floor: number;
}) {
  const body = fixtureBody(fixture);
  if (!isLabelled(fixture, theme, pxPerUnit)) return null;
  const centerX = body.x + body.w / 2;
  const shared = { text: fixture.label, x: centerX, theme, pxPerUnit };

  // Doors and windows are big enough to carry their name inside the opening.
  if (fixture.type !== 'fixture') {
    return <Label {...shared} y={flipY(body.y + body.h * OPENING_LABEL_AT, wallHeight)} baseline="central" />;
  }
  // A small fixture's name goes just outside its clearance halo: under it, or over it when
  // that would run into the baseboard or the floor.
  const outside = clearance * pxPerUnit <= MAX_LABEL_OFFSET_PX ? clearance : 0;
  const gap = outside + 4 / pxPerUnit;
  const roomBelow = body.y - gap - theme.labelFontPx / pxPerUnit >= floor;
  return roomBelow ? (
    <Label {...shared} y={flipY(body.y, wallHeight) + gap} baseline="hanging" />
  ) : (
    <Label {...shared} y={flipY(body.y + body.h, wallHeight) - gap} baseline="auto" />
  );
}

/**
 * Doors, windows and small fixtures (UX-2 layer 3), drawn subdued so they read as part of
 * the wall and not of the arrangement (FIX-3). Each carries `data-id` and
 * `data-kind="fixture"` for hit-testing. Behind them, one faint dashed halo per fixture
 * marks the clearance gallery items should keep.
 */
export const FixturesLayer = memo(function FixturesLayer({
  fixtures,
  bounds,
  clearance,
  wallColor,
  labelFloor,
  interactive,
  halos = true,
  theme,
  pxPerUnit,
}: {
  fixtures: readonly Fixture[];
  bounds: Rect;
  clearance: Sx;
  /** Painted behind doors and windows, so trim stops at their casing instead of showing through. */
  wallColor: string;
  /** Fixture names are kept above this height: the top of the baseboard, or the floor. */
  labelFloor: number;
  /** Edit mode: fixtures show a move cursor. */
  interactive: boolean;
  /** Whether the clearance halos are drawn. Off for a picture of the wall (PNG export). */
  halos?: boolean;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const shared: Shared = { wallHeight: bounds.h, theme, pxPerUnit };
  const dash = theme.haloDashPx.map((n) => n / pxPerUnit).join(' ');

  return (
    <g data-layer="fixtures">
      {halos && <g data-part="halos" pointerEvents="none">
        {fixtures.map((f) => {
          const halo = clearanceHalo(f, clearance, bounds);
          return (
            halo !== null && (
              <rect
                key={f.id}
                data-halo-for={f.id}
                {...rectToSvg(halo, bounds.h)}
                fill="none"
                stroke={theme.haloStroke}
                strokeOpacity={theme.haloOpacity}
                strokeWidth={theme.haloStrokePx / pxPerUnit}
                strokeDasharray={dash}
              />
            )
          );
        })}
      </g>}
      <g data-part="backing" pointerEvents="none">
        {fixtures.map(
          (f) => f.type !== 'fixture' && f.type !== 'stairs' && <rect key={f.id} {...rectToSvg(fixtureRect(f), bounds.h)} fill={wallColor} />,
        )}
      </g>
      {fixtures.map((f) => (
        <g
          key={f.id}
          data-id={f.id}
          data-kind="fixture"
          data-type={f.type}
          data-shape={f.type === 'fixture' ? f.shape : 'rect'}
          data-door-style={f.type === 'door' ? doorStyle(f) : undefined}
          opacity={theme.fixtureOpacity}
          cursor={interactive ? 'move' : undefined}
        >
          <title>{f.label}</title>
          {f.type === 'door' && <Door door={f} {...shared} />}
          {f.type === 'window' && <Window window={f} {...shared} />}
          {f.type === 'fixture' && <Small fixture={f} {...shared} />}
          {f.type === 'stairs' && <Stairs stairs={f} wallWidth={sx(bounds.x + bounds.w)} {...shared} />}
          <FixtureLabel fixture={f} clearance={clearance} floor={labelFloor} {...shared} />
        </g>
      ))}
    </g>
  );
});
