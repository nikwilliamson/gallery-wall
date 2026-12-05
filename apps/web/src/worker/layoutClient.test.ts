import { rect, sx } from '@salon/geometry';
import { distribute, type AreasResult, type FillRequest, type FillResult, type LayoutFn, type LayoutOptions, type LayoutResult, type TiltSpec } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { handleRequest, type AreasFn } from './handleRequest';
import { JobTracker } from './jobTracker';
import { isAreasDone, isFillDone, isSuperseded, type AnyRequest, type AreasJob, type FillJob, type LayoutJob, type LayoutRequest } from './protocol';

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
  const posted: AnyRequest[] = [];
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

describe('handleRequest on a climbing job', () => {
  // A flat lift of 10" across the wall; a 4" ceiling void at y 150" means a piece placed above 130" can't be lifted.
  const tilt: TiltSpec = {
    profile: [[0, 160], [1600, 160]],
    obstacles: [{ id: 'ceiling', rect: rect(0, 2400, 1600, 64), clearance: sx(0), role: 'void' }],
    zone: rect(0, 0, 1600, 2400),
    gap: sx(32),
    quantum: sx(2),
  };
  const climbing = (mode: LayoutOptions['mode'], seed: number): LayoutRequest => ({
    jobId: 9,
    items: [{ id: 'a', w: sx(160), h: sx(160) }],
    obstacles: [],
    zone: rect(0, 0, 1600, 1600),
    opts: { mode, gap: sx(32), seed },
    tilt,
  });
  /** A stub engine: at seed s it places 'a' at y = ys[s mod n], with Salon's variants unless `row`. */
  const stub = (ys: readonly number[], variants = true) => {
    const seeds: number[] = [];
    const engine: LayoutFn = (_items, _obstacles, _zone, opts) => {
      seeds.push(opts.seed);
      const index = opts.seed % ys.length;
      return { ok: true, placements: [{ id: 'a', x: sx(0), y: sx(ys[index] ?? 0) }], warnings: [], ...(variants ? { variants: { index, count: ys.length } } : {}) };
    };
    return { engine, seeds };
  };

  it('skips a seed whose lift fails and returns the next one that passes, lifted, with its variant index', () => {
    // Seed 0 at 2200 lifts to 2360: its top (2520) is past the zone. Seed 1 at 400 lifts to 560.
    const { engine, seeds } = stub([2200, 400, 400]);
    const response = handleRequest(climbing('salon', 0), engine);
    expect(seeds).toEqual([0, 1]);
    expect(response).toMatchObject({ ok: true, result: { ok: true, placements: [{ id: 'a', x: 0, y: 560 }], variants: { index: 1, count: 3 } } });
  });

  it('answers a stairs failure when no seed survives the lift', () => {
    const { engine, seeds } = stub([2200, 2300, 2250]);
    const response = handleRequest(climbing('salon', 1), engine);
    expect(seeds).toEqual([1, 2, 3]);
    expect(response).toMatchObject({
      ok: true,
      result: { ok: false, reason: 'stairs', overflowW: 0, overflowH: 0, unplaced: [], suggestion: { gapThatFits: null, zoneGrowth: null } },
    });
  });

  it('tries a result with no variants once', () => {
    const { engine, seeds } = stub([2200], false);
    const response = handleRequest(climbing('row', 0), engine);
    expect(seeds).toEqual([0]);
    expect(response).toMatchObject({ ok: true, result: { ok: false, reason: 'stairs' } });
  });

  it('returns an engine failure as it is', () => {
    const failure: LayoutResult = { ok: false, reason: 'overflow', overflowW: sx(16), overflowH: sx(0), unplaced: ['a'], suggestion: { gapThatFits: null, zoneGrowth: null } };
    expect(handleRequest(climbing('salon', 0), () => failure)).toMatchObject({ ok: true, result: failure });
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

describe('fill jobs', () => {
  const fillRequest = (w: number): FillRequest => ({
    spaces: [{ id: 'wall', rect: rect(0, 0, 1600, 1600) }],
    obstacles: [],
    mustUse: [],
    menu: [{ id: `${w}x${w}`, w: sx(w), h: sx(w), offers: 1, priceCents: 1000, turnable: false }],
    options: { style: 'mosaic', sizePreference: 'medium', gap: sx(32), anchorY: sx(928), seed: 0, budgetCents: null, maxAdditions: 10 },
  });
  const fillJob = (w = 160): FillJob => ({ fill: fillRequest(w) });
  const noSpace: FillResult = { ok: false, reason: 'no-space' };

  it('an arrange run started meanwhile supersedes the fill, and the fill one', async () => {
    const { posted, tracker } = setup();
    const filling = tracker.runLatest(fillJob());
    const arranging = tracker.runLatest(job(1));
    expect(await filling).toEqual({ jobId: 1, superseded: true });
    expect(posted[0]).toEqual({ jobId: 1, ...fillJob() });
    const refill = tracker.runLatest(fillJob());
    expect(await arranging).toEqual({ jobId: 2, superseded: true });
    // The late answers of both are dropped; the newest is delivered.
    expect(tracker.handleResponse({ jobId: 1, ok: true, fill: noSpace, ms: 1 })).toBe(false);
    expect(tracker.handleResponse({ jobId: 2, ok: true, result: success(0), ms: 1 })).toBe(false);
    expect(tracker.handleResponse({ jobId: 3, ok: true, fill: noSpace, ms: 1 })).toBe(true);
    const outcome = await refill;
    if (isSuperseded(outcome) || !isFillDone(outcome)) throw new Error('expected a fill answer');
    expect(outcome.fill).toEqual(noSpace);
  });

  it('handleRequest sends a fill job to the fill engine, and answers a throw with an error, never a crash', () => {
    const seen: FillRequest[] = [];
    const response = handleRequest({ jobId: 8, ...fillJob() }, () => success(0), () => 5, undefined, (req) => {
      seen.push(req);
      return noSpace;
    });
    expect(response).toEqual({ jobId: 8, ok: true, fill: noSpace, ms: 0 });
    expect(seen).toEqual([fillRequest(160)]);
    expect(isAreasDone(response)).toBe(false);
    // The real engine by default: a malformed request (a size that is not positive) throws inside it.
    expect(handleRequest({ jobId: 9, ...fillJob(0) }, distribute)).toEqual({ jobId: 9, ok: false, error: 'menu size 0x0: size must be positive, got 0x0' });
    const real = handleRequest({ jobId: 10, ...fillJob() }, distribute);
    expect(isFillDone(real) && real.fill.ok).toBe(true);
  });
});
