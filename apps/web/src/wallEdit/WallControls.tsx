import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { wallBounds } from '@salon/geometry';
import { isFeatureOffWall } from '../doc/offWall';
import { featureIdOf } from '../featureArt/art';
import { FeatureGlyph } from '../featureArt/FeatureGlyph';
import type { FixtureId } from '../doc/types';
import { Section } from '../panels/inspector/fields';
import { FixtureFields } from '../panels/inspector/FixtureFields';
import { kindOf, removeAndDeselect } from '../panels/inspector/FixtureInspector';
import { TrimFields } from '../panels/inspector/TrimFields';
import { SpacingFields, WallColorField, WallSizeFields } from '../panels/inspector/WallSettings';
import { useDocStore } from '../store/useDocStore';
import { uiStore, useUiStore } from '../store/useUiStore';
import { SELECTED_CARD } from '../ui/states';

/**
 * The wall features on this wall, one row each: name, type and Remove. The selected one,
 * picked here or on the wall, unfolds to every one of its fields. They are added from
 * "Wall features" in the library, on the left, which takes the library's place while the
 * wall-features step is open (one add list, not two).
 */
function WallFeatureList() {
  const fixturesById = useDocStore((s) => s.doc.fixtures);
  const wall = useDocStore((s) => s.doc.wall);
  const selection = useUiStore((s) => s.selection);
  const fixtures = Object.values(fixturesById);
  const bounds = wallBounds(wall);
  const list = useRef<HTMLUListElement>(null);
  const selectedId = fixtures.find((f) => selection.includes(f.id as FixtureId))?.id;
  // A feature just added, picked on the wall, or brought here by "Edit wall features" in the
  // inspector may be further down the column than fits.
  useEffect(() => {
    if (selectedId === undefined) return;
    list.current?.querySelector(`[data-added="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);
  if (fixtures.length === 0) {
    return (
      <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
        Nothing added yet.
      </p>
    );
  }
  return (
    <>
      <ul ref={list} aria-label="On this wall" className="flex flex-col gap-1.5">
        {fixtures.map((f) => {
          const id = f.id as FixtureId;
          const selected = selection.includes(id);
          // The wall was made smaller under it (G6): flagged, never moved or removed for the user.
          const offWall = isFeatureOffWall(f, bounds);
          return (
            <li key={f.id} className={`rounded-md border ${offWall ? 'border-destructive/60' : selected ? SELECTED_CARD : ''}`}>
              {/* The group is inside the list item, not on it: a list may only hold list items. */}
              <div
                role="group"
                aria-label={f.label}
                data-added={f.id}
                data-selected={selected ? 'true' : undefined}
                data-off-wall={offWall ? 'true' : undefined}
                className="flex flex-col"
              >
                <div className="flex items-center gap-2 pr-1 pl-2.5">
                  <FeatureGlyph feature={featureIdOf(f)} className="text-muted-foreground" />
                  <button
                    type="button"
                    aria-pressed={selected}
                    title={selected ? undefined : 'Select to change its size and position'}
                    onClick={() => uiStore.getState().setSelection([id])}
                    className="min-w-0 flex-1 truncate rounded-sm py-1.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {f.label}
                  </button>
                  {offWall && (
                    <span
                      data-part="off-wall"
                      title="This no longer fits on the wall. Move it, make it smaller, remove it, or make the wall bigger."
                      className="shrink-0 rounded-sm bg-destructive px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium text-primary-foreground"
                    >
                      Off the wall
                    </span>
                  )}
                  <span data-part="kind" className="shrink-0 text-xs text-muted-foreground">
                    {kindOf(f)}
                  </span>
                  <Button variant="ghost" size="xs" onClick={() => removeAndDeselect(id)}>
                    Remove
                  </Button>
                </div>
                {selected && (
                  <div data-part="fields" className="flex flex-col gap-2.5 border-t border-primary/20 p-2.5">
                    <FixtureFields fixture={f} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Select one, here or on the wall, to change it. Drag it on the wall to move it.</p>
    </>
  );
}

/**
 * The room step's wall controls: size and colour, trim, spacing. Each edit is an ordinary
 * undoable commit.
 */
export function RoomSections() {
  return (
    <div data-part="wall-controls" className="flex flex-col">
      <Section title="Size">
        <WallSizeFields />
        <WallColorField />
      </Section>
      <Section title="Trim">
        <p className="text-xs text-muted-foreground">Arrange and Fill keep pieces off trim that counts as keep-out.</p>
        <TrimFields />
      </Section>
      <Section title="Spacing">
        <p className="text-xs text-muted-foreground">How far pieces stay from each other, the wall’s edges and its features.</p>
        <SpacingFields />
      </Section>
    </div>
  );
}

/** The wall-features step's list of the wall's features, with the line that says where they are added from. */
export function FeatureSection() {
  return (
    <Section title="Wall features">
      <p className="text-xs text-muted-foreground">Doors, windows, switches and vents. Add them from Wall features in the library, on the left.</p>
      <WallFeatureList />
    </Section>
  );
}

/** The first field in `panel` still showing an error: it has not been saved, so the panel should not close over it. */
export function firstInvalidField(panel: HTMLElement | null): HTMLElement | null {
  return panel?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? null;
}
