import { useStore } from 'zustand';
import { createWizardStore, type WizardState, type WizardStore } from './wizardStore';

/** The app's one wizard store. Tests should build their own with `createWizardStore`. */
export const wizardStore: WizardStore = createWizardStore();

/** Subscribes a component to a slice of the wizard store. */
export function useWizardStore<T>(selector: (state: WizardState) => T): T {
  return useStore(wizardStore, selector);
}
