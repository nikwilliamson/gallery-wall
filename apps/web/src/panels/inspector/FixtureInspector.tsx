import { doorStyle } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { DOOR_STYLE_NAMES } from '../../doc/presets';
import type { Fixture, FixtureId } from '../../doc/types';
import { canEditFixtures } from '../../interaction/selection';
import { removeFixture } from '../../store/actions/fixtures';
import { docStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { editButtonId } from '../../wallEdit/steps';
import { wallEditStore } from '../../wallEdit/useWallEditStore';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

/** The header's type tag: "Door", "Folding door", "Folding doors", "Window", "Stairs" or, for a switch, vent and the like, "Wall feature". */
export function kindOf(fixture: Fixture): string {
  if (fixture.type === 'door') return DOOR_STYLE_NAMES[doorStyle(fixture)].kind;
  if (fixture.type === 'stairs') return 'Stairs';
  return fixture.type === 'window' ? 'Window' : 'Wall feature';
}

/** Removes a wall feature. Only while the wall-features step is open: otherwise the feature is part of the wall and this does nothing. */
export function removeAndDeselect(id: FixtureId): void {
  if (!canEditFixtures(wallEditStore.getState())) return;
  removeFixture(docStore, id);
  const ui = uiStore.getState();
  ui.setSelection(ui.selection.filter((selected) => selected !== id));
}

/**
 * Shown in the inspector when a door, window or small fixture is selected while planning, where wall features
 * are part of the wall: its name, its kind, and the way to change it, the wall-features step. Its fields are
 * edited there, not here.
 */
export function FixtureInspector({ fixture }: { fixture: Fixture }) {
  return (
    <section aria-labelledby="fixture-heading" className={SECTION}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="fixture-heading" className={`min-w-0 truncate ${SECTION_TITLE}`}>
          {fixture.label}
        </h3>
        <span data-part="kind" className="shrink-0 text-xs text-muted-foreground">{kindOf(fixture)}</span>
      </div>
      <p data-testid="wall-feature-note" className="text-xs text-muted-foreground">
        Part of the wall. Move or change it with Edit wall features.
      </p>
      {/* Not an undo step: it only opens the wall-features step. It shares the id of the wall view's row button (never shown at the same time), so focus comes back here when the step closes with the feature still selected. */}
      <Button id={editButtonId('features')} variant="outline" size="sm" className="self-start" onClick={() => wallEditStore.getState().openEdit('features')}>
        Edit wall features
      </Button>
    </section>
  );
}
