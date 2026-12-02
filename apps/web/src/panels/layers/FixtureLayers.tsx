import { Lock } from 'lucide-react';
import { fixtureList } from '../../doc/fixtures';
import type { FixtureId } from '../../doc/types';
import { canEditFixtures, clickSelection, resolveClick, withoutAreaIds } from '../../interaction/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { useWallEditStore } from '../../wallEdit/useWallEditStore';

/**
 * The fixtures on the wall, by name. Clicking a row selects that fixture; Shift- or
 * Cmd/Ctrl-click toggles it. Outside Edit wall each row carries a padlock: the feature is
 * part of the wall and can be found and read here, not changed.
 */
export function FixtureLayers() {
  const fixturesById = useDocStore((s) => s.doc.fixtures);
  const selection = useUiStore((s) => s.selection);
  const locked = !useWallEditStore(canEditFixtures);
  const fixtures = Object.values(fixturesById);

  if (fixtures.length === 0) return null;
  return (
    <ul aria-label="Wall features on this wall" className="my-1">
      {fixtures.map((f) => {
        const selected = selection.includes(f.id as FixtureId);
        return (
          <li key={f.id} data-locked={locked ? 'true' : undefined}>
            <button
              type="button"
              data-layer-for={f.id}
              aria-pressed={selected}
              onClick={(e) => {
                const ui = uiStore.getState();
                const click = resolveClick(docStore.getState().doc, ui, f.id);
                if (click === null) return;
                // A wall feature is never in a group: picking one leaves whatever group was entered, and what was picked in it.
                const within = ui.enteredGroupId !== null;
                ui.setEnteredGroup(click.enteredGroupId);
                const doc = docStore.getState().doc;
                ui.setSelection(clickSelection(within ? [] : withoutAreaIds(doc, ui.selection), click.target, e.shiftKey || e.metaKey || e.ctrlKey));
              }}
              className={`flex h-7 w-full items-center gap-2 pr-3 pl-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                selected ? 'bg-primary/10 text-primary' : ''
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{f.label}</span>
              {locked && (
                <span data-part="lock" title="Part of the wall. Change it in Edit wall." className="flex size-6 shrink-0 items-center justify-center text-muted-foreground">
                  <Lock className="size-3.5" aria-hidden />
                </span>
              )}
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
