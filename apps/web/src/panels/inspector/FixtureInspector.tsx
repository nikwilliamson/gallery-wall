import { Button } from '@/components/ui/button';
import type { Fixture, FixtureId } from '../../doc/types';
import { removeFixture } from '../../store/actions/fixtures';
import { docStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { FixtureFields } from './FixtureFields';

const KIND: Record<Fixture['type'], string> = { door: 'Door', window: 'Window', fixture: 'Fixture' };

export function removeAndDeselect(id: FixtureId): void {
  removeFixture(docStore, id);
  const ui = uiStore.getState();
  ui.setSelection(ui.selection.filter((selected) => selected !== id));
}

/** Shown in the inspector when a door, window or small fixture is selected. */
export function FixtureInspector({ fixture }: { fixture: Fixture }) {
  return (
    <section aria-labelledby="fixture-heading" className="flex flex-col gap-2.5 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="fixture-heading" className="min-w-0 truncate text-sm font-medium">
          {fixture.label}
        </h3>
        <span className="shrink-0 text-xs text-muted-foreground">{KIND[fixture.type]}</span>
      </div>
      {/* Keyed so a draft typed for one fixture never lands on the next one selected. */}
      <FixtureFields key={fixture.id} fixture={fixture} />
      <p className="text-xs text-muted-foreground">
        {fixture.type === 'fixture'
          ? 'Gallery pieces keep clear of this, but it stays inside the layout zone.'
          : 'The layout zone keeps clear of this, casing included.'}
      </p>
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => removeAndDeselect(fixture.id as FixtureId)}
      >
        Remove
      </Button>
    </section>
  );
}
