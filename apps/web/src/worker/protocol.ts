import type { Rect } from '@salon/geometry';
import type { AreasResult, LayoutAreaSpec, LayoutItem, LayoutOptions, LayoutResult, Obstacle } from '@salon/layout';

/**
 * The engine arguments for one run. Everything here is plain data and survives structured clone.
 * Two shapes: a ZONE job arranges the items in one zone with `distribute` (this is the shape the
 * #/debug page sends); an AREAS job arranges them over several layout areas with `distributeAreas`.
 * `areas` is what tells them apart.
 */
export interface ZoneJob {
  readonly items: readonly LayoutItem[];
  readonly obstacles: readonly Obstacle[];
  readonly zone: Rect;
  readonly opts: LayoutOptions;
  readonly areas?: undefined;
}

export interface AreasJob {
  readonly items: readonly LayoutItem[];
  readonly obstacles: readonly Obstacle[];
  readonly areas: readonly LayoutAreaSpec[];
  readonly opts: LayoutOptions;
  readonly zone?: undefined;
}

export type LayoutJob = ZoneJob | AreasJob;

/** Main thread -> worker. */
export type LayoutRequest = LayoutJob & { readonly jobId: number };

/** A zone job's answer. */
export interface LayoutDone {
  readonly jobId: number;
  readonly ok: true;
  readonly result: LayoutResult;
  /** Engine time inside the worker, in milliseconds. */
  readonly ms: number;
}

/** An areas job's answer: `areas` holds the engine's `AreasResult` (a fit failure is one whose `ok` is false). */
export interface AreasDone {
  readonly jobId: number;
  readonly ok: true;
  readonly areas: AreasResult;
  readonly ms: number;
}

/** The engine threw, or the worker itself failed. A fit failure is NOT this: it is a done response whose result is not ok. */
export interface LayoutError {
  readonly jobId: number;
  readonly ok: false;
  readonly error: string;
}

/** Worker -> main thread, for a zone job. */
export type LayoutResponse = LayoutDone | LayoutError;

/** Worker -> main thread, for an areas job. */
export type AreasResponse = AreasDone | LayoutError;

/** Anything the worker sends. */
export type WorkerResponse = LayoutResponse | AreasResponse;

/** What a latest-wins job resolves to when a newer one replaced it. Never crosses the worker boundary. */
export interface Superseded {
  readonly jobId: number;
  readonly superseded: true;
}

/** What a latest-wins zone job resolves to. */
export type ZoneOutcome = LayoutResponse | Superseded;

export type LayoutOutcome = WorkerResponse | Superseded;

export function isSuperseded(outcome: LayoutOutcome): outcome is Superseded {
  return 'superseded' in outcome;
}

/** The response is an areas job's answer. */
export function isAreasDone(response: WorkerResponse): response is AreasDone {
  return response.ok && 'areas' in response;
}
