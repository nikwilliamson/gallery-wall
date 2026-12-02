/**
 * Planner start-up: open the most recently updated wall (or make one), put it in the doc
 * store and keep it saved. Plain TS with the repository and store passed in, so it runs
 * against the memory repository in tests.
 */
import { createDefaultWall } from '../doc/defaultRoom';
import type { DocId, WallDoc } from '../doc/types';
import { startAutosave, type AutosaveHandle, type AutosaveOptions } from '../persistence/autosave';
import type { RecoveryResult } from '../persistence/pending';
import type { DocRepository } from '../persistence/repository';
import type { DocStore } from '../store/docStore';

export interface BootOptions {
  /** Makes the wall used when nothing can be loaded. Default: `createDefaultWall()`, the example room. */
  createDoc?: () => WallDoc;
  /** Called with the doc object each time it has been written to the repository. */
  onSaved?: (doc: WallDoc) => void;
  /** Called when a save fails. Autosave keeps running. */
  onSaveError?: (e: unknown) => void;
  /** Called when the open wall turns out to have been changed in another tab (its id), and when that is over (null). */
  onStale?: (id: DocId | null) => void;
  /** Debounce delay and timer for autosave, and where it keeps the pending copy of each change. */
  autosave?: Pick<AutosaveOptions, 'delayMs' | 'schedule' | 'pending'>;
  /**
   * Run before anything is opened: writes edits left in pending copies by a page that went
   * away before its save landed (`persistence/pending.ts`).
   */
  recover?: () => Promise<RecoveryResult>;
  /** Open this wall, if it is still saved and readable, instead of the most recent one. */
  prefer?: DocId | null;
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
  /** The running autosave: adopting loaded walls, the stale-tab state and its resolution. */
  autosave: AutosaveHandle;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** `“A”`, `“A” and “B”`, `“A”, “B” and “C”` */
function quoted(names: readonly string[]): string {
  const q = names.map((name) => `“${name}”`);
  return q.length <= 1 ? q.join('') : `${q.slice(0, -1).join(', ')} and ${q.at(-1) ?? ''}`;
}

/**
 * Opens the first wall that loads, most recently updated first (after `prefer`, if given).
 * A wall that will not load is skipped and named in `error`; it is left where it is, to be
 * looked at or deleted from the File menu. `doc` is null only when no saved wall opens.
 */
async function loadFirstReadable(repo: DocRepository, prefer: DocId | null): Promise<{ doc: WallDoc | null; error: string | null }> {
  let summaries;
  try {
    summaries = await repo.list();
  } catch (e) {
    return { doc: null, error: `Your saved walls could not be read, so a new wall was started. ${message(e)}` };
  }
  const order = [...summaries.filter((s) => s.id === prefer), ...summaries.filter((s) => s.id !== prefer)];

  const unreadable: Array<{ name: string; why: string }> = [];
  let doc: WallDoc | null = null;
  for (const summary of order) {
    try {
      // Null means the record vanished between list and load (another tab deleted it): try the next.
      doc = await repo.load(summary.id);
    } catch (e) {
      unreadable.push({ name: summary.name, why: message(e) });
    }
    if (doc !== null) break;
  }

  if (unreadable.length === 0) return { doc, error: null };
  const names = quoted(unreadable.map((u) => u.name));
  const whys = unreadable.map((u) => u.why).join(' ');
  const then = doc === null ? 'so a new wall was started' : `so your next most recent wall, “${doc.name}”, was opened instead`;
  return { doc, error: `${names} could not be opened, ${then}. ${whys}` };
}

export async function bootPlanner(repo: DocRepository, store: DocStore, opts: BootOptions = {}): Promise<BootResult> {
  const { onSaved, onSaveError } = opts;

  // First of all: edits a closed page left behind become saved walls, so everything below sees them.
  let recovery: RecoveryResult | null = null;
  try {
    recovery = (await opts.recover?.()) ?? null;
  } catch (e) {
    console.error('Recovering unsaved edits failed', e);
  }

  const loaded = await loadFirstReadable(repo, opts.prefer ?? null);
  let error = loaded.error;
  let doc = loaded.doc;
  const source = doc === null ? 'created' : 'loaded';
  /** True when `doc` is not what the repository holds, and autosave should try to write it. */
  let unsaved = false;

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
    // A recovered edit that storage would not take is still shown: it is newer than what was loaded.
    const newer = recovery?.unsaved.find((d) => d.id === doc?.id);
    if (newer !== undefined) {
      doc = newer;
      unsaved = true;
      onSaveError?.(new Error('An edit recovered from the last visit could not be stored'));
    } else {
      onSaved?.(doc);
    }
  }

  const autosave = startAutosave(store, repo, {
    ...opts.autosave,
    onSaved: (saved) => onSaved?.(saved),
    onError: (e) => onSaveError?.(e),
    onStale: (id) => opts.onStale?.(id),
  });
  // Putting the wall in the store is not an edit: nothing to save, unless it is the recovered doc.
  if (!unsaved) autosave.adopt(doc);
  store.getState().replaceDoc(doc);

  return { source, error, flush: autosave.flush, stop: autosave.stop, autosave };
}
