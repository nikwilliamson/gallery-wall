import { useStore } from 'zustand';
import { createUiStore, type UiState, type UiStore } from './uiStore';

/** The app's one UI store. Tests should build their own with `createUiStore`. */
export const uiStore: UiStore = createUiStore();

/** Subscribes a component to a slice of the UI store. */
export function useUiStore<T>(selector: (state: UiState) => T): T {
  return useStore(uiStore, selector);
}
