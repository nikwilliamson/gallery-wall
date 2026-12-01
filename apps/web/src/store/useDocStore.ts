import { useStore } from 'zustand';
import { createEmptyDoc } from '../doc/defaults';
import { createDocStore, type DocState, type DocStore } from './docStore';

/** The app's one document store. Tests should build their own with `createDocStore`. */
export const docStore: DocStore = createDocStore(createEmptyDoc());

/** Subscribes a component to a slice of the document store. */
export function useDocStore<T>(selector: (state: DocState) => T): T {
  return useStore(docStore, selector);
}
