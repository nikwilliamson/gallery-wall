import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { createStore } from 'zustand/vanilla';
import { EMPTY_FILTER, type CatalogFilter } from '../../doc/catalog';
import { uiStore } from '../../store/useUiStore';

/**
 * What a product browser keeps about how it is being used: the filter (search text included)
 * and the finish chosen on each product's tile. The Library's browser keeps it in the ui store;
 * another browser (onboarding's) gives its own with `BrowseProvider`, so the two never show one
 * another's search.
 */
export interface BrowseSlice {
  readonly catalogFilter: CatalogFilter;
  readonly chosenFinishes: Readonly<Record<string, string>>;
  setCatalogFilter(filter: CatalogFilter): void;
  chooseFinish(productKey: string, finish: string): void;
}

/** Somewhere a `BrowseSlice` lives: read it now, and hear when it changes. */
export interface BrowseSource {
  get(): BrowseSlice;
  subscribe(listener: () => void): () => void;
}

/** The ui store, which holds the Library's. */
const UI_SOURCE: BrowseSource = { get: () => uiStore.getState(), subscribe: (listener) => uiStore.subscribe(listener) };

/** A browser's own state, empty: no search, no filter, no finish chosen. */
export function createBrowseSource(): BrowseSource {
  const store = createStore<BrowseSlice>()((set, get) => ({
    catalogFilter: EMPTY_FILTER,
    chosenFinishes: {},
    setCatalogFilter(filter) {
      if (filter !== get().catalogFilter) set({ catalogFilter: filter });
    },
    chooseFinish(productKey, finish) {
      if (get().chosenFinishes[productKey] !== finish) set({ chosenFinishes: { ...get().chosenFinishes, [productKey]: finish } });
    },
  }));
  return { get: store.getState, subscribe: store.subscribe };
}

const BrowseContext = createContext<BrowseSource>(UI_SOURCE);

/** Browsers under this keep their state in `source`, not in the ui store. */
export function BrowseProvider({ source, children }: { source: BrowseSource; children: ReactNode }) {
  return <BrowseContext.Provider value={source}>{children}</BrowseContext.Provider>;
}

/** A part of the browser's state, re-read when it changes. `select` must return what is stored, not something made fresh. */
export function useBrowse<T>(select: (slice: BrowseSlice) => T): T {
  const source = useContext(BrowseContext);
  return useSyncExternalStore(source.subscribe, () => select(source.get()));
}

/** The browser's state as it is now, for event handlers. */
export function useBrowseNow(): () => BrowseSlice {
  return useContext(BrowseContext).get;
}
