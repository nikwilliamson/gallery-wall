import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { layoutSession } from '../app/layoutSession';
import { PICKER_MAX_QUANTITY, pickerProblem, pickerTotal } from '../doc/framePicker';
import { cancelGesture } from '../interaction/gesture';
import { BrowseProvider, createBrowseSource } from '../panels/library/browseState';
import { addPickedPieces, restartWall, startingPointNeedsConfirm } from '../store/actions/onboarding';
import { docStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { FramePicker, FramePickerSummary } from './FramePicker';
import { useWallEditStore, wallEditStore } from './useWallEditStore';
import { firstInvalidField, WallControls } from './WallControls';
import type { OnboardingStep, StartingPoint } from './wallEditStore';
import { PanelHeading } from '../ui/headings';
import { CHOSEN } from '../ui/states';

const STEPS: readonly OnboardingStep[] = ['room', 'frames'];

const TITLES: Record<OnboardingStep, string> = {
  room: 'Set up your room',
  frames: 'Choose your frames',
};

const STARTING_POINTS: ReadonlyArray<{ value: StartingPoint; text: string; detail: string }> = [
  { value: 'example', text: 'Start from the example room', detail: '23′ 4″ wide, with two doors, a switch, a thermostat, a vent and a TV.' },
  { value: 'blank', text: 'Start from a blank wall', detail: '12′ × 8′, with nothing on it.' },
];

const CONFIRM: Record<StartingPoint, { title: string; action: string }> = {
  example: { title: 'Start again from the example room?', action: 'Start again' },
  blank: { title: 'Start again from a blank wall?', action: 'Start again' },
};

/**
 * The two starting points of a wall being set up. The one the wall was last given shows
 * pressed. Picking the other replaces the wall there and then; once the wall has been
 * changed, either one asks first, since the changes go and cannot be undone.
 */
function StartingPoints() {
  const current = useWallEditStore((s) => s.startingPoint);
  const [asking, setAsking] = useState<StartingPoint | null>(null);
  // The last question stays in place while its dialog closes, so the text does not change mid-fade.
  const [asked, setAsked] = useState<StartingPoint>('blank');
  const restart = (to: StartingPoint): void => {
    cancelGesture();
    restartWall({ doc: docStore, ui: uiStore, wallEdit: wallEditStore }, to);
  };
  const pick = (to: StartingPoint): void => {
    if (startingPointNeedsConfirm(docStore)) {
      setAsked(to);
      setAsking(to);
    } else if (to !== current) {
      restart(to);
    }
  };
  return (
    <>
      <div role="group" aria-label="Starting point" className="flex flex-col gap-1.5">
        {STARTING_POINTS.map(({ value, text, detail }) => {
          const on = value === current;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => pick(value)}
              className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-left outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 ${
                on ? CHOSEN : 'border-input bg-transparent hover:bg-muted'
              }`}
            >
              <Check aria-hidden className={`mt-0.5 size-3.5 shrink-0 ${on ? 'text-foreground' : 'invisible'}`} />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium">{text}</span>
                {/* Not part of the button's name: the two are told apart by their first line. */}
                <span aria-hidden className="text-xs text-muted-foreground">
                  {detail}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{CONFIRM[asked].title}</AlertDialogTitle>
            <AlertDialogDescription>This replaces the wall, its features and its pieces with the starting point. What you have changed is lost, and it cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction size="sm" onClick={() => restart(asked)}>
              {CONFIRM[asked].action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function RoomStep() {
  return (
    <>
      <div className="flex flex-col gap-2.5 p-3">
        <p className="text-sm text-muted-foreground">
          Describe the wall you are hanging on. Add its doors, switches and vents too: pieces are arranged around them, and flagged when they get too close.
        </p>
        <StartingPoints />
      </div>
      <div className="border-t">
        <WallControls />
      </div>
    </>
  );
}

function FramesStep({ onCapped }: { onCapped: () => void }) {
  return (
    <>
      {/* On a short window the intro is one line, to leave the room to the lists. */}
      <p className="shrink-0 px-3 pt-1.5 pb-2 text-sm text-muted-foreground">
        <span className="[@media(max-height:760px)]:hidden">Choose real frames, or say how many of each size you already have. You can add, remove and resize pieces later, from the library.</span>
        <span className="hidden [@media(max-height:760px)]:inline">Choose real frames, or count sizes you own.</span>
      </p>
      <FramePicker onCapped={onCapped} />
    </>
  );
}

/**
 * Onboarding, for a wall made in this visit (the first run, and File → New wall): two
 * steps in the panel docked beside the canvas, which stays live. First the room, with
 * exactly the Edit wall controls, pre-filled from the example room; then the frames, which
 * can be skipped. Nothing here is an undo step except the edits themselves and "Add to wall".
 *
 * "Skip setup" and "Skip" leave for planning with the wall as it stands. A reload does not
 * bring onboarding back: the wall then just opens in planning.
 */
export function OnboardingPanel() {
  const step = useWallEditStore((s) => s.step);
  // The frame list's search, filters and chosen finishes are its own, kept across Back and Next and gone when onboarding ends: the Library's are untouched.
  const [browse] = useState(createBrowseSource);
  // A press past the most of one frame says so beside the total, for a few seconds.
  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<number | undefined>(undefined);
  const capped = (): void => {
    setNote(`Up to ${PICKER_MAX_QUANTITY} of one frame.`);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), 4000);
  };
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);
  const picker = useWallEditStore((s) => s.picker);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Each step announces itself and starts at its top.
  useEffect(() => {
    heading.current?.focus();
    body.current?.scrollTo({ top: 0 });
  }, [step]);
  const total = pickerTotal(picker);
  const problem = pickerProblem(picker);
  const next = (): void => {
    // A field still showing an error has not been saved: stay until it is fixed or cleared.
    const invalid = firstInvalidField(panel.current);
    if (invalid !== null) return invalid.focus();
    wallEditStore.getState().showStep('frames');
  };
  const add = (): void => {
    void addPickedPieces({ doc: docStore, ui: uiStore, wallEdit: wallEditStore, session: layoutSession });
  };
  return (
    <aside ref={panel} aria-label="New wall" className="flex min-h-0 flex-col border-l bg-background">
      <PanelHeading
        meta={
          <span className="tabular-nums">
            Step {STEPS.indexOf(step) + 1} of {STEPS.length}
          </span>
        }
      >
        New wall
      </PanelHeading>
      {/* The room step scrolls as one page; on the frames step the tabs' panels scroll, each by itself. */}
      <div ref={body} data-step={step} className={`flex min-h-0 flex-1 flex-col ${step === 'room' ? 'overflow-y-auto' : 'overflow-hidden'}`}>
        <h3 ref={heading} tabIndex={-1} className="shrink-0 px-3 pt-3 text-base leading-snug font-medium outline-none">
          {TITLES[step]}
        </h3>
        {step === 'room' ? (
          <RoomStep />
        ) : (
          <BrowseProvider source={browse}>
            <FramesStep onCapped={capped} />
          </BrowseProvider>
        )}
      </div>
      {step === 'room' ? (
        <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2">
          <Button variant="link" size="sm" className="px-0" onClick={() => wallEditStore.getState().close()}>
            Skip setup
          </Button>
          <Button size="sm" className="ml-auto" onClick={next}>
            Next: choose your frames
          </Button>
        </div>
      ) : (
        <div className="flex shrink-0 flex-col gap-2 border-t px-3 py-2">
          {/* Outside the scrolling list, so the total is on screen whichever row is being counted. */}
          <FramePickerSummary note={note} />
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => wallEditStore.getState().showStep('room')}>
              Back
            </Button>
            <Button variant="ghost" size="sm" onClick={() => wallEditStore.getState().close()}>
              Skip
            </Button>
            <span className="ml-auto" title={total === 0 ? 'Choose at least one piece, or skip' : (problem ?? undefined)}>
              <Button size="sm" disabled={total === 0 || problem !== null} onClick={add}>
                Add to wall
              </Button>
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
