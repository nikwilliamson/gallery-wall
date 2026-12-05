/**
 * The planner session: boots once per page load against IndexedDB and tracks what the UI
 * needs to know about it (ready yet, load problems, whether the doc on screen is saved,
 * whether another tab has changed the wall). No React here; `useSession.ts` has the hook.
 */
import { createStore } from 'zustand/vanilla';
import type { DocId, WallDoc } from '../doc/types';
import type { AutosaveHandle } from '../persistence/autosave';
import { createIdbRepository } from '../persistence/idbRepository';
import { createMemoryRepository } from '../persistence/memoryRepository';
import { createPendingStore, holdTabLock, recoverPending, tabIsAlive, type TabLocks } from '../persistence/pending';
import type { DocRepository } from '../persistence/repository';
import { createTabChannel } from '../persistence/tabChannel';
import { cancelGesture } from '../interaction/gesture';
import { forgetFillPrefs } from '../store/fillPrefs';
import { bindScaleCue, forgetScaleCue } from '../store/scaleCuePrefs';
import { docStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { wallEditStore } from '../wallEdit/useWallEditStore';
import { createEmptyDoc } from '../doc/defaults';
import { resumeStep } from '../store/actions/onboarding';
import { bootPlanner } from './boot';
import { safeLocalStorage } from './platform';
import { createWallManager, type OpenedHow, type WallManager } from './walls';

export interface SessionState {
  readonly phase: 'loading' | 'ready';
  /** A problem to show in the banner, or null. */
  readonly notice: string | null;
  /**
   * The doc object last written to IndexedDB. The doc on screen is saved when it is this
   * one. A doc that is only in the pending copy (`persistence/pending.ts`) is not: it would
   * survive the page closing, but "Saved" is kept for what is in the store the walls live in.
   */
  readonly savedDoc: WallDoc | null;
  readonly saveFailed: boolean;
  /**
   * True when another tab has changed the open wall since this tab loaded it. Nothing is
   * saved while it is: the user reloads to see the other version, or keeps this one.
   */
  readonly stale: boolean;
}

export const sessionStore = createStore<SessionState>()(() => ({
  phase: 'loading',
  notice: null,
  savedDoc: null,
  saveFailed: false,
  stale: false,
}));

export function dismissNotice(): void {
  sessionStore.setState({ notice: null });
}

const NO_STORAGE = 'This browser is not allowing storage, so changes will be lost when the page closes.';
const SAVE_FAILED = 'Changes could not be saved. They will be lost if the page closes.';

function openRepository(): { repo: DocRepository; notice: string | null } {
  try {
    return { repo: createIdbRepository(), notice: null };
  } catch {
    // IndexedDB is missing or blocked outright. Carry on in memory so the planner still works.
    return { repo: createMemoryRepository(), notice: NO_STORAGE };
  }
}

/** `sessionStorage`, or null where the browser refuses it. */
function safeSessionStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Where "Reload" leaves the id of the wall to open again, for the page load that follows in the same tab. */
const REOPEN_KEY = 'salon:reopen';

function takeReopenHint(): DocId | null {
  try {
    const storage = safeSessionStorage();
    const id = storage?.getItem(REOPEN_KEY) ?? null;
    storage?.removeItem(REOPEN_KEY);
    // An id from storage is only ever compared with the ids of saved walls.
    return id as DocId | null;
  } catch {
    return null;
  }
}

function webLocks(): TabLocks | null {
  try {
    return typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks !== undefined ? navigator.locks : null;
  } catch {
    return null;
  }
}

/**
 * Which state a wall that has just been put on screen opens in. A new wall starts setup at
 * step 0. Any other wall (opened, imported, duplicated, or loaded at start-up) that is still
 * being set up (`setup` is `pending`) picks setup up again at `resumeStep`; a wall that is set
 * up opens in planning.
 */
function openSetupFor(doc: WallDoc, how: OpenedHow): void {
  const wallEdit = wallEditStore.getState();
  if (how === 'new') wallEdit.startOnboarding('start');
  else if (doc.setup === 'pending') wallEdit.startOnboarding(resumeStep(doc));
  else wallEdit.close();
}

let started: Promise<void> | null = null;
let manager: WallManager | null = null;
let autosave: AutosaveHandle | null = null;

/** The saved walls behind the header's Open and the wall view's actions. There once the session is ready. */
export function walls(): WallManager {
  if (manager === null) throw new Error('The session has not started');
  return manager;
}

/**
 * The stale-tab notice's "Reload": loads the page again, which opens the wall as the other
 * tab left it. This tab's unsaved edits to it go, which is what the button says.
 */
export function reloadForLatest(): void {
  try {
    // The wall this tab had open, not whichever was changed last anywhere.
    safeSessionStorage()?.setItem(REOPEN_KEY, docStore.getState().doc.id);
  } catch {
    // Without it the most recently changed wall opens, which is nearly always the same one.
  }
  window.location.reload();
}

/**
 * The stale-tab notice's "Keep my version", after its confirmation: writes this tab's wall
 * over the other tab's and starts autosaving again. The other tab becomes the stale one.
 */
export function keepMyVersion(): Promise<void> {
  return autosave?.overwrite() ?? Promise.resolve();
}

/** Starts the session the first time it is called; later calls return the same promise. */
export function startSession(): Promise<void> {
  started ??= (async () => {
    const { repo, notice } = openRepository();
    const storage = safeLocalStorage();
    const channel = createTabChannel({ BroadcastChannel: globalThis.BroadcastChannel, storage, events: window });
    // Held for as long as this page lives: how another tab knows a pending copy of ours is not abandoned.
    const locks = webLocks();
    if (locks !== null) holdTabLock(locks, repo.session);

    const boot = await bootPlanner(repo, docStore, {
      // A first wall is blank and still to be set up: step 0 offers a prebuilt room.
      createDoc: () => createEmptyDoc(),
      // Every change is copied to localStorage as it is made, so it survives the page closing before the save lands.
      autosave: { pending: createPendingStore(storage, repo.session) },
      recover: () => recoverPending(repo, storage, locks === null ? {} : { isAlive: tabIsAlive(locks) }),
      prefer: takeReopenHint(),
      onSaved: (doc) => {
        sessionStore.setState({ savedDoc: doc, saveFailed: false });
        const rev = repo.revOf(doc.id);
        if (rev !== null) channel.post({ type: 'saved', id: doc.id, rev, session: repo.session });
      },
      onSaveError: (e) => {
        console.error('Saving the wall failed', e);
        sessionStore.setState((s) => ({ saveFailed: true, notice: s.notice ?? SAVE_FAILED }));
      },
      onStale: (id) => sessionStore.setState({ stale: id !== null }),
    });
    autosave = boot.autosave;
    // A wall made just now starts setup at step 0; one opened part-way through setup picks up where it left off.
    openSetupFor(docStore.getState().doc, boot.source === 'created' ? 'new' : 'opened');

    // Another tab saved or deleted a wall. If it is the one open here and we have not seen that
    // revision, this tab is showing an old copy: say so now, before the user edits it.
    channel.subscribe((message) => {
      if (message.session === repo.session) return;
      if (message.type === 'removed' || (repo.revOf(message.id) ?? -1) < message.rev) boot.autosave.markStale(message.id);
    });

    // The scale cue is a per-wall preference kept beside the walls, not in them.
    bindScaleCue(docStore, uiStore, storage);
    manager = createWallManager({
      repo,
      store: docStore,
      flush: boot.flush,
      adopt: boot.autosave.adopt,
      discard: boot.autosave.discard,
      onOpened: (doc, how) => {
        // What was selected, entered or mid-drag belonged to the other wall.
        cancelGesture();
        uiStore.getState().reset();
        sessionStore.setState({ savedDoc: doc, saveFailed: false });
        openSetupFor(doc, how);
      },
      onRemoved: (id) => {
        forgetScaleCue(storage, id);
        forgetFillPrefs(storage, id);
        channel.post({ type: 'removed', id, session: repo.session });
      },
    });
    sessionStore.setState((s) => ({ phase: 'ready', notice: notice ?? boot.error ?? s.notice }));

    // Start the save the moment the tab is hidden or the page is going away, without waiting
    // for the debounce. It may not finish before the page is gone; the pending copy is what
    // makes sure the edit is there next time.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void boot.flush();
    });
    window.addEventListener('pagehide', () => void boot.flush());
  })();
  return started;
}
