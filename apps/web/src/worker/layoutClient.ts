import { JobTracker } from './jobTracker';
import type { AnyResponse, FillJob, FillOutcome, LayoutJob, LayoutOutcome, LayoutResponse, ZoneJob, ZoneOutcome } from './protocol';

/**
 * The main thread's handle on the layout worker. The worker is created on first use.
 * Promises never reject; see `JobTracker` for what they settle with.
 */
let tracker: JobTracker | null = null;

function getTracker(): JobTracker {
  if (tracker !== null) return tracker;
  const worker = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' });
  const created = new JobTracker((request) => worker.postMessage(request));
  worker.addEventListener('message', (event: MessageEvent<AnyResponse>) => {
    created.handleResponse(event.data);
  });
  worker.addEventListener('error', (event) => {
    created.failAll(`Layout worker failed: ${event.message || 'unknown error'}`);
  });
  tracker = created;
  return created;
}

/**
 * Runs one layout, latest-wins. If another `runLayout` call starts before this one finishes,
 * this promise resolves at once to `{ superseded: true }` and its result is discarded.
 */
export function runLayout(job: ZoneJob): Promise<ZoneOutcome>;
export function runLayout(job: LayoutJob): Promise<LayoutOutcome>;
export function runLayout(job: LayoutJob): Promise<LayoutOutcome> {
  return getTracker().runLatest(job);
}

/**
 * Runs one fill, latest-wins in the same slot as `runLayout`: a fill started while an arrange
 * is out supersedes the arrange, and an arrange started while a fill is out supersedes the fill.
 */
export function runFill(job: FillJob): Promise<FillOutcome> {
  return getTracker().runLatest(job);
}

/** Runs every job and resolves with all responses, in request order. Nothing here is superseded. */
export function runLayoutMany(jobs: readonly ZoneJob[]): Promise<LayoutResponse[]> {
  const t = getTracker();
  return Promise.all(jobs.map((job) => t.runKept(job)));
}
