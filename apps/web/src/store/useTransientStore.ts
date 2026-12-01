import { useStore } from 'zustand';
import { createTransientStore, type TransientState, type TransientStore } from './transientStore';

/** The app's one transient store. Tests should build their own with `createTransientStore`. */
export const transientStore: TransientStore = createTransientStore();

/** Subscribes a component to a slice of the transient store. */
export function useTransientStore<T>(selector: (state: TransientState) => T): T {
  return useStore(transientStore, selector);
}
