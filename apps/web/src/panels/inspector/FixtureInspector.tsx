import { doorStyle } from '@salon/geometry';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DOOR_STYLE_NAMES } from '../../doc/presets';
import type { Fixture, FixtureId } from '../../doc/types';
import { canEditFixtures } from '../../interaction/selection';
import { removeFixture } from '../../store/actions/fixtures';
import { docStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { useWallEditStore, wallEditStore } from '../../wallEdit/useWallEditStore';
import { FixtureFields } from './FixtureFields';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

/** The header's type tag: "Door", "Folding door", "Folding doors", "Window" or "Fixture". */
export function kindOf(fixture: Fixture): string {
  if (fixture.type === 'door') return DOOR_STYLE_NAMES[doorStyle(fixture)].kind;
  return fixture.type === 'window' ? 'Window' : 'Fixture';
}

/** Removes a wall feature. Only while the wall is open for editing: otherwise the feature is part of the wall and this does nothing. */
export function removeAndDeselect(id: FixtureId): void {
  if (!canEditFixtures(wallEditStore.getState())) return;
  removeFixture(docStore, id);
  const ui = uiStore.getState();
  ui.setSelection(ui.selection.filter((selected) => selected !== id));
}

/**
 * Shown in the inspector when a door, window or small fixture is selected. The inspector
 * is on screen while planning, when wall features are locked: this shows the feature's
 * details read-only and offers the way to change them, the Edit wall panel.
 */
export function FixtureInspector({ fixture }: { fixture: Fixture }) {
  const editable = useWallEditStore(canEditFixtures);
  return (
    <section aria-labelledby="fixture-heading" className={SECTION}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="fixture-heading" className={`min-w-0 truncate ${SECTION_TITLE}`}>
          {fixture.label}
        </h3>
        <span data-part="kind" className="shrink-0 text-xs text-muted-foreground">{kindOf(fixture)}</span>
      </div>
      {/* Keyed so a draft typed for one fixture never lands on the next one selected. */}
      <FixtureFields key={fixture.id} fixture={fixture} />
      <p className="text-xs text-muted-foreground">
        {fixture.type === 'fixture'
          ? 'Gallery pieces keep clear of this.'
          : 'Gallery pieces keep clear of this, casing included.'}
      </p>
      {editable ? (
        <Button variant="outline" size="sm" className="self-start" onClick={() => removeAndDeselect(fixture.id as FixtureId)}>
          Remove
        </Button>
      ) : (
        <div className="flex flex-col items-start gap-2 border-t pt-2.5">
          <p data-testid="wall-feature-note" className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden />
            Part of the wall. Change it in Edit wall.
          </p>
          {/* Opens the Edit wall panel with this feature still selected, so its fields are unfolded there and scrolled into view. Not an undo step. */}
          <Button variant="outline" size="sm" onClick={() => wallEditStore.getState().openEdit()}>
            Edit wall
          </Button>
        </div>
      )}
    </section>
  );
}
