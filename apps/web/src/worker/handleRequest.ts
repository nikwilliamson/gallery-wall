import { distributeAreas, type AreasResult, type LayoutAreaSpec, type LayoutFn, type LayoutItem, type LayoutOptions, type Obstacle } from '@salon/layout';
import type { LayoutRequest, WorkerResponse } from './protocol';

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The multi-area engine: `distributeAreas`, or a stand-in in tests. */
export type AreasFn = (items: readonly LayoutItem[], obstacles: readonly Obstacle[], areas: readonly LayoutAreaSpec[], opts: LayoutOptions) => AreasResult;

/**
 * Runs one request against the engine: `engine` (`distribute`) for a zone job, `areasEngine`
 * (`distributeAreas`) for a job that carries `areas`. Never throws: an engine exception
 * becomes an error response.
 */
export function handleRequest(
  req: LayoutRequest,
  engine: LayoutFn,
  now: () => number = () => performance.now(),
  areasEngine: AreasFn = distributeAreas,
): WorkerResponse {
  const start = now();
  try {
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
