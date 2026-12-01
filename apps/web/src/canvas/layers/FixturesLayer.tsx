import { memo } from 'react';
import { fixtureRect } from '@salon/geometry';
import { clearanceHalo, fixtureBody } from '../../doc/fixtures';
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

function Door({ door, wallHeight, theme, pxPerUnit }: Shared & { door: DoorFixture }) {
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
  if (fixture.label === '' || Math.max(body.w, body.h) * pxPerUnit < theme.labelMinSizePx) return null;
  const centerX = body.x + body.w / 2;
  const shared = { text: fixture.label, x: centerX, theme, pxPerUnit };

  // Doors and windows are big enough to carry their name inside the opening.
  if (fixture.type !== 'fixture') {
    return <Label {...shared} y={flipY(body.y + body.h * 0.62, wallHeight)} baseline="central" />;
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
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const shared: Shared = { wallHeight: bounds.h, theme, pxPerUnit };
  const dash = theme.haloDashPx.map((n) => n / pxPerUnit).join(' ');

  return (
    <g data-layer="fixtures">
      <g data-part="halos" pointerEvents="none">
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
      </g>
      <g data-part="backing" pointerEvents="none">
        {fixtures.map(
          (f) => f.type !== 'fixture' && <rect key={f.id} {...rectToSvg(fixtureRect(f), bounds.h)} fill={wallColor} />,
        )}
      </g>
      {fixtures.map((f) => (
        <g
          key={f.id}
          data-id={f.id}
          data-kind="fixture"
          data-type={f.type}
          data-shape={f.type === 'fixture' ? f.shape : 'rect'}
          opacity={theme.fixtureOpacity}
          cursor={interactive ? 'move' : undefined}
        >
          <title>{f.label}</title>
          {f.type === 'door' && <Door door={f} {...shared} />}
          {f.type === 'window' && <Window window={f} {...shared} />}
          {f.type === 'fixture' && <Small fixture={f} {...shared} />}
          <FixtureLabel fixture={f} clearance={clearance} floor={labelFloor} {...shared} />
        </g>
      ))}
    </g>
  );
});
