import { errorMessage } from './handleRequest';
import type { AnyJob, AnyOutcome, AnyRequest, AnyResponse, AreasJob, AreasResponse, FillJob, FillOutcome, LayoutJob, LayoutOutcome, LayoutResponse, WorkerResponse, ZoneJob } from './protocol';

type Post = (request: AnyRequest) => void;

/**
 * Job bookkeeping for the layout worker, with no Worker in sight so it can be unit tested.
 *
 * Promises returned here never reject. Each settles with exactly one of:
 *   - the worker's response (`ok: true` with a LayoutResult, or `ok: false` with an error message);
 *   - `{ superseded: true }`, for a latest-wins job that a newer latest-wins job replaced.
 *
 * Superseding settles the old promise immediately, without waiting for the worker, and the old
 * job's response is dropped when it eventually arrives. Kept jobs (`runKept`) are never superseded.
 * Arrange and fill jobs share the one latest-wins slot: a fill supersedes an arrange in flight,
 * and an arrange a fill.
 */
export class JobTracker {
  private nextId = 1;
  private latestId: number | null = null;
  private readonly pending = new Map<number, (outcome: AnyOutcome) => void>();

  constructor(private readonly post: Post) {}

  get pendingCount(): number {
    return this.pending.size;
  }

  /** Latest-wins: starting a new one supersedes the previous one if it is still pending. */
  runLatest(job: FillJob): Promise<FillOutcome>;
  runLatest(job: LayoutJob): Promise<LayoutOutcome>;
  runLatest(job: AnyJob): Promise<AnyOutcome> {
    const previous = this.latestId;
    if (previous !== null) this.settle(previous, { jobId: previous, superseded: true });
    const jobId = this.nextId++;
    this.latestId = jobId;
    return this.start(jobId, job);
  }

  /** Every result is delivered; used by the contact sheet. */
  runKept(job: ZoneJob): Promise<LayoutResponse>;
  runKept(job: AreasJob): Promise<AreasResponse>;
  runKept(job: LayoutJob): Promise<WorkerResponse>;
  runKept(job: LayoutJob): Promise<WorkerResponse> {
    // Only `runLatest` produces a superseded outcome, so a kept job always settles with a response.
    return this.start(this.nextId++, job) as Promise<WorkerResponse>;
  }

  /** Routes a worker response to its promise. Returns false when the job is unknown or superseded. */
  handleResponse(response: AnyResponse): boolean {
    return this.settle(response.jobId, response);
  }

  /** Settles every pending job with an error, e.g. when the worker itself crashed. */
  failAll(error: string): void {
    for (const jobId of [...this.pending.keys()]) this.settle(jobId, { jobId, ok: false, error });
  }

  private start(jobId: number, job: AnyJob): Promise<AnyOutcome> {
    return new Promise((resolve) => {
      this.pending.set(jobId, resolve);
      try {
        this.post({ jobId, ...job });
      } catch (e) {
        this.settle(jobId, { jobId, ok: false, error: errorMessage(e) });
      }
    });
  }

  private settle(jobId: number, outcome: AnyOutcome): boolean {
    const resolve = this.pending.get(jobId);
    if (resolve === undefined) return false;
    this.pending.delete(jobId);
    if (this.latestId === jobId) this.latestId = null;
    resolve(outcome);
    return true;
  }
}
