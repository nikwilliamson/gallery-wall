import { rect, sx } from '@salon/geometry';
import { distribute, type AreasResult, type LayoutFn, type LayoutResult } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { handleRequest, type AreasFn } from './handleRequest';
import { JobTracker } from './jobTracker';
import { isAreasDone, isSuperseded, type AreasJob, type LayoutJob, type LayoutRequest } from './protocol';

const job = (seed: number): LayoutJob => ({
  items: [{ id: 'a', w: sx(160), h: sx(160) }],
  obstacles: [],
  zone: rect(0, 0, 1600, 1600),
  opts: { mode: 'grid', gap: sx(32), seed },
});

const success = (x: number): LayoutResult => ({
  ok: true,
  placements: [{ id: 'a', x: sx(x), y: sx(0) }],
  warnings: [],
});

function setup() {
  const posted: LayoutRequest[] = [];
  const tracker = new JobTracker((request) => posted.push(request));
  return { posted, tracker };
}

describe('JobTracker', () => {
  it('posts requests with incrementing job ids and the job payload', () => {
    const { posted, tracker } = setup();
    void tracker.runKept(job(1));
    void tracker.runKept(job(2));
    expect(posted.map((r) => r.jobId)).toEqual([1, 2]);
    expect(posted[1]).toEqual({ jobId: 2, ...job(2) });
  });

  it('routes each response to the matching promise, whatever order they arrive in', async () => {
    const { tracker } = setup();
    const first = tracker.runKept(job(1));
    const second = tracker.runKept(job(2));
    expect(tracker.handleResponse({ jobId: 2, ok: true, result: success(20), ms: 2 })).toBe(true);
    expect(tracker.handleResponse({ jobId: 1, ok: true, result: success(10), ms: 1 })).toBe(true);
    expect(await first).toEqual({ jobId: 1, ok: true, result: success(10), ms: 1 });
    expect(await second).toEqual({ jobId: 2, ok: true, result: success(20), ms: 2 });
    expect(tracker.pendingCount).toBe(0);
  });

  it('supersedes the previous latest-wins job and drops its late response', async () => {
    const { tracker } = setup();
    const stale = tracker.runLatest(job(1));
    const fresh = tracker.runLatest(job(2));

    // Settled before the worker has answered anything.
    const staleOutcome = await stale;
    expect(staleOutcome).toEqual({ jobId: 1, superseded: true });
    expect(isSuperseded(staleOutcome)).toBe(true);

    expect(tracker.handleResponse({ jobId: 1, ok: true, result: success(10), ms: 1 })).toBe(false);
    expect(tracker.handleResponse({ jobId: 2, ok: true, result: success(20), ms: 2 })).toBe(true);
    const freshOutcome = await fresh;
    expect(isSuperseded(freshOutcome)).toBe(false);
    expect(freshOutcome).toEqual({ jobId: 2, ok: true, result: success(20), ms: 2 });
  });

  it('does not supersede a latest-wins job that already finished', async () => {
    const { tracker } = setup();
    const first = tracker.runLatest(job(1));
    tracker.handleResponse({ jobId: 1, ok: true, result: success(10), ms: 1 });
    const second = tracker.runLatest(job(2));
    tracker.handleResponse({ jobId: 2, ok: true, result: success(20), ms: 1 });
    expect(await first).toMatchObject({ jobId: 1, ok: true });
    expect(await second).toMatchObject({ jobId: 2, ok: true });
  });

  it('never supersedes kept jobs', async () => {
    const { tracker } = setup();
    const kept = [tracker.runKept(job(1)), tracker.runKept(job(2))];
    const latest = tracker.runLatest(job(3));
    for (const jobId of [1, 2, 3]) tracker.handleResponse({ jobId, ok: true, result: success(jobId), ms: 0 });
    expect((await Promise.all(kept)).map((r) => r.jobId)).toEqual([1, 2]);
    expect(await latest).toMatchObject({ jobId: 3, ok: true });
  });

  it('reports an engine error as an ok:false outcome on the right promise', async () => {
    const { tracker } = setup();
    const failing = tracker.runKept(job(1));
    const fine = tracker.runKept(job(2));
    tracker.handleResponse({ jobId: 1, ok: false, error: 'engine failed' });
    tracker.handleResponse({ jobId: 2, ok: true, result: success(0), ms: 0 });
    expect(await failing).toEqual({ jobId: 1, ok: false, error: 'engine failed' });
    expect(await fine).toMatchObject({ jobId: 2, ok: true });
  });

  it('ignores responses for unknown jobs and duplicates', async () => {
    const { tracker } = setup();
    const p = tracker.runKept(job(1));
    expect(tracker.handleResponse({ jobId: 99, ok: false, error: 'x' })).toBe(false);
    expect(tracker.handleResponse({ jobId: 1, ok: false, error: 'first' })).toBe(true);
    expect(tracker.handleResponse({ jobId: 1, ok: false, error: 'second' })).toBe(false);
    expect(await p).toEqual({ jobId: 1, ok: false, error: 'first' });
  });

  it('turns a failing postMessage into an error outcome', async () => {
    const tracker = new JobTracker(() => {
      throw new Error('could not be cloned');
    });
    expect(await tracker.runLatest(job(1))).toEqual({ jobId: 1, ok: false, error: 'could not be cloned' });
    expect(tracker.pendingCount).toBe(0);
  });

  it('failAll settles everything pending with the error', async () => {
    const { tracker } = setup();
    const a = tracker.runKept(job(1));
    const b = tracker.runLatest(job(2));
    tracker.failAll('worker crashed');
    expect(await a).toEqual({ jobId: 1, ok: false, error: 'worker crashed' });
    expect(await b).toEqual({ jobId: 2, ok: false, error: 'worker crashed' });
  });
});

