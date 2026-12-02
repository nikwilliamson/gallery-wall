/**
 * Which of the planner's states is showing, and what the panels that go with it hold. It
 * is not part of the document and never an undo step; everything these panels change about
 * the wall goes through the same store actions as the inspector.
 *
 * - `planning` (the default): the inspector has the right-hand column.
 * - `edit`: the Edit wall panel has it, with every wall control in one column.
 * - `onboarding`: a wall made in this visit is being set up, in two steps: `room` (the Edit
 *   wall controls) and `frames` (the frame picker).
 *
 * `open` says whether wall features (every fixture) can be added and changed: in `edit`,
 * and on onboarding's `room` step. The rule is `canEditFixtures` in
 * `interaction/selection.ts`, which reads this state and nothing else.
 * No React here; see `useWallEditStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { EMPTY_PICKER, type PickerState } from '../doc/framePicker';

export type WallEditMode = 'planning' | 'edit' | 'onboarding';
/** Onboarding's two steps: set up the room, then choose the frames. */
export type OnboardingStep = 'room' | 'frames';
/** What a wall being set up started as: the example room, or a blank 12' × 8' wall. */
export type StartingPoint = 'example' | 'blank';

export interface WallEditState {
  readonly mode: WallEditMode;
  /** The onboarding step. Only means anything while `mode` is `onboarding`. */
  readonly step: OnboardingStep;
  /** True while wall features can be changed: Edit wall, and onboarding's room step. */
  readonly open: boolean;
  /** Onboarding: which starting point the wall was last given. */
  readonly startingPoint: StartingPoint;
  /** Onboarding's frame picker, kept here so going Back and Next again does not empty it. */
  readonly picker: PickerState;
  /** Onboarding: whether "Add to wall" also arranges the pieces. */
  readonly arrange: boolean;
  /** Opens the Edit wall panel. From onboarding, this leaves onboarding for it. */
  openEdit(): void;
  /** Starts onboarding at its first step, with an empty picker: a wall was just made. */
  startOnboarding(): void;
  /** Onboarding only: goes to the given step. */
  showStep(step: OnboardingStep): void;
  /** Done, Skip, Skip setup: back to planning. */
  close(): void;
  setStartingPoint(startingPoint: StartingPoint): void;
  setPicker(picker: PickerState): void;
  setArrange(arrange: boolean): void;
}

export type WallEditStore = StoreApi<WallEditState>;

/** Whether wall features can be changed in this mode and step. */
export function isWallOpen(mode: WallEditMode, step: OnboardingStep): boolean {
  return mode === 'edit' || (mode === 'onboarding' && step === 'room');
}

const FRESH = { step: 'room', startingPoint: 'example', picker: EMPTY_PICKER, arrange: true } as const;

export function createWallEditStore(): WallEditStore {
  return createStore<WallEditState>()((set, get) => ({
    mode: 'planning',
    open: false,
    ...FRESH,
    openEdit() {
      set({ mode: 'edit', open: true, ...FRESH });
    },
    startOnboarding() {
      set({ mode: 'onboarding', open: true, ...FRESH });
    },
    showStep(step) {
      if (get().mode !== 'onboarding') return;
      set({ step, open: isWallOpen('onboarding', step) });
    },
    close() {
      set({ mode: 'planning', open: false, ...FRESH });
    },
    setStartingPoint(startingPoint) {
      if (startingPoint !== get().startingPoint) set({ startingPoint });
    },
    setPicker(picker) {
      if (picker !== get().picker) set({ picker });
    },
    setArrange(arrange) {
      if (arrange !== get().arrange) set({ arrange });
    },
  }));
}
