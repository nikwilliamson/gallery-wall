/**
 * Planner start-up: open the most recently updated wall (or make one), put it in the doc
 * store and keep it saved. Plain TS with the repository and store passed in, so it runs
 * against the memory repository in tests.
 */
import { createDefaultWall } from '../doc/defaultRoom';
import type { WallDoc } from '../doc/types';
import { startAutosave, type AutosaveOptions } from '../persistence/autosave';
import type { DocRepository } from '../persistence/repository';
import type { DocStore } from '../store/docStore';

export interface BootOptions {
  /** Makes the wall used when nothing can be loaded. Default: `createDefaultWall()`, the example room. */
  createDoc?: () => WallDoc;
  /** Called with the doc object each time it has been written to the repository. */
  onSaved?: (doc: WallDoc) => void;
  /** Called when a save fails. Autosave keeps running. */
  onSaveError?: (e: unknown) => void;
  /** Debounce delay and timer for autosave. */
  autosave?: Pick<AutosaveOptions, 'delayMs' | 'schedule'>;
}

export interface BootResult {
  /** Whether the store's doc came from the repository or was made fresh. */
  source: 'loaded' | 'created';
  /** A sentence for the user if anything went wrong while loading; null if nothing did. */
  error: string | null;
  /** Saves any change still waiting for the debounce, and resolves when it is written. */
  flush(): Promise<void>;
  /** Flushes, then stops autosave for good. */
  stop(): Promise<void>;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function loadMostRecent(repo: DocRepository): Promise<{ doc: WallDoc | null; error: string | null }> {
  let latest;
  try {
    latest = (await repo.list())[0];
  } catch (e) {
    return { doc: null, error: `Your saved walls could not be read, so a new wall was started. ${message(e)}` };
  }
  if (latest === undefined) return { doc: null, error: null };

  try {
    // Null means the record vanished between list and load (another tab deleted it).
    return { doc: await repo.load(latest.id), error: null };
  } catch (e) {
    return { doc: null, error: `Your last wall could not be opened, so a new wall was started. ${message(e)}` };
  }
}

export async function bootPlanner(repo: DocRepository, store: DocStore, opts: BootOptions = {}): Promise<BootResult> {
  const { onSaved, onSaveError } = opts;

  const loaded = await loadMostRecent(repo);
  let error = loaded.error;
  let doc = loaded.doc;
  const source = doc === null ? 'created' : 'loaded';

  if (doc === null) {
    doc = (opts.createDoc ?? createDefaultWall)();
    try {
      await repo.save(doc);
      onSaved?.(doc);
    } catch (e) {
      onSaveError?.(e);
      error ??= `This wall could not be saved. ${message(e)}`;
    }
  } else {
    onSaved?.(doc);
  }

  store.getState().replaceDoc(doc);

  const autosave = startAutosave(store, repo, {
    ...opts.autosave,
    onSaved: (saved) => onSaved?.(saved),
    onError: (e) => onSaveError?.(e),
  });
  return { source, error, flush: autosave.flush, stop: autosave.stop };
}
