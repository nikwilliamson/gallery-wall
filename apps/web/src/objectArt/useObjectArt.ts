import { useEffect, useSyncExternalStore } from 'react';
import type { ObjectArt, ObjectArtSet } from './types';

/**
 * The catalogue drawings for components: fetched as their own chunk the first time a
 * catalogue piece is drawn, then shared. Until they arrive (and if the fetch fails) a piece
 * is drawn as its plain shape.
 */
let art: ObjectArtSet | null = null;
let loading = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function load(): void {
  if (art !== null || loading) return;
  loading = true;
  import('./all').then(
    (m) => {
      art = m.OBJECT_ART;
      for (const listener of listeners) listener();
    },
    () => {
      loading = false;
    },
  );
}

/** The drawing for a catalogue id, or null: no id, no drawing for it, or not loaded yet. */
export function useObjectArt(id: string | null | undefined): ObjectArt | null {
  const set = useSyncExternalStore(
    subscribe,
    () => art,
    () => null,
  );
  const wanted = id !== null && id !== undefined;
  useEffect(() => {
    if (wanted) load();
  }, [wanted]);
  return wanted ? (set?.[id] ?? null) : null;
}
