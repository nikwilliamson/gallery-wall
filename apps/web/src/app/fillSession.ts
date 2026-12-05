/**
 * The app's one fill session: Fill the wall against the app's stores, with the engine in the
 * layout worker (sharing its latest-wins slot with arrange runs) and the catalogues (frames, and
 * wall objects for real mirrors and objects) loaded on first use. Tests build their own session with a fake engine (`createFillSession`).
 * A wall with no answers yet opens the fill wizard (`openFillSetup`) instead of filling.
 */
import { loadCatalog } from '../doc/catalog';
import { loadWallObjects } from '../doc/wallObjects';
import { gestureInFlight } from '../interaction/gesture';
import { createFillSession, type FillSession } from '../store/fillSession';
import { uiStore } from '../store/useUiStore';
import { docStore } from '../store/useDocStore';
import { errorMessage } from '../worker/handleRequest';
import { runFill } from '../worker/layoutClient';
import type { FillJob, FillOutcome } from '../worker/protocol';
import { openFillSetup } from './FillSetupDialog';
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
  loadWallObjects,
  storage: safeLocalStorage(),
  // Called, not passed, so the cycle with the dialog (which runs this session) never reads it early.
  askAnswers: (scope) => openFillSetup(scope),
  gestureInFlight,
});
