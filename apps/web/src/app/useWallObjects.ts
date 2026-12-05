import { useEffect, useSyncExternalStore } from 'react';
import { loadWallObjects, type WallObjectCatalog } from '../doc/wallObjects';

/**
 * The wall-objects catalogue for components: fetched (as its own chunk) the first time something
 * asks for it, then the same object for every caller. A failed fetch is remembered as
 * failed until `retry`, which asks again (`loadWallObjects` forgets a failure).
 */
type WallObjectsState = { readonly status: 'idle' | 'loading' | 'failed'; readonly catalog: null } | { readonly status: 'ready'; readonly catalog: WallObjectCatalog };

let state: WallObjectsState = { status: 'idle', catalog: null };
const listeners = new Set<() => void>();

function setState(next: WallObjectsState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = (): WallObjectsState => state;

/** Starts the fetch unless it is under way or done. */
function load(): void {
  if (state.status === 'loading' || state.status === 'ready') return;
  setState({ status: 'loading', catalog: null });
  loadWallObjects().then(
    (catalog) => setState({ status: 'ready', catalog }),
    () => setState({ status: 'failed', catalog: null }),
  );
}

/** The catalogue, or null until it has arrived (and while a failed fetch has not been retried). */
export function useWallObjects(): WallObjectCatalog | null {
  return useWallObjectsStatus().catalog;
}

/** Where the catalogue's fetch stands, and a way to ask again after a failure. */
export function useWallObjectsStatus(): { status: WallObjectsState['status']; catalog: WallObjectCatalog | null; retry: () => void } {
  const current = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    if (snapshot().status === 'idle') load();
  }, []);
  return { status: current.status, catalog: current.catalog, retry: load };
}
