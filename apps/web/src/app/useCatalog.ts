import { useEffect, useSyncExternalStore } from 'react';
import { loadCatalog, type Catalog } from '../doc/catalog';

/**
 * The frame catalogue for components: fetched (as its own chunk) the first time something
 * asks for it, then the same object for every caller. A failed fetch is remembered as
 * failed until `retry`, which asks again (`loadCatalog` forgets a failure).
 */
type CatalogState = { readonly status: 'idle' | 'loading' | 'failed'; readonly catalog: null } | { readonly status: 'ready'; readonly catalog: Catalog };

let state: CatalogState = { status: 'idle', catalog: null };
const listeners = new Set<() => void>();

function setState(next: CatalogState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = (): CatalogState => state;

/** Starts the fetch unless it is under way or done. */
function load(): void {
  if (state.status === 'loading' || state.status === 'ready') return;
  setState({ status: 'loading', catalog: null });
  loadCatalog().then(
    (catalog) => setState({ status: 'ready', catalog }),
    () => setState({ status: 'failed', catalog: null }),
  );
}

/** The catalogue, or null until it has arrived (and while a failed fetch has not been retried). */
export function useCatalog(): Catalog | null {
  return useCatalogStatus().catalog;
}

/** Where the catalogue's fetch stands, and a way to ask again after a failure. */
export function useCatalogStatus(): { status: CatalogState['status']; catalog: Catalog | null; retry: () => void } {
  const current = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    if (snapshot().status === 'idle') load();
  }, []);
  return { status: current.status, catalog: current.catalog, retry: load };
}
