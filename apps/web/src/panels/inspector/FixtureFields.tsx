import { rect, wallBounds } from '@salon/geometry';
import { cornerForCenter } from '../../doc/presets';
import { fixtureCenter, resizedAboutCenter } from '../../doc/fixtures';
import type { DoorFixture, Fixture, FixtureId, SmallFixture, WindowFixture } from '../../doc/types';
import { checkCasing, checkDiameterFits, checkHeightFits, checkWidthFits, type CheckContext } from '../../doc/validate';
import { updateFixture, type FixtureChange } from '../../store/actions/fixtures';
import { docStore, useDocStore } from '../../store/useDocStore';
import { TextField } from './fields';
import { LengthField } from './LengthField';

interface FieldsProps<F extends Fixture> {
  fixture: F;
  ctx: CheckContext;
  /** Only where it is on the wall; sizes and the name are left to the inspector. */
  positionOnly: boolean;
  change: (change: FixtureChange) => void;
}

function DoorFields({ fixture: door, ctx, positionOnly, change }: FieldsProps<DoorFixture>) {
  const { unit } = ctx;
  return (
    <>
      <LengthField label="From left" value={door.x} unit={unit} allowZero onCommit={(x) => change({ x })} />
      {!positionOnly && (
        <>
          <LengthField
            label="Width"
            value={door.width}
            unit={unit}
            validate={checkWidthFits('A door', ctx)}
            onCommit={(width) => change({ width })}
          />
          <LengthField
            label="Height"
            value={door.height}
            unit={unit}
            validate={checkHeightFits('A door', ctx)}
            onCommit={(height) => change({ height })}
          />
          <LengthField
            label="Casing"
            value={door.casingWidth}
            unit={unit}
            allowZero
            validate={checkCasing(door.width, unit)}
            onCommit={(casingWidth) => change({ casingWidth })}
          />
        </>
      )}
    </>
  );
}

function WindowFields({ fixture: win, ctx, positionOnly, change }: FieldsProps<WindowFixture>) {
  const { unit } = ctx;
  return (
    <>
      <LengthField label="From left" value={win.x} unit={unit} allowZero onCommit={(x) => change({ x })} />
      <LengthField
        label="Sill height"
        value={win.sillHeight}
        unit={unit}
        allowZero
        onCommit={(sillHeight) => change({ sillHeight })}
      />
      {!positionOnly && (
        <>
          <LengthField
            label="Width"
            value={win.width}
            unit={unit}
            validate={checkWidthFits('A window', ctx)}
            onCommit={(width) => change({ width })}
          />
          <LengthField
            label="Height"
            value={win.height}
            unit={unit}
            validate={checkHeightFits('A window', ctx)}
            onCommit={(height) => change({ height })}
          />
          <LengthField
            label="Casing"
            value={win.casingWidth}
            unit={unit}
            allowZero
            validate={checkCasing(win.width, unit)}
            onCommit={(casingWidth) => change({ casingWidth })}
          />
        </>
      )}
    </>
  );
}

function SmallFields({ fixture, ctx, positionOnly, change }: FieldsProps<SmallFixture>) {
  const { unit } = ctx;
  const center = fixtureCenter(fixture);
  const { w, h } = fixture.rect;
  // Position is given to the center, as a tape measure finds a switch or a thermostat.
  const moveCenter = (to: typeof center): void => {
    const corner = cornerForCenter(to, w, h);
    change({ rect: rect(corner.x, corner.y, w, h) });
  };
  return (
    <>
      <LengthField
        label="From left"
        value={center.x}
        unit={unit}
        allowZero
        onCommit={(x) => moveCenter({ x, y: center.y })}
      />
      <LengthField
        label="Center height"
        value={center.y}
        unit={unit}
        allowZero
        onCommit={(y) => moveCenter({ x: center.x, y })}
      />
      {!positionOnly &&
        (fixture.shape === 'circle' ? (
          <LengthField
            label="Diameter"
            value={w}
            unit={unit}
            validate={checkDiameterFits('A fixture', ctx)}
            onCommit={(d) => change({ rect: resizedAboutCenter(fixture, d, d) })}
          />
        ) : (
          <>
            <LengthField
              label="Width"
              value={w}
              unit={unit}
              validate={checkWidthFits('A fixture', ctx)}
              onCommit={(width) => change({ rect: resizedAboutCenter(fixture, width, h) })}
            />
            <LengthField
              label="Height"
              value={h}
              unit={unit}
              validate={checkHeightFits('A fixture', ctx)}
              onCommit={(height) => change({ rect: resizedAboutCenter(fixture, w, height) })}
            />
          </>
        ))}
    </>
  );
}

/**
 * The editable fields of one fixture. `positionOnly` is the short form the wall wizard
 * lists under each fixture; the inspector shows everything.
 */
export function FixtureFields({ fixture, positionOnly = false }: { fixture: Fixture; positionOnly?: boolean }) {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const ctx: CheckContext = { wall: wallBounds(wall), unit };
  const change = (c: FixtureChange): void => updateFixture(docStore, fixture.id as FixtureId, c);
  const shared = { ctx, positionOnly, change };

  return (
    <>
      {!positionOnly && <TextField label="Name" value={fixture.label} onCommit={(label) => change({ label })} />}
      {fixture.type === 'door' && <DoorFields fixture={fixture} {...shared} />}
      {fixture.type === 'window' && <WindowFields fixture={fixture} {...shared} />}
      {fixture.type === 'fixture' && <SmallFields fixture={fixture} {...shared} />}
    </>
  );
}
