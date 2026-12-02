import { wallBounds } from '@salon/geometry';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { formatDocSize } from '../doc/display';
import { fixtureList } from '../doc/fixtures';
import type { FixtureId } from '../doc/types';
import { FixtureFields } from '../panels/inspector/FixtureFields';
import { kindOf, removeAndDeselect } from '../panels/inspector/FixtureInspector';
import { TrimFields } from '../panels/inspector/TrimFields';
import { WallSizeFields } from '../panels/inspector/WallSettings';
import { useDocStore } from '../store/useDocStore';
import { uiStore, useUiStore } from '../store/useUiStore';
import { useWizardStore, wizardStore } from './useWizardStore';
import { WIZARD_STEPS, type WizardStep } from './wizardStore';

const TITLES: Record<WizardStep, string> = {
  size: 'How big is the wall?',
  trim: 'What trim does it have?',
  features: 'Add the doors, windows and switches on this wall',
  done: 'The wall is set up',
};

function Lead({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function SizeStep() {
  return (
    <>
      <Lead>Measure the wall corner to corner and floor to ceiling. Feet and inches, or millimetres, both work.</Lead>
      <WallSizeFields />
    </>
  );
}

function TrimStep() {
  return (
    <>
      <Lead>
        Switch on the trim this wall has and give its size. Trim that counts as a keep-out is hatched on the wall, and
        pieces are kept off it.
      </Lead>
      <TrimFields />
    </>
  );
}

/**
 * The wall features step: the one place doors, windows and fixtures are managed. They are
 * added from "Wall features" in the library, which is there while wall setup is open (one
 * add list, not two). Here each one is a row; the selected one, picked here or on the
 * wall, unfolds to every one of its fields.
 */
function FeaturesStep() {
  const fixturesById = useDocStore((s) => s.doc.fixtures);
  const selection = useUiStore((s) => s.selection);
  const fixtures = Object.values(fixturesById);
  const list = useRef<HTMLUListElement>(null);
  const selectedId = fixtures.find((f) => selection.includes(f.id as FixtureId))?.id;

  // A feature just added, or picked on the wall, may be further down the list than fits.
  useEffect(() => {
    if (selectedId === undefined) return;
    list.current?.querySelector(`[data-added="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  return (
    <>
      <Lead>
        Add everything already on this wall: pick each one from Wall features in the library, on the left. An empty wall
        with no fixtures is how bad plans get made.
      </Lead>
      {fixtures.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          Nothing added yet. Pick from Wall features, on the left.
        </p>
      ) : (
        <ul ref={list} aria-label="Added to this wall" className="flex flex-col gap-1.5">
          {fixtures.map((f) => {
            const id = f.id as FixtureId;
            const selected = selection.includes(id);
            return (
              <li key={f.id} className={`rounded-md border ${selected ? 'border-primary/50 bg-primary/5' : ''}`}>
                {/* The group is inside the list item, not on it: a list may only hold list items. */}
                <div role="group" aria-label={f.label} data-added={f.id} data-selected={selected ? 'true' : undefined} className="flex flex-col">
                <div className="flex items-center gap-2 pr-1 pl-2.5">
                  <button
                    type="button"
                    aria-pressed={selected}
                    title={selected ? undefined : 'Select to change its size and position'}
                    onClick={() => uiStore.getState().setSelection([id])}
                    className="min-w-0 flex-1 truncate rounded-sm py-1.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {f.label}
                  </button>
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
      )}
      {fixtures.length > 0 && (
        <p className="text-xs text-muted-foreground">Select one, here or on the wall, to change it. You can also drag it on the wall.</p>
      )}
    </>
  );
}

function DoneStep() {
  const doc = useDocStore((s) => s.doc);
  const bounds = wallBounds(doc.wall);
  const { baseboard, crown, chairRail } = doc.wall.trim;
  const trim = [
    baseboard !== null ? 'baseboard' : null,
    crown !== null ? 'crown' : null,
    chairRail !== null ? (chairRail.mode === 'rail' ? 'chair rail' : 'wainscot') : null,
  ].filter((name) => name !== null);
  const features = fixtureList(doc);

  return (
    <>
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-sm">
        <dt className="text-xs text-muted-foreground">Wall</dt>
        <dd className="tabular-nums">{formatDocSize(bounds.w, bounds.h, doc.displayUnit)}</dd>
        <dt className="text-xs text-muted-foreground">Trim</dt>
        <dd>{trim.length === 0 ? 'None' : trim.join(', ')}</dd>
        <dt className="text-xs text-muted-foreground">On the wall</dt>
        <dd>{features.length === 0 ? 'Nothing yet' : features.map((f) => f.label).join(', ')}</dd>
      </dl>
      <Lead>
        Gallery pieces go around what is on the wall, and are flagged when they get too close. Doors, windows and
        fixtures are now part of the wall: to change one later, come back to Wall setup in the top bar.
      </Lead>
    </>
  );
}

const STEP_BODY: Record<WizardStep, () => ReactNode> = {
  size: SizeStep,
  trim: TrimStep,
  features: FeaturesStep,
  done: DoneStep,
};

/**
 * The wall wizard (WALL-5): size, trim, then the doors, windows and fixtures on the wall.
 * It is a panel docked beside the canvas in place of the inspector, not a modal, so the
 * wall is visible and live while it takes shape. Its edits are ordinary undoable commits;
 * moving between steps, finishing and skipping are not.
 *
 * While it is open the planner is in wall setup, the only state in which wall features can
 * be added or changed (`canEditFixtures`). Done, Skip setup, the top bar's button and
 * Escape (with nothing selected) all leave it; whatever is selected stays selected.
 */
export function WallWizard() {
  const step = useWizardStore((s) => s.step);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const index = WIZARD_STEPS.indexOf(step);
  const last = index === WIZARD_STEPS.length - 1;
  const Body = STEP_BODY[step];

  // Each step announces itself and starts keyboard users at its top.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const next = (): void => {
    // A field still showing an error has not been saved: stay until it is fixed or cleared.
    const invalid = panel.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (invalid != null) {
      invalid.focus();
      return;
    }
    if (last) wizardStore.getState().close();
    else wizardStore.getState().next();
  };

  return (
    <aside ref={panel} aria-label="Wall setup" className="flex min-h-0 flex-col border-l bg-background">
      <div className="flex items-baseline justify-between border-b px-3 py-2">
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground">Wall setup</h2>
        <p className="text-xs text-muted-foreground tabular-nums">
          Step {index + 1} of {WIZARD_STEPS.length}
        </p>
      </div>
      <div data-step={step} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <h3 ref={heading} tabIndex={-1} className="text-base leading-snug font-medium outline-none">
          {TITLES[step]}
        </h3>
        <Body />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2">
        {index > 0 && (
          <Button variant="outline" size="sm" onClick={() => wizardStore.getState().back()}>
            Back
          </Button>
        )}
        {!last && (
          <Button variant="ghost" size="sm" onClick={() => wizardStore.getState().close()}>
            Skip setup
          </Button>
        )}
        <Button size="sm" className="ml-auto" onClick={next}>
          {last ? 'Done' : 'Next'}
        </Button>
      </div>
    </aside>
  );
}
