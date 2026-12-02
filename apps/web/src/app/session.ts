/**
 * The planner session: boots once per page load against IndexedDB and tracks what the UI
 * needs to know about it (ready yet, load problems, whether the doc on screen is saved).
 * No React here; `useSession.ts` has the hook.
 */
import { createStore } from 'zustand/vanilla';
import type { WallDoc } from '../doc/types';
import { createIdbRepository } from '../persistence/idbRepository';
import { createMemoryRepository } from '../persistence/memoryRepository';
import type { DocRepository } from '../persistence/repository';
import { cancelGesture } from '../interaction/gesture';
import { bindScaleCue, forgetScaleCue } from '../store/scaleCuePrefs';
import { docStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { wallEditStore } from '../wallEdit/useWallEditStore';
import { createDefaultWall } from '../doc/defaultRoom';
import { bootPlanner } from './boot';
import { safeLocalStorage } from './platform';
import { createWallManager, type WallManager } from './walls';

export interface SessionState {
  readonly phase: 'loading' | 'ready';
  /** A problem to show in the banner, or null. */
  readonly notice: string | null;
  /** The doc object last written to storage. The doc on screen is saved when it is this one. */
  readonly savedDoc: WallDoc | null;
  readonly saveFailed: boolean;
}

export const sessionStore = createStore<SessionState>()(() => ({
  phase: 'loading',
  notice: null,
  savedDoc: null,
  saveFailed: false,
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

let started: Promise<void> | null = null;
let manager: WallManager | null = null;

/** The saved walls behind the File menu. There once the session is ready. */
export function walls(): WallManager {
  if (manager === null) throw new Error('The session has not started');
  return manager;
}

/** Starts the session the first time it is called; later calls return the same promise. */
export function startSession(): Promise<void> {
  started ??= (async () => {
    const { repo, notice } = openRepository();
    const boot = await bootPlanner(repo, docStore, {
      // A first wall is the example room, not a blank rectangle.
      createDoc: createDefaultWall,
      onSaved: (doc) => sessionStore.setState({ savedDoc: doc, saveFailed: false }),
      onSaveError: (e) => {
        console.error('Saving the wall failed', e);
        sessionStore.setState((s) => ({ saveFailed: true, notice: s.notice ?? SAVE_FAILED }));
      },
    });
    // A wall made just now is the example room: walk the user through making it theirs, then choosing frames.
    if (boot.source === 'created') wallEditStore.getState().startOnboarding();

    const storage = safeLocalStorage();
    // The scale cue is a per-wall preference kept beside the walls, not in them.
    bindScaleCue(docStore, uiStore, storage);
    manager = createWallManager({
      repo,
      store: docStore,
      flush: boot.flush,
      onOpened: (doc, how) => {
        // What was selected, entered or mid-drag belonged to the other wall.
        cancelGesture();
        uiStore.getState().reset();
        sessionStore.setState({ savedDoc: doc, saveFailed: false });
        if (how === 'new') wallEditStore.getState().startOnboarding();
        else wallEditStore.getState().close();
      },
      onRemoved: (id) => forgetScaleCue(storage, id),
    });
    sessionStore.setState((s) => ({ phase: 'ready', notice: notice ?? boot.error ?? s.notice }));

    // Don't leave the last half second of edits waiting on the debounce when the tab goes away.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void boot.flush();
    });
  })();
  return started;
}
