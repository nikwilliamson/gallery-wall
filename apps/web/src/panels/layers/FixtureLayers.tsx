import { fixtureList } from '../../doc/fixtures';
import type { FixtureId } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';

/** The fixtures on the wall, by name. Clicking a row selects that fixture. */
export function FixtureLayers() {
  const fixturesById = useDocStore((s) => s.doc.fixtures);
  const selection = useUiStore((s) => s.selection);
  const fixtures = Object.values(fixturesById);

  if (fixtures.length === 0) return null;
  return (
    <ul aria-label="Wall features on this wall" className="py-1">
      {fixtures.map((f) => {
        const selected = selection.includes(f.id as FixtureId);
        return (
          <li key={f.id}>
            <button
              type="button"
              data-layer-for={f.id}
              aria-pressed={selected}
              onClick={() => uiStore.getState().setSelection([f.id as FixtureId])}
              className={`flex w-full items-center px-3 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                selected ? 'bg-primary/10 text-primary' : ''
              }`}
            >
              <span className="min-w-0 truncate">{f.label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Kept beside the list so the panel can say "nothing here" without a second subscription. */
export function useHasFixtures(): boolean {
  return useDocStore((s) => fixtureList(s.doc).length > 0);
}
