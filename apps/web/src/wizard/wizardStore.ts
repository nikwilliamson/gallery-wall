/**
 * The wall wizard's own state: whether it is showing and which step it is on. It is not
 * part of the document and never an undo step; everything the wizard changes about the
 * wall goes through the same store actions as the inspector.
 *
 * `open` is also the planner's state: open is wall setup, closed is planning. Wall
 * features (every fixture) can be added and changed only while it is open; the rule is
 * `canEditFixtures` in `interaction/selection.ts`, which reads this state.
 * No React here; see `useWizardStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

/** Width and height; trim; doors, windows and fixtures; summary. */
export const WIZARD_STEPS = ['size', 'trim', 'features', 'done'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export interface WizardState {
  readonly open: boolean;
  readonly step: WizardStep;
  /** Opens the wizard at its first step, or at `step` ("Edit in wall setup" opens at the wall features). */
  start(step?: WizardStep): void;
  /** Forward one step; on the last step it stays put (finishing is `close`). */
  next(): void;
  /** Back one step; on the first step it stays put. */
  back(): void;
  /** Finish or skip: both just close it. */
  close(): void;
}

export type WizardStore = StoreApi<WizardState>;

/** The step `offset` away from `step`, held at the two ends. */
export function stepFrom(step: WizardStep, offset: number): WizardStep {
  const index = Math.min(WIZARD_STEPS.length - 1, Math.max(0, WIZARD_STEPS.indexOf(step) + offset));
  return WIZARD_STEPS[index] ?? step;
}

export function createWizardStore(): WizardStore {
  return createStore<WizardState>()((set, get) => ({
    open: false,
    step: 'size',
    start(step = 'size') {
      set({ open: true, step });
    },
    next() {
      set({ step: stepFrom(get().step, 1) });
    },
    back() {
      set({ step: stepFrom(get().step, -1) });
    },
    close() {
      set({ open: false, step: 'size' });
    },
  }));
}
