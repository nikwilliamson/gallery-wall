import type { Rect } from '@salon/geometry';
import type { LayoutItem, LayoutOptions, LayoutResult, Obstacle } from '@salon/layout';

/** The engine arguments for one run. Everything here is plain data and survives structured clone. */
export interface LayoutJob {
  readonly items: readonly LayoutItem[];
  readonly obstacles: readonly Obstacle[];
  readonly zone: Rect;
  readonly opts: LayoutOptions;
}

/** Main thread -> worker. */
export interface LayoutRequest extends LayoutJob {
  readonly jobId: number;
}

export interface LayoutDone {
  readonly jobId: number;
  readonly ok: true;
  readonly result: LayoutResult;
  /** Engine time inside the worker, in milliseconds. */
  readonly ms: number;
}

/** The engine threw, or the worker itself failed. A fit failure is NOT this: it is a `LayoutDone` whose result is not ok. */
export interface LayoutError {
  readonly jobId: number;
  readonly ok: false;
  readonly error: string;
}

/** Worker -> main thread. */
export type LayoutResponse = LayoutDone | LayoutError;

/** What a latest-wins job resolves to when a newer one replaced it. Never crosses the worker boundary. */
export interface Superseded {
  readonly jobId: number;
  readonly superseded: true;
}

export type LayoutOutcome = LayoutResponse | Superseded;

export function isSuperseded(outcome: LayoutOutcome): outcome is Superseded {
  return 'superseded' in outcome;
}
