import { distributeAreas, fill, type AreasResult, type FillRequest, type FillResult, type LayoutAreaSpec, type LayoutFn, type LayoutItem, type LayoutOptions, type Obstacle } from '@salon/layout';
import type { AnyRequest, AnyResponse, FillJob, FillResponse, LayoutRequest, WorkerResponse } from './protocol';

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The multi-area engine: `distributeAreas`, or a stand-in in tests. */
export type AreasFn = (items: readonly LayoutItem[], obstacles: readonly Obstacle[], areas: readonly LayoutAreaSpec[], opts: LayoutOptions) => AreasResult;

/** The fill engine: `fill`, or a stand-in in tests. */
export type FillFn = (req: FillRequest) => FillResult;

/**
 * Runs one request against the engine: `fillEngine` (`fill`) for a job that carries `fill`,
 * `areasEngine` (`distributeAreas`) for one that carries `areas`, else `engine` (`distribute`)
 * for a zone job. Never throws: an engine exception (a malformed fill request included)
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
    const result = engine(req.items, req.obstacles, req.zone, req.opts);
    return { jobId: req.jobId, ok: true, result, ms: now() - start };
  } catch (e) {
    return { jobId: req.jobId, ok: false, error: errorMessage(e) };
  }
}
