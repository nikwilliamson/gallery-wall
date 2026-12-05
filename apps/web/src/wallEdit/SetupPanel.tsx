import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { selectionLeaves } from '../doc/groups';
import { CANVAS_SURFACE_ID } from '../interaction/canvasFocus';
import { finishSetup } from '../store/actions/onboarding';
import { docStore, useDocStore } from '../store/useDocStore';
import { useUiStore } from '../store/useUiStore';
import { PANEL, PanelHeading } from '../ui/headings';
import { editButtonId, STEP_COPY, STEP_ORDER, stepNumber, type EditableStep, type SetupStep } from './steps';
import { BasicsStep } from './steps/BasicsStep';
import { DoneStep } from './steps/DoneStep';
import { FeaturesStep } from './steps/FeaturesStep';
import { ImportStep } from './steps/ImportStep';
import { LookStep } from './steps/LookStep';
import { PiecesStep } from './steps/PiecesStep';
import { ROOMS_HEADING_ID, StartStep } from './steps/StartStep';
import { useWallEditStore, wallEditStore } from './useWallEditStore';
import { firstInvalidField } from './WallControls';

const BODIES: Record<SetupStep, () => ReactNode> = {
  start: StartStep,
  basics: BasicsStep,
  features: FeaturesStep,
  look: LookStep,
  import: ImportStep,
  pieces: PiecesStep,
  done: DoneStep,
};

/** The last of "Step n of 6". */
const LAST = stepNumber('done');

/** The step's body. The pieces step fills the panel and scrolls its own lists; every other step scrolls as one page. */
function scrolls(step: SetupStep): boolean {
  return step !== 'pieces';
}

/** True when the selection holds a gallery piece or a group of them. */
function useSelectedPieces(): boolean {
  const doc = useDocStore((s) => s.doc);
  const selection = useUiStore((s) => s.selection);
  return selectionLeaves(doc, selection).length > 0;
}

/**
 * Leaves the panel's step unless a field in it still shows an error: that edit has not been saved, so it stays until
 * fixed or cleared. The pieces step's fields are a draft that nothing keeps, so they never hold the panel.
 */
function leave(panel: HTMLElement | null, go: () => void): void {
  const invalid = firstInvalidField(panel);
  if (invalid !== null && invalid.closest('[data-part="pieces-step"]') === null) return invalid.focus();
  go();
}

/**
 * For a closing panel: once it has gone, focus that went with it (to the page itself) moves
 * to `fallbackId`, if it is on screen, or else to the canvas. Focus that is somewhere else
 * already stays there.
 */
function refocusAfterClose(fallbackId?: string): void {
  queueMicrotask(() => {
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const target = (fallbackId === undefined ? null : document.getElementById(fallbackId)) ?? document.getElementById(CANVAS_SURFACE_ID);
    target?.focus();
  });
}

/**
 * Onboarding: the seven steps in order, under "Set up your room" and "Step n of 6" (step 0,
 * Start, is not counted), each with its title (the panel's `h2`; the steps' sections are `h3`)
 * and one-line intro, and Back and Next (step 0
 * has neither: its two choices go forward). No step
 * can be passed over: on the room and wall-features steps a quiet link goes back to Start's
 * room grid instead. Finish, on the last step, marks the wall set up (`finishSetup`).
 */
