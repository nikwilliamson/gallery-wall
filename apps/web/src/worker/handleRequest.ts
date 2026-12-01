import type { LayoutFn } from '@salon/layout';
import type { LayoutRequest, LayoutResponse } from './protocol';

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Runs one request against the engine. Never throws: an engine exception becomes an error response. */
export function handleRequest(
  req: LayoutRequest,
  engine: LayoutFn,
  now: () => number = () => performance.now(),
): LayoutResponse {
  const start = now();
  try {
    const result = engine(req.items, req.obstacles, req.zone, req.opts);
    return { jobId: req.jobId, ok: true, result, ms: now() - start };
  } catch (e) {
    return { jobId: req.jobId, ok: false, error: errorMessage(e) };
  }
}