describe('handleRequest', () => {
  const request: LayoutRequest = { jobId: 7, ...job(1) };

  it('returns the engine result with the elapsed time', () => {
    const ticks = [100, 103.5];
    const engine: LayoutFn = () => success(5);
    const response = handleRequest(request, engine, () => ticks.shift() ?? 0);
    expect(response).toEqual({ jobId: 7, ok: true, result: success(5), ms: 3.5 });
  });

  it('passes the request through to the engine', () => {
    const seen: unknown[] = [];
    const engine: LayoutFn = (...args) => {
      seen.push(args);
      return success(0);
    };
    handleRequest(request, engine);
    expect(seen).toEqual([[request.items, request.obstacles, request.zone, request.opts]]);
  });

  it('catches an engine exception into an error response', () => {
    const engine: LayoutFn = () => {
      throw new Error('the engine threw');
    };
    expect(handleRequest(request, engine)).toEqual({
      jobId: 7,
      ok: false,
      error: 'the engine threw',
    });
  });

  it('stringifies non-Error throws', () => {
    const engine: LayoutFn = () => {
      throw 'boom';
    };
    expect(handleRequest(request, engine)).toMatchObject({ ok: false, error: 'boom' });
  });
});

describe('areas jobs', () => {
  const areasJob = (seed: number): AreasJob => ({
    items: [{ id: 'a', w: sx(160), h: sx(160) }],
    obstacles: [],
    areas: [
      { id: 'left', rect: rect(0, 0, 800, 1600), seed },
      { id: 'right', rect: rect(800, 0, 800, 1600) },
    ],
    opts: { mode: 'salon', gap: sx(32), seed },
  });
  const areasSuccess: AreasResult = {
    ok: true,
    placements: [{ id: 'a', x: sx(0), y: sx(0) }],
    assignment: { a: 'left' },
    areas: [
      { id: 'left', itemIds: ['a'], warnings: [] },
      { id: 'right', itemIds: [], warnings: [] },
    ],
  };

  it('posts the job with its areas and no zone, and keeps latest-wins', async () => {
    const { posted, tracker } = setup();
    const stale = tracker.runLatest(areasJob(1));
    const fresh = tracker.runLatest(areasJob(2));
    expect(posted[1]).toEqual({ jobId: 2, ...areasJob(2) });
    expect('zone' in (posted[1] ?? {})).toBe(false);
    expect(await stale).toEqual({ jobId: 1, superseded: true });
    expect(tracker.handleResponse({ jobId: 1, ok: true, areas: areasSuccess, ms: 1 })).toBe(false);
    expect(tracker.handleResponse({ jobId: 2, ok: true, areas: areasSuccess, ms: 2 })).toBe(true);
    expect(await fresh).toEqual({ jobId: 2, ok: true, areas: areasSuccess, ms: 2 });
  });

  it('a zone job after an areas job supersedes it, and the other way round', async () => {
    const { tracker } = setup();
    const first = tracker.runLatest(areasJob(1));
    void tracker.runLatest(job(1));
    expect(await first).toEqual({ jobId: 1, superseded: true });
    const second = tracker.runLatest(job(2));
    void tracker.runLatest(areasJob(3));
    expect(await second).toEqual({ jobId: 3, superseded: true });
  });

  it('handleRequest sends an areas job to the areas engine, and a zone job to the zone engine', () => {
    const seen: unknown[] = [];
    const areasEngine: AreasFn = (...args) => {
      seen.push(args);
      return areasSuccess;
    };
    const request: LayoutRequest = { jobId: 3, ...areasJob(4) };
    const response = handleRequest(request, () => success(0), () => 10, areasEngine);
    expect(response).toEqual({ jobId: 3, ok: true, areas: areasSuccess, ms: 0 });
    expect(seen).toEqual([[request.items, request.obstacles, request.areas, request.opts]]);
    if (!isAreasDone(response)) throw new Error('expected an areas answer');
    const zone = handleRequest({ jobId: 4, ...job(1) }, () => success(1), () => 10, areasEngine);
    expect(isAreasDone(zone)).toBe(false);
    expect(zone).toMatchObject({ ok: true, result: success(1) });
    expect(seen).toHaveLength(1);
  });

  it('runs the real multi-area engine by default', () => {
    const response = handleRequest({ jobId: 5, ...areasJob(0) }, distribute);
    if (!isAreasDone(response)) throw new Error('expected an areas answer');
    expect(response.areas.ok).toBe(true);
  });

  it('turns an areas-engine exception into an error response', () => {
    const throwing: AreasFn = () => {
      throw new RangeError('distributeAreas needs at least one area');
    };
    expect(handleRequest({ jobId: 6, ...areasJob(0) }, () => success(0), () => 0, throwing)).toEqual({ jobId: 6, ok: false, error: 'distributeAreas needs at least one area' });
    expect(isAreasDone({ jobId: 6, ok: false, error: 'x' })).toBe(false);
  });
});
