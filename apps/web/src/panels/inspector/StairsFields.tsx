import { sx, type StairsFixture } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { STAIRS_LIMITS } from '../../doc/limits';
import type { CheckContext } from '../../doc/validate';
import type { FixtureChange } from '../../store/actions/fixtures';
import { CheckField, WholeNumberField } from './fields';
import { FieldRow, SELECT_CLASS } from './itemFields';
import { LengthField } from './LengthField';
import { PositionFields } from './PositionFields';
import {
  addLandingChange,
  landingChange,
  railChange,
  removeLandingChange,
  risesChange,
  skirtChange,
  stairsChange,
  stairsMoveChange,
  stairsPositionRect,
} from './stairsEdit';

/**
 * A flight of stairs: where it starts, which way it goes up, and how it is built. Every
 * typed value is held to the stairs' limits (`stairsChange`): a riser of 12" becomes 9",
 * and steps that would leave under a foot of headroom are cut back. The flight moves along
 * the wall only; it stays on its floor.
 */
export function StairsFields({
  fixture: stairs,
  ctx,
  readOnly,
  change,
}: {
  fixture: StairsFixture;
  ctx: CheckContext;
  readOnly: boolean;
  change: (change: FixtureChange) => void;
}) {
  const { unit } = ctx;
  const wallHeight = ctx.wall.h;
  const edit = (patch: Partial<StairsFixture>): void => change(stairsChange(stairs, wallHeight, patch));
  const addLanding = addLandingChange(stairs, wallHeight);
  return (
    <>
      <FieldRow label="Rises">
        {(labelId) => (
          <select
            aria-labelledby={labelId}
            value={stairs.rises}
            disabled={readOnly}
            onChange={(e) => {
              const rises = e.target.value === 'left' ? 'left' : 'right';
              if (rises !== stairs.rises) change(risesChange(stairs, rises));
            }}
            className={SELECT_CLASS}
          >
            <option value="right">To the right</option>
            <option value="left">To the left</option>
          </select>
        )}
      </FieldRow>
      <PositionFields
        id={stairs.id}
        rect={stairsPositionRect(stairs)}
        vertical={false}
        hint="Measured to the first riser."
        disabled={readOnly}
        onMove={(to) => change(stairsMoveChange(to))}
      />
      <LengthField label="Base height" value={stairs.baseHeight} unit={unit} allowZero disabled={readOnly} onCommit={(baseHeight) => edit({ baseHeight })} />
      <LengthField label="Riser" value={stairs.riserHeight} unit={unit} disabled={readOnly} onCommit={(riserHeight) => edit({ riserHeight })} />
      <LengthField label="Tread" value={stairs.treadDepth} unit={unit} disabled={readOnly} onCommit={(treadDepth) => edit({ treadDepth })} />
      <LengthField label="Nosing" value={stairs.nosing} unit={unit} allowZero disabled={readOnly} onCommit={(nosing) => edit({ nosing })} />
      <WholeNumberField
        label="Steps"
        value={stairs.steps}
        disabled={readOnly}
        validate={(n) => (n < STAIRS_LIMITS.steps.min ? 'Stairs need at least one step' : null)}
        onCommit={(steps) => edit({ steps })}
      />

      {stairs.landings.map((landing, i) => (
        <div key={`${i}-${landing.afterStep}`} data-part="landing" className="flex flex-col gap-1.5 border-t pt-1.5">
          <WholeNumberField
            label={`Landing ${i + 1} after step`}
            value={landing.afterStep}
            disabled={readOnly}
            validate={(n) => (n < 1 || n >= stairs.steps ? `Between step 1 and ${stairs.steps - 1}` : null)}
            onCommit={(afterStep) => change(landingChange(stairs, wallHeight, i, { afterStep }))}
          />
          <LengthField label="Depth" value={landing.depth} unit={unit} disabled={readOnly} onCommit={(depth) => change(landingChange(stairs, wallHeight, i, { depth: sx(depth) }))} />
          {!readOnly && (
            <Button variant="outline" size="sm" className="self-start" onClick={() => change(removeLandingChange(stairs, i))}>
              Remove landing
            </Button>
          )}
        </div>
      ))}
      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={addLanding === null}
          onClick={() => addLanding !== null && change(addLanding)}
        >
          Add landing
        </Button>
      )}

      <CheckField label="Skirt" checked={stairs.skirt !== null} onChange={(on) => !readOnly && change(skirtChange(stairs, on))} strong />
      {stairs.skirt !== null && (
        <LengthField label="Skirt height" value={stairs.skirt.height} unit={unit} disabled={readOnly} onCommit={(height) => edit({ skirt: { height } })} />
      )}
      <CheckField label="Rail" checked={stairs.rail !== null} onChange={(on) => !readOnly && change(railChange(stairs, on))} strong />
      {stairs.rail !== null && (
        <LengthField label="Rail height" value={stairs.rail.height} unit={unit} disabled={readOnly} onCommit={(height) => edit({ rail: { height } })} />
      )}
    </>
  );
}