function OnboardingSetup() {
  const step = useWallEditStore((s) => s.step);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** Set by "Start with a prebuilt room": step 0 then opens on its room grid rather than its top. */
  const toRooms = useRef(false);
  // Each step announces itself and starts at its top; step 0 reached for its rooms starts at their heading.
  useEffect(() => {
    const rooms = step === 'start' && toRooms.current ? document.getElementById(ROOMS_HEADING_ID) : null;
    toRooms.current = false;
    if (rooms !== null) {
      rooms.focus();
      rooms.scrollIntoView({ block: 'start' });
      return;
    }
    heading.current?.focus();
    body.current?.scrollTo({ top: 0 });
  }, [step]);
  // Finish (or anything else that ends onboarding) takes the focused button away: focus goes to the canvas, not nowhere.
  useEffect(() => () => refocusAfterClose(), []);
  const at = STEP_ORDER.indexOf(step);
  const back = STEP_ORDER[at - 1];
  const forward = STEP_ORDER[at + 1];
  const { title, intro } = STEP_COPY[step];
  const Body = BODIES[step];
  const show = (to: SetupStep): void => wallEditStore.getState().showStep(to);
  return (
    <aside ref={panel} aria-label="Set up your room" className="flex min-h-0 flex-col border-l bg-background">
      {/* Not a heading: the aside is named "Set up your room" already, and the step's title is the panel's heading. */}
      <div className={PANEL}>
        <span>Set up your room</span>
        {step !== 'start' && <span className="text-xs font-normal text-muted-foreground tabular-nums">{`Step ${stepNumber(step)} of ${LAST}`}</span>}
      </div>
      <div ref={body} data-step={step} className={`flex min-h-0 flex-1 flex-col ${scrolls(step) ? 'overflow-y-auto' : 'overflow-hidden'}`}>
        <div className="flex shrink-0 flex-col gap-1 px-3 pt-3">
          <h2 ref={heading} tabIndex={-1} className="text-base leading-snug font-medium outline-none">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{intro}</p>
        </div>
        <Body />
      </div>
      {/* Step 0 has no footer: its two choices are the only ways forward. */}
      {step !== 'start' && (
        <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2">
          {back !== undefined && (
            <Button variant="outline" size="sm" onClick={() => leave(panel.current, () => show(back))}>
              Back
            </Button>
          )}
          {(step === 'basics' || step === 'features') && (
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() =>
                leave(panel.current, () => {
                  toRooms.current = true;
                  show('start');
                })
              }
            >
              Start with a prebuilt room
            </Button>
          )}
          <Button
            size="sm"
            className="ml-auto"
            onClick={() => leave(panel.current, () => (forward === undefined ? finishSetup({ doc: docStore, wallEdit: wallEditStore }) : show(forward)))}
          >
            {forward === undefined ? 'Finish' : 'Next'}
          </Button>
        </div>
      )}
    </aside>
  );
}

/**
 * Edit: one step opened on its own from the right sidebar, under its title, with Done only:
 * no counter, no Back or Next. Done and Escape (with nothing selected) close it; whatever is
 * selected stays selected. Gallery pieces can still be selected and moved meanwhile, but this
 * panel stays: a selected piece's own fields are in the inspector, which is back once it closes.
 */
function EditSetup({ step }: { step: EditableStep }) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pieceSelected = useSelectedPieces();
  const { title } = STEP_COPY[step];
  const Body = BODIES[step];
  // The panel announces itself and starts keyboard users at its top.
  useEffect(() => {
    heading.current?.focus();
    // Closing (Done, or Escape with focus on one of the panel's buttons) takes what had focus
    // off the page. Focus then goes back to the sidebar button that opened this step, or to the
    // canvas when that button is not on screen, not to nowhere. Focus that is somewhere else
    // already (the canvas) stays there.
    return () => refocusAfterClose(editButtonId(step));
  }, [step]);
  return (
    <aside ref={panel} aria-label={title} className="flex min-h-0 flex-col border-l bg-background">
      <PanelHeading ref={heading} tabIndex={-1} className="outline-none">
        {title}
      </PanelHeading>
      <div data-step={step} className={`flex min-h-0 flex-1 flex-col ${scrolls(step) ? 'overflow-y-auto' : 'overflow-hidden'}`}>
        <Body />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2">
        {pieceSelected && (
          <p data-testid="edit-wall-piece-note" className="min-w-0 text-xs text-muted-foreground">
            Press Done to change the selected piece.
          </p>
        )}
        <Button size="sm" className="ml-auto" onClick={() => leave(panel.current, () => wallEditStore.getState().close())}>
          Done
        </Button>
      </div>
    </aside>
  );
}

const isEditable = (step: SetupStep): step is EditableStep => step === 'basics' || step === 'features' || step === 'look' || step === 'pieces';

/**
 * The setup panel, docked beside the canvas in the inspector's place (340px) while the wall
 * is being set up (`onboarding`) or one of its steps is open on its own (`edit`). Each step's
 * body is its own component in `steps/`, the same in both, so the two cannot drift apart.
 * The canvas stays live beside it.
 */
export function SetupPanel() {
  const mode = useWallEditStore((s) => s.mode);
  const step = useWallEditStore((s) => s.step);
  if (mode === 'onboarding') return <OnboardingSetup />;
  // `openEdit` opens only the editable steps; anything else is not a state edit can be in.
  if (mode === 'edit' && isEditable(step)) return <EditSetup key={step} step={step} />;
  return null;
}
