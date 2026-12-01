import type { WallDoc } from '../doc/types';
import type { DocRepository } from './repository';

/** The part of the doc store autosave needs. `DocStore` satisfies it. */
export interface AutosaveSource {
  getState(): { readonly doc: WallDoc };
  subscribe(
    listener: (state: { readonly doc: WallDoc }, prev: { readonly doc: WallDoc }) => void,
  ): () => void;
}

/** Runs `fn` after `ms` and returns a function that cancels it. */
export type AutosaveScheduler = (fn: () => void, ms: number) => () => void;

export interface AutosaveOptions {
  /** Quiet time after the last change before saving. Default 500 ms. */
  delayMs?: number;
  /** Called when a save fails. Autosave keeps running. Default: log to the console. */
  onError?: (e: unknown) => void;
  /** Called each time a save has been written, with the doc that was saved. */
  onSaved?: (doc: WallDoc) => void;
  /** Timer, for tests. Default: `setTimeout` / `clearTimeout`. */
  schedule?: AutosaveScheduler;
}

export const AUTOSAVE_DELAY_MS = 500;

const defaultScheduler: AutosaveScheduler = (fn, ms) => {
  const handle = setTimeout(fn, ms);
  return () => {
    clearTimeout(handle);
  };
};

export interface AutosaveHandle {
  /**
   * Saves any change still waiting for the debounce now, and resolves once every save
   * started so far has settled. Autosave carries on afterwards.
   */
  flush(): Promise<void>;
  /** Flushes, then stops listening for good. */
  stop(): Promise<void>;
}

/**
 * Saves the store's doc to `repo` after each burst of changes (trailing debounce).
 * Saves run one at a time, in order, so an older doc can never land after a newer one.
 * Neither `flush` nor `stop` rejects: a failed save goes to `onError`.
 */
export function startAutosave(
  store: AutosaveSource,
  repo: DocRepository,
  opts: AutosaveOptions = {},
): AutosaveHandle {
  const delayMs = opts.delayMs ?? AUTOSAVE_DELAY_MS;
  const onError = opts.onError ?? ((e: unknown) => console.error('Autosave failed', e));
  const schedule = opts.schedule ?? defaultScheduler;

  let cancel: (() => void) | null = null;
  let queue: Promise<void> = Promise.resolve();

  const save = (): void => {
    queue = queue
      .then(async () => {
        // Read at save time, so a queued save writes the newest doc, not a stale one.
        const doc = store.getState().doc;
        await repo.save(doc);
        opts.onSaved?.(doc);
      })
      .catch(onError);
  };

  const saveIfWaiting = (): void => {
    if (cancel === null) return;
    cancel();
    cancel = null;
    save();
  };

  const unsubscribe = store.subscribe((state, prev) => {
    if (state.doc === prev.doc) return;
    cancel?.();
    cancel = schedule(saveIfWaiting, delayMs);
  });

  const flush = (): Promise<void> => {
    saveIfWaiting();
    return queue;
  };

  return {
    flush,
    stop() {
      unsubscribe();
      return flush();
    },
  };
}
