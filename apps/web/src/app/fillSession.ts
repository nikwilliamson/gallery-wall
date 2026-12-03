/**
 * The app's one fill session: Fill the wall against the app's stores, with the engine in the
 * layout worker (sharing its latest-wins slot with arrange runs) and the catalogue loaded on
 * first use. Tests build their own session with a fake engine (`createFillSession`).
 *
 * Nothing in the interface calls this yet: the setup step and its controls arrive with the
 * next task, which also replaces `askAnswers` with opening the setup step.
 */
import { loadCatalog } from '../doc/catalog';
import { FILL_NEEDS_ANSWERS } from '../doc/fillMessages';
import { gestureInFlight } from '../interaction/gesture';
import { createFillSession, type FillSession } from '../store/fillSession';
import { uiStore } from '../store/useUiStore';
import { docStore } from '../store/useDocStore';
import { errorMessage } from '../worker/handleRequest';
import { runFill } from '../worker/layoutClient';
import type { FillJob, FillOutcome } from '../worker/protocol';
import { safeLocalStorage } from './platform';

/** Creating the worker can throw (a strict CSP, say); that is shown like any other engine error. */
function runInWorker(job: FillJob): Promise<FillOutcome> {
  try {
    return runFill(job);
  } catch (e) {
    return Promise.resolve({ jobId: -1, ok: false, error: errorMessage(e) });
  }
}

export const fillSession: FillSession = createFillSession({
  doc: docStore,
  ui: uiStore,
  runFill: runInWorker,
  loadCatalog,
  storage: safeLocalStorage(),
  askAnswers: () => uiStore.getState().setNotice(FILL_NEEDS_ANSWERS),
  gestureInFlight,
});
