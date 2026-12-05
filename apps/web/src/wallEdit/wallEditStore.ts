/**
 * Which of the planner's states is showing, and which setup step goes with it. It is not
 * part of the document and never an undo step; everything the steps change about the wall
 * goes through the same store actions as the inspector.
 *
 * - `planning` (the default): the inspector has the right-hand column.
 * - `onboarding`: a wall that is not set up yet (`WallDoc.setup` is `pending`) is being set
 *   up, through the seven steps of `steps.ts` in order, with Back and Next, in `SetupPanel`.
 * - `edit`: one of the four editable steps (`EditableStep`) is open on its own, from the
 *   right sidebar's Edit buttons, with Done only.
 *
 * Two flags follow from the mode and the step, and are kept in step with them here:
 * - `open`: wall history is open, on the `basics` and `features` steps in either mode.
 *   `store/historyModes.ts` reads it, so a size, trim or spacing edit made in the room step
 *   can be undone there.
 * - `features`: wall features (every fixture) can be added and changed, on the `features`
 *   step only, in either mode. The rule is `canEditFixtures` in `interaction/selection.ts`,
 *   which reads this and nothing else.
 * No React here; see `useWallEditStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EditableStep, SetupStep } from './steps';

export type WallEditMode = 'planning' | 'edit' | 'onboarding';

export interface WallEditState {
  readonly mode: WallEditMode;
  /** The step showing. In `planning` it means nothing (and is `start`). */
  readonly step: SetupStep;
  /** True while wall history is open: on the `basics` or `features` step, in `edit` or `onboarding`. */
  readonly open: boolean;
  /** True while wall features can be added and changed: on the `features` step, in `edit` or `onboarding`. */
  readonly features: boolean;
  /** Opens one step on its own, with Done only. During onboarding it goes to that step instead, so Finish is still needed. */
  openEdit(step: EditableStep): void;
  /** Starts onboarding at `at` (the first step, `start`, unless said): a wall was just made, or one not yet set up was opened. */
  startOnboarding(at?: 'start' | 'basics' | 'look'): void;
  /** Onboarding only: goes to the given step. */
  showStep(step: SetupStep): void;
  /** Done, Finish: back to planning. */
  close(): void;
}

export type WallEditStore = StoreApi<WallEditState>;

/** The two flags that follow from the mode and the step: wall history open, and wall features editable. */
export function stepAccess(mode: WallEditMode, step: SetupStep): { open: boolean; features: boolean } {
  const setup = mode !== 'planning';
  return { open: setup && (step === 'basics' || step === 'features'), features: setup && step === 'features' };
}

export function createWallEditStore(): WallEditStore {
  return createStore<WallEditState>()((set, get) => ({
    mode: 'planning',
    step: 'start',
    open: false,
    features: false,
    openEdit(step) {
      if (get().mode === 'onboarding') return get().showStep(step);
      set({ mode: 'edit', step, ...stepAccess('edit', step) });
    },
    startOnboarding(at = 'start') {
      set({ mode: 'onboarding', step: at, ...stepAccess('onboarding', at) });
    },
    showStep(step) {
      if (get().mode !== 'onboarding') return;
      set({ step, ...stepAccess('onboarding', step) });
    },
    close() {
      set({ mode: 'planning', step: 'start', open: false, features: false });
    },
  }));
}
