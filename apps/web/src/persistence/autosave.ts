import type { DocId, WallDoc } from '../doc/types';
import type { PendingStore } from './pending';
import { StaleDocError, type DocRepository } from './repository';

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
  /**
   * Called with the open wall's id when it turns out another tab has changed it (this tab
   * is stale: nothing more is saved until `overwrite`), and with null when that is over.
   */
  onStale?: (id: DocId | null) => void;
  /**
   * Where each change is copied synchronously, so it survives the page closing before the
   * save lands (`pending.ts`). Left out, there is only the debounced save.
   */
  pending?: PendingStore;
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
  /**
   * Says that `doc` is what the repository holds (it was just loaded from it, or saved to
   * it by someone else). Putting it in the store then saves nothing. Call it before
   * `replaceDoc`.
   */
  adopt(doc: WallDoc): void;
  /** The wall is being deleted: drops anything waiting to be saved to it, and its pending copy, for good. */
  discard(id: DocId): void;
  /** Another tab reports having changed this wall. If it is the open one, this tab is now stale. */
  markStale(id: DocId): void;
  /** The id of the open wall if this tab is stale for it, else null. */
  staleId(): DocId | null;
  /**
   * The user's "keep my version": writes the open doc over whatever is stored, ends the
   * stale state and resumes autosave. Resolves when the write has settled.
   */
  overwrite(): Promise<void>;
}

/**
 * Saves the store's doc to `repo` after each burst of changes (trailing debounce).
 * Saves run one at a time, in order, so an older doc can never land after a newer one.
 * Neither `flush` nor `stop` rejects: a failed save goes to `onError`.
 *
 * What is saved is the doc captured when the change was seen, under that doc's own id. It
 * is never read from the store at save time: by then the store may hold another wall (the
 * user opened one while a save was waiting), and reading it then would both lose the edit
 * and write the wrong wall (m7). A change to a different wall sends the waiting doc on its
 * way first, so each wall's last edit is saved to that wall.
 *
 * When the repository refuses a save because another tab changed the wall (`StaleDocError`),
 * this tab is stale: `onStale` is told, the edit stays on screen, and nothing is written
 * for that wall until `overwrite()`, or until another wall is opened.
 */
export function startAutosave(
  store: AutosaveSource,
  repo: DocRepository,
  opts: AutosaveOptions = {},
): AutosaveHandle {
  const delayMs = opts.delayMs ?? AUTOSAVE_DELAY_MS;
  const onError = opts.onError ?? ((e: unknown) => console.error('Autosave failed', e));
  const schedule = opts.schedule ?? defaultScheduler;
  const { pending } = opts;

  let cancel: (() => void) | null = null;
  /** The newest doc not yet handed to the queue. */
  let waiting: WallDoc | null = null;
  /** The doc object the repository is known to hold: seeing it in the store is not a change to save. */
  let stored: WallDoc | null = null;
  let stale: DocId | null = null;
  const discarded = new Set<DocId>();
  let queue: Promise<void> = Promise.resolve();

  const becomeStale = (id: DocId): void => {
    if (stale === id) return;
    stale = id;
    if (waiting?.id === id) {
      waiting = null;
      cancel?.();
      cancel = null;
    }
    // A stale tab's edits must not come back as a recovered copy either.
    pending?.clear(id);
    opts.onStale?.(id);
  };

  const enqueue = (doc: WallDoc, overwrite = false): void => {
    queue = queue
      .then(async () => {
        if (discarded.has(doc.id) || (stale === doc.id && !overwrite)) return;
        try {
          await repo.save(doc, overwrite ? { overwrite: true } : undefined);
        } catch (e) {
          // Refused because another tab changed the open wall: not an error, a state the user resolves.
          if (e instanceof StaleDocError && store.getState().doc.id === doc.id) return becomeStale(doc.id);
          throw e;
        }
        stored = doc;
        pending?.landed(doc);
        opts.onSaved?.(doc);
      })
      .catch(onError);
  };

  const saveIfWaiting = (): void => {
    cancel?.();
    cancel = null;
    if (waiting === null) return;
    const doc = waiting;
    waiting = null;
    enqueue(doc);
  };

  /** `doc` is in the store and is not what the repository holds: keep a copy now, save it after the quiet time. */
  const noteChange = (doc: WallDoc): void => {
    if (doc === stored || discarded.has(doc.id) || stale === doc.id) return;
    waiting = doc;
    cancel?.();
    // The copy is kept synchronously. If it could not be, IndexedDB is all there is: do not wait.
    const kept = pending === undefined || pending.write(doc, repo.revOf(doc.id));
    cancel = schedule(saveIfWaiting, kept ? delayMs : 0);
  };

  const unsubscribe = store.subscribe((state, prev) => {
    const { doc } = state;
    if (doc === prev.doc) return;
    // Another wall is in the store: what was waiting belongs to the one that left. Send it on now.
    if (doc.id !== prev.doc.id) {
      saveIfWaiting();
      if (stale !== null) {
        stale = null;
        opts.onStale?.(null);
      }
    }
    noteChange(doc);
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
    adopt(doc) {
      stored = doc;
    },
    discard(id) {
      discarded.add(id);
      if (waiting?.id === id) {
        waiting = null;
        cancel?.();
        cancel = null;
      }
      pending?.clear(id);
    },
    markStale(id) {
      if (store.getState().doc.id === id && !discarded.has(id)) becomeStale(id);
    },
    staleId: () => stale,
    overwrite() {
      const doc = store.getState().doc;
      if (stale !== doc.id) return queue;
      cancel?.();
      cancel = null;
      waiting = null;
      enqueue(doc, true);
      // Cleared once the write is on its way, in order: a save queued behind it then goes through as usual.
      queue = queue.then(() => {
        if (stale !== doc.id) return;
        // The overwrite failed if the doc is not the stored one; stay stale so nothing is written blind.
        if (stored !== doc) return;
        stale = null;
        opts.onStale?.(null);
        // Edits made while the overwrite was being written were not being kept. They are now.
        const current = store.getState().doc;
        if (current.id === doc.id) noteChange(current);
      });
      return queue;
    },
  };
}
