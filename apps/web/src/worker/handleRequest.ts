import { sx } from '@salon/geometry';
import { applyTilt, distributeAreas, fill, type AreasResult, type FillRequest, type FillResult, type LayoutAreaSpec, type LayoutFn, type LayoutItem, type LayoutOptions, type LayoutResult, type Obstacle } from '@salon/layout';
import type { AnyRequest, AnyResponse, FillJob, FillResponse, LayoutRequest, WorkerResponse, ZoneJob } from './protocol';

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The multi-area engine: `distributeAreas`, or a stand-in in tests. */
export type AreasFn = (items: readonly LayoutItem[], obstacles: readonly Obstacle[], areas: readonly LayoutAreaSpec[], opts: LayoutOptions) => AreasResult;

/** The fill engine: `fill`, or a stand-in in tests. */
export type FillFn = (req: FillRequest) => FillResult;

/**
 * A climbing zone job (one with `tilt`): the engine's layout in the flattened frame, lifted back
 * onto the stairs by `applyTilt`. A layout the lift can't repair is skipped for the next seed in
 * the pool, up to the pool's size (a result with no `variants`, such as Row, is tried once); the
 * first that lifts is returned with its own `variants.index`, so Shuffle carries on from it. "Layout
 * N of M" keeps the engine's count as M. An engine failure is returned as it is; when every seed
 * fails the lift the answer is a `'stairs'` failure.
 */
function climb(job: ZoneJob & { readonly tilt: NonNullable<ZoneJob['tilt']> }, engine: LayoutFn): LayoutResult {
  const { items, obstacles, zone, opts, tilt } = job;
  let tries = 1;
  for (let k = 0; k < tries; k++) {
    const result = engine(items, obstacles, zone, { ...opts, seed: opts.seed + k });
    if (!result.ok) return result;
    if (k === 0 && result.variants !== undefined) tries = Math.max(1, result.variants.count);
    const placements = applyTilt(items, result.placements, tilt);
    if (placements !== null) return { ...result, placements };
  }
  return {
    ok: false,
    reason: 'stairs',
    overflowW: sx(0),
    overflowH: sx(0),
    // Empty, as `LayoutFailure` says for 'stairs': every piece was placed; the lift is what failed.
    unplaced: [],
    suggestion: { gapThatFits: null, zoneGrowth: null },
  };
}

/**
 * Runs one request against the engine: `fillEngine` (`fill`) for a job that carries `fill`,
 * `areasEngine` (`distributeAreas`) for one that carries `areas`, else `engine` (`distribute`)
 * for a zone job (lifted onto the stairs when it carries `tilt`, see `climb`). Never throws: an engine exception (a malformed fill request included)
 * becomes an error response. An arrange request is answered with a `WorkerResponse`, a fill
 * request with a `FillResponse`.
 */
export function handleRequest(req: LayoutRequest, engine: LayoutFn, now?: () => number, areasEngine?: AreasFn, fillEngine?: FillFn): WorkerResponse;
export function handleRequest(req: FillJob & { readonly jobId: number }, engine: LayoutFn, now?: () => number, areasEngine?: AreasFn, fillEngine?: FillFn): FillResponse;
export function handleRequest(req: AnyRequest, engine: LayoutFn, now?: () => number, areasEngine?: AreasFn, fillEngine?: FillFn): AnyResponse;
export function handleRequest(
  req: AnyRequest,
  engine: LayoutFn,
  now: () => number = () => performance.now(),
  areasEngine: AreasFn = distributeAreas,
  fillEngine: FillFn = fill,
): AnyResponse {
  const start = now();
  try {
    if (req.fill !== undefined) {
      const result = fillEngine(req.fill);
      return { jobId: req.jobId, ok: true, fill: result, ms: now() - start };
    }
    if (req.areas !== undefined) {
      const areas = areasEngine(req.items, req.obstacles, req.areas, req.opts);
      return { jobId: req.jobId, ok: true, areas, ms: now() - start };
    }
    const result = req.tilt === undefined ? engine(req.items, req.obstacles, req.zone, req.opts) : climb({ ...req, tilt: req.tilt }, engine);
    return { jobId: req.jobId, ok: true, result, ms: now() - start };
  } catch (e) {
    return { jobId: req.jobId, ok: false, error: errorMessage(e) };
  }
}
