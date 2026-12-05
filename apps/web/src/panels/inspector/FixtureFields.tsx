import { doorStyle, fixtureRect, wallBounds, type DoorStyle } from '@salon/geometry';
import { DOOR_STYLE_NAMES } from '../../doc/presets';
import { fixtureBody, resizedAboutCenter } from '../../doc/fixtures';
import type { DoorFixture, Fixture, FixtureId, SmallFixture, WindowFixture } from '../../doc/types';
import { checkCasing, checkDiameterFits, checkFeatureOnWall, checkHeightFits, checkWidthFits, type CheckContext } from '../../doc/validate';
import { updateFixture, type FixtureChange } from '../../store/actions/fixtures';
import { canEditFixtures } from '../../interaction/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { useWallEditStore, wallEditStore } from '../../wallEdit/useWallEditStore';
import { Input } from '@/components/ui/input';
import { TextField } from './fields';
import { FieldRow, SELECT_CLASS } from './itemFields';
import { LengthField } from './LengthField';
import { PositionFields } from './PositionFields';
import { StairsFields } from './StairsFields';

interface FieldsProps<F extends Fixture> {
  fixture: F;
  ctx: CheckContext;
  /** Shown, not editable: the fixture is locked because the wall is not open for editing. The reference selectors still work. */
  readOnly: boolean;
  change: (change: FixtureChange) => void;
}

/** A door's or window's edges are those of the hole in the wall. */
const OPENING_HINT = 'Measured to the opening, not the casing.';

const DOOR_STYLES = Object.keys(DOOR_STYLE_NAMES) as DoorStyle[];

function DoorFields({ fixture: door, ctx, readOnly, change }: FieldsProps<DoorFixture>) {
  const { unit } = ctx;
  return (
    <>
      <FieldRow label="Type">
        {(labelId) => (
          <select
            aria-labelledby={labelId}
            value={doorStyle(door)}
            disabled={readOnly}
            // Only how the door is drawn and named changes: its size and position stay put.
            onChange={(e) => {
              const style = DOOR_STYLES.find((s) => s === e.target.value);
              if (style !== undefined && style !== doorStyle(door)) change({ style });
            }}
            className={SELECT_CLASS}
          >
            {DOOR_STYLES.map((s) => (
              <option key={s} value={s}>
                {DOOR_STYLE_NAMES[s].option}
              </option>
            ))}
          </select>
        )}
      </FieldRow>
      <PositionFields
        id={door.id}
        rect={fixtureBody(door)}
        vertical={false}
        hint={OPENING_HINT}
        disabled={readOnly}
        validate={(to) => checkFeatureOnWall(door.label, door.casingWidth > 0, ctx)(fixtureRect({ ...door, x: to.x }))}
        onMove={(to) => change({ x: to.x })}
      />
      <LengthField
        label="Width"
        value={door.width}
        unit={unit}
        disabled={readOnly}
        validate={checkWidthFits('A door', ctx)}
        onCommit={(width) => change({ width })}
      />
      <LengthField
        label="Height"
        value={door.height}
        unit={unit}
        disabled={readOnly}
        validate={checkHeightFits('A door', ctx)}
        onCommit={(height) => change({ height })}
      />
      <LengthField
        label="Casing"
        value={door.casingWidth}
        unit={unit}
        allowZero
        disabled={readOnly}
        validate={checkCasing(door.width, unit)}
        onCommit={(casingWidth) => change({ casingWidth })}
      />
    </>
  );
}

