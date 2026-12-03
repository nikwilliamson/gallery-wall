/**
 * The cost of a run over several areas. Each area is one ordinary engine call with its own
 * evaluation caps, plus at most two calls per repair move, so the budget is that of one Salon
 * call per area: salon.timing.test.ts holds 30 frames in one Salon call under 5 s on any
 * runner (100 ms on a developer machine), and a failure under 20 s, so three areas get three
 * times that. These are sanity bounds against a runaway, as there. The measured numbers are
 * printed.
 */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { clearSalonPoolCache, defaultRoomAreas, distributeAreas, salonThirty, type AreasResult, type LayoutAreaSpec, type Obstacle } from '../src';

declare const performance: { now(): number };
declare const console: { log(...args: unknown[]): void };

const IN = 16;
const RUNS = 20;
/** salon.timing.test.ts: one 30-frame Salon call, median, on a slow shared runner under coverage. */
const ONE_SALON_CALL_MS = 5000;
/** salon.timing.test.ts: one Salon call that fails (60 frames that do not fit), on the same runner. */
const ONE_SALON_FAILURE_MS = 20000;

const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

function time(fn: () => AreasResult, runs = RUNS): { times: number[]; result: AreasResult } {
  let result = fn(); // warm-up, so the JIT is not what gets timed
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    clearSalonPoolCache(); // each run repeats one request: without this every run after the first would be a memo hit
    const t0 = performance.now();
    result = fn();
    times.push(performance.now() - t0);
  }
  return { times, result };
}

const opts = { mode: 'salon' as const, gap: sx(2 * IN), anchorY: sx(58 * IN), seed: 0 };

describe('areas timing', () => {
  it('30 mixed frames over three areas: median under three Salon calls', { timeout: 120_000 }, () => {
    // A 27' wall in three 100" x 78" areas; a 48" window with its casing in the middle one.
    const areas: LayoutAreaSpec[] = [5, 115, 225].map((x, i) => ({ id: `area${i}`, rect: rect(x * IN, 12 * IN, 100 * IN, 78 * IN) }));
    const obstacles: Obstacle[] = [{ id: 'window', rect: rect(141.5 * IN, 32.5 * IN, 55 * IN, 55 * IN), clearance: sx(3 * IN) }];
    const { times, result } = time(() => distributeAreas(salonThirty.items, obstacles, areas, opts));
    console.log(`areas, 30 frames over 3 areas: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms over ${RUNS} runs`);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.areas.every((a) => a.itemIds.length > 0)).toBe(true);
    expect(median(times)).toBeLessThan(3 * ONE_SALON_CALL_MS);
  });

  it('30 mixed frames on the default room’s two areas: median under two Salon calls', { timeout: 120_000 }, () => {
    const { obstacles, areas, anchorY } = defaultRoomAreas;
    const { times, result } = time(() => distributeAreas(salonThirty.items, obstacles, areas, { ...opts, anchorY }));
    console.log(`areas, 30 frames, default room: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms over ${RUNS} runs`);
    expect(result.ok).toBe(true);
    expect(median(times)).toBeLessThan(2 * ONE_SALON_CALL_MS);
  });

  it('a run that fails after using its repair moves is still bounded', { timeout: 300_000 }, () => {
    // Far too many frames for the default room: arrange, then every repair move, then the failure report.
    const items = Array.from({ length: 60 }, (_, i) => ({ ...salonThirty.items[i % 30]!, id: `f${i}` }));
    const { obstacles, areas, anchorY } = defaultRoomAreas;
    const { times, result } = time(() => distributeAreas(items, obstacles, areas, { ...opts, anchorY }), 3);
    console.log(`areas, 60 frames that do not fit: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms over 3 runs`);
    expect(result.ok).toBe(false);
    // Two areas and four repair moves: at most 2 + 2 x 4 engine calls, each a failure at worst.
    expect(Math.max(...times)).toBeLessThan(10 * ONE_SALON_FAILURE_MS);
  });
});
