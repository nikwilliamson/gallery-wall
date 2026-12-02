/**
 * The app's one layout session: auto-distribute against the app's stores, with the engine
 * in the layout worker so a run never blocks the canvas (LAYOUT-13). Tests build their own
 * session with a fake engine (`createLayoutSession`).
 */
import { gestureInFlight } from '../interaction/gesture';
import { createLayoutSession, type LayoutSession } from '../store/layoutSession';
import { docStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { errorMessage } from '../worker/handleRequest';
import { runLayout } from '../worker/layoutClient';
import type { LayoutJob, LayoutOutcome } from '../worker/protocol';

/** Creating the worker can throw (a strict CSP, say); that is shown like any other engine error. */
function runInWorker(job: LayoutJob): Promise<LayoutOutcome> {
  try {
    return runLayout(job);
  } catch (e) {
    return Promise.resolve({ jobId: -1, ok: false, error: errorMessage(e) });
  }
}

export const layoutSession: LayoutSession = createLayoutSession({ doc: docStore, ui: uiStore, runLayout: runInWorker, gestureInFlight });