function WindowFields({ fixture: win, ctx, readOnly, change }: FieldsProps<WindowFixture>) {
  const { unit } = ctx;
  return (
    <>
      <PositionFields
        id={win.id}
        rect={fixtureBody(win)}
        hint={OPENING_HINT}
        disabled={readOnly}
        validate={(to) => checkFeatureOnWall(win.label, win.casingWidth > 0, ctx)(fixtureRect({ ...win, x: to.x, sillHeight: to.y }))}
        onMove={(to) => change({ x: to.x, sillHeight: to.y })}
      />
      <LengthField
        label="Width"
        value={win.width}
        unit={unit}
        disabled={readOnly}
        validate={checkWidthFits('A window', ctx)}
        onCommit={(width) => change({ width })}
      />
      <LengthField
        label="Height"
        value={win.height}
        unit={unit}
        disabled={readOnly}
        validate={checkHeightFits('A window', ctx)}
        onCommit={(height) => change({ height })}
      />
      <LengthField
        label="Casing"
        value={win.casingWidth}
        unit={unit}
        allowZero
        disabled={readOnly}
        validate={checkCasing(win.width, unit)}
        onCommit={(casingWidth) => change({ casingWidth })}
      />
    </>
  );
}

function SmallFields({ fixture, ctx, readOnly, change }: FieldsProps<SmallFixture>) {
  const { unit } = ctx;
  const { w, h } = fixture.rect;
  return (
    <>
      <PositionFields
        id={fixture.id}
        rect={fixture.rect}
        disabled={readOnly}
        validate={checkFeatureOnWall(fixture.label, false, ctx)}
        onMove={(to) => change({ rect: to })}
      />
      {fixture.shape === 'circle' ? (
        <LengthField
          label="Diameter"
          value={w}
          unit={unit}
          disabled={readOnly}
          validate={checkDiameterFits('A wall feature', ctx)}
          onCommit={(d) => change({ rect: resizedAboutCenter(fixture, d, d) })}
        />
      ) : (
        <>
          <LengthField
            label="Width"
            value={w}
            unit={unit}
            disabled={readOnly}
            validate={checkWidthFits('A wall feature', ctx)}
            onCommit={(width) => change({ rect: resizedAboutCenter(fixture, width, h) })}
          />
          <LengthField
            label="Height"
            value={h}
            unit={unit}
            disabled={readOnly}
            validate={checkHeightFits('A wall feature', ctx)}
            onCommit={(height) => change({ rect: resizedAboutCenter(fixture, w, height) })}
          />
        </>
      )}
    </>
  );
}

/** The name of a locked fixture: the same row as the editable field, with the box disabled. */
function ReadOnlyName({ value }: { value: string }) {
  return (
    <FieldRow label="Name">
      {(labelId) => <Input aria-labelledby={labelId} value={value} disabled readOnly />}
    </FieldRow>
  );
}

/**
 * Every field of one fixture: name, type (a door), position and size. They are editable
 * only while the wall-features step is open (`canEditFixtures`), whose list shows them for the
 * selected feature; anywhere else they are read-only. Read-only, every box is disabled and nothing is committed; the position's
 * reference selectors still work, since choosing what to measure to moves nothing.
 */
export function FixtureFields({ fixture }: { fixture: Fixture }) {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const readOnly = !useWallEditStore(canEditFixtures);
  const ctx: CheckContext = { wall: wallBounds(wall), unit };
  // Checked again when a change arrives, not only when the fields are drawn: a box that had
  // focus when the wall-features step closed commits on blur, after the lock is back on.
  const change = (c: FixtureChange): void => {
    if (canEditFixtures(wallEditStore.getState())) updateFixture(docStore, fixture.id as FixtureId, c);
  };
  const shared = { ctx, readOnly, change };

  return (
    <>
      {readOnly ? <ReadOnlyName value={fixture.label} /> : <TextField label="Name" value={fixture.label} onCommit={(label) => change({ label })} />}
      {fixture.type === 'door' && <DoorFields fixture={fixture} {...shared} />}
      {fixture.type === 'window' && <WindowFields fixture={fixture} {...shared} />}
      {fixture.type === 'fixture' && <SmallFields fixture={fixture} {...shared} />}
      {fixture.type === 'stairs' && <StairsFields fixture={fixture} {...shared} />}
    </>
  );
}
