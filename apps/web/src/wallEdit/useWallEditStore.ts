import { useStore } from 'zustand';
import { createWallEditStore, type WallEditState, type WallEditStore } from './wallEditStore';

/** The app's one wall-edit store. Tests should build their own with `createWallEditStore`. */
export const wallEditStore: WallEditStore = createWallEditStore();

/** Subscribes a component to a slice of the wall-edit store. */
export function useWallEditStore<T>(selector: (state: WallEditState) => T): T {
  return useStore(wallEditStore, selector);
}
