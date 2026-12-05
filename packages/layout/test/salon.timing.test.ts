/**
 * Salon's time budget (M1.10): under 100 ms for 30 frames on a developer machine. The asserts
 * leave room for a slow, shared CI runner; the measured numbers are printed. The bound on the
 * worst case does not come from the clock but from the evaluation budgets in tuning.ts, which
 * the last tests check by counting.
 */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { clearSalonPoolCache, distribute, salonClear, salonLockedFrame, salonThirty, salonWindow, type LayoutItem, type LayoutResult } from '../src';
import { clearGridCache } from '../src/look/grid';
import { clearMixedCache } from '../src/look/mixed';
import { clearOrganicCache } from '../src/look/organic';
import { pack } from '../src/salon/pack';
import { choosePlan, makeEnv } from '../src/salon/plan';
import { CALL_EVALUATIONS, FALLBACK_EVALUATIONS } from '../src/salon/tuning';
import { makeVariants, variantCount } from '../src/salon/variants';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';
import { IN, median, salonOpts } from './salon.helpers';

declare const performance: { now(): number };
declare const console: { log(...args: unknown[]): void };

const RUNS = 20;

function time(fn: () => LayoutResult, runs = RUNS): { times: number[]; result: LayoutResult } {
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

/** `n` frames cycling through the 30 mixed sizes. */
const frames = (n: number): LayoutItem[] =>
  Array.from({ length: n }, (_, i) => ({ ...salonThirty.items[i % salonThirty.items.length]!, id: `f${i}` }));

describe('salon timing', () => {
  // Wall-clock limits here are loose sanity bounds: CI runs these under coverage on a slow
  // shared runner (about 9x a developer machine). The real budget, 100 ms for 30 frames,
  // is measured in docs/spikes/M1.10-salon.md; the evaluation caps below are the hard bound.
  it('30 frames: median under 5 s on any runner (budget: 100 ms on a developer machine)', { timeout: 300_000 }, () => {
    const { items, obstacles, zone } = salonThirty;
    const { times, result } = time(() => distribute(items, obstacles, zone, salonOpts(0)));
    console.log(`salon, 30 frames: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms over ${RUNS} runs`);
    expect(result.ok).toBe(true);
    expect(median(times)).toBeLessThan(5000);
  });

  it('30 frames beside a staying piece: median under 5 s on any runner (docs/spikes/salon-locked.md)', { timeout: 60_000 }, () => {
    // The locked 30x40 of wall 12 with the 30 timing frames: a beside plan, which also seats every block at three heights.
    const { obstacles, zone } = salonLockedFrame;
    const { times, result } = time(() => distribute(salonThirty.items, obstacles, zone, salonOpts(0)));
    console.log(`salon, 30 frames beside a piece: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms over ${RUNS} runs`);
    expect(choosePlan(makeEnv(obstacles, zone, salonOpts(0)), salonThirty.items).mode).toBe('beside');
    expect(result.ok).toBe(true);
    expect(median(times)).toBeLessThan(5000);
  });

  // The 60-frame cases run a few times only: one run takes seconds under coverage on CI, and
  // twenty of them outlasted the test's own timeout there.
  it('60 frames that fit: under 20 seconds on any runner', { timeout: 300_000 }, () => {
    const zone = rect(0, 0, 400 * IN, 200 * IN);
    const { times, result } = time(() => distribute(frames(60), salonWindow.obstacles, zone, salonOpts(0)), 3);
    console.log(`salon, 60 frames, fits: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`);
    expect(result.ok).toBe(true);
    expect(Math.max(...times)).toBeLessThan(20000);
  });

  it('60 frames in Mixed, spread over the panels: under the same 20 seconds on any runner', { timeout: 300_000 }, () => {
    // Arrange's Mixed look (look/mixed.ts) on Salon's 60-frame wall, under Salon's budget. The cache is cleared per run.
    const zone = rect(0, 0, 400 * IN, 200 * IN);
    const run = (): LayoutResult => {
      clearMixedCache();
      return distribute(frames(60), salonWindow.obstacles, zone, { mode: 'mixed', gap: sx(32), seed: 0, spread: true });
    };
    const { times, result } = time(run, 3);
    console.log(`mixed, 60 frames: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`);
    expect(result.ok).toBe(true);
    expect(Math.max(...times)).toBeLessThan(20000);
  });

  it('60 frames in Organic, spread over the panels: under the same 20 seconds on any runner', { timeout: 300_000 }, () => {
    // Arrange's Organic look (look/organic.ts) on the same wall, under Salon's budget. The cache is cleared per run.
    const zone = rect(0, 0, 400 * IN, 200 * IN);
    const run = (): LayoutResult => {
      clearOrganicCache();
      return distribute(frames(60), salonWindow.obstacles, zone, { mode: 'organic', gap: sx(32), seed: 0, spread: true });
    };
    const { times, result } = time(run, 3);
    console.log(`organic, 60 frames: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`);
    expect(result.ok).toBe(true);
    expect(Math.max(...times)).toBeLessThan(20000);
  });

  it('Grid spread over the example room: a full Mixed fill\'s 34 pieces, carrying their places, under the same 20 seconds', { timeout: 300_000 }, () => {
    // Arrange's Grid with `spread` (look/grid.ts) on the wall Task 2's pieces fill to 0.93: they carry where the fill
    // hung them, as the app passes them, so the run takes swaps (look/swap.ts). The cache is cleared per run.
    const room = FILL_WALLS.find((w) => w.name === 'example-room')!;
    const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
    const { result: fill } = runFill({ ...base, options: { ...base.options, look: 'mixed', gap: sx(64) } });
    if (!fill.ok) throw new Error(`fill failed: ${fill.reason}`);
    const pieces: LayoutItem[] = fill.additions.map((a) => ({ id: a.id, w: a.w, h: a.h, at: { x: a.x, y: a.y, w: a.w, h: a.h } }));
    expect(pieces).toHaveLength(34);
    const run = (): LayoutResult => {
      clearGridCache();
      return distribute(pieces, room.obstacles, room.spaces[0]!.rect, { mode: 'grid', gap: sx(64), seed: 0, spread: true, anchorY: sx(928) });
    };
    const { times, result } = time(run, 3);
    console.log(`grid spread, example room, 34 pieces: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`);
    expect(result.ok).toBe(true);
    expect(Math.max(...times)).toBeLessThan(20000);
  });

  it('60 frames that do not fit: a failure in under 20 seconds on any runner', { timeout: 300_000 }, () => {
    // The window on the smaller 12' x 8' wall: no room, and all three failure questions get asked.
    const { times, result } = time(() => distribute(frames(60), salonWindow.obstacles, salonClear.zone, salonOpts(0)), 3);
    console.log(`salon, 60 frames, does not fit: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`);
    expect(result.ok).toBe(false);
    expect(Math.max(...times)).toBeLessThan(20000);
  });
});

describe('salon work is bounded by counting, not by the clock', () => {
  it('a variant never weighs more positions than its budget', () => {
    const items = frames(60);
    const zone = rect(0, 0, 400 * IN, 200 * IN);
    const env = makeEnv([], zone, salonOpts(0));
    const plan = choosePlan(env, items);
    const [variant] = makeVariants(env, plan, items, 1);
    const whole = pack(env, plan, variant!, 1e9);
    expect(whole.unplaced).toEqual([]);
    expect(whole.evaluations).toBeGreaterThan(5_000);
    // One 60-frame variant is a small part of the call's budget, so every variant gets to run.
    expect(whole.evaluations * variantCount(60)).toBeLessThan(CALL_EVALUATIONS);
    const cut = pack(env, plan, variant!, 1_000);
    expect(cut.evaluations).toBeLessThanOrEqual(1_000);
    expect(cut.unplaced.length).toBeGreaterThan(0);
    expect(cut.frames).toEqual([]);
  });

  it('500 frames come back as a failure after a bounded amount of work', { timeout: 60_000 }, () => {
    // Far past what Salon is for. The budgets run out before any variant places every frame, so
    // the call ends as a failure instead of running for minutes. It cannot say whether the frames
    // would fit, so it gives no suggestions rather than guessing.
    const items = frames(500);
    const zone = rect(0, 0, 2000 * IN, 1000 * IN);
    const t0 = performance.now();
    const result = distribute(items, [], zone, salonOpts(0, { gap: sx(32) }));
    console.log(`salon, 500 frames: ${(performance.now() - t0).toFixed(0)} ms`);
    expect(result).toMatchObject({
      ok: false,
      reason: 'overflow',
      overflowW: 0,
      overflowH: 0,
      suggestion: { gapThatFits: null, zoneGrowth: null },
    });
    if (!result.ok) expect(result.unplaced.length).toBeGreaterThan(0);
    expect(CALL_EVALUATIONS + FALLBACK_EVALUATIONS).toBeLessThanOrEqual(1_000_000);
  });
});
