/**
 * Symmetric's cost. A mirrored layout is arithmetic (a dozen recipes on a handful of axes, each
 * checked once), so it is far inside Salon's budget; a fallback costs what Salon costs. The
 * limits are loose sanity bounds for a slow, shared CI runner under coverage, as in
 * salon.timing.test.ts; the measured numbers are printed.
 */
import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { clearSalonPoolCache, distribute, salonThirty, salonWindow, type LayoutItem, type LayoutResult } from '../src';
import { IN, median } from './salon.helpers';
import { symmetricOpts } from './symmetric.helpers';

declare const performance: { now(): number };
declare const console: { log(...args: unknown[]): void };

const RUNS = 20;

function time(fn: () => LayoutResult): { times: number[]; result: LayoutResult } {
  let result = fn(); // warm-up, so the JIT is not what gets timed
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    clearSalonPoolCache(); // each run repeats one request: without this a fallback after the first would be a memo hit
    const t0 = performance.now();
    result = fn();
    times.push(performance.now() - t0);
  }
  return { times, result };
}

/** `n` pairs cycling through the 30 mixed sizes, and one anchor. */
const pairs = (n: number): LayoutItem[] => [
  { ...salonThirty.items[0]!, id: 'anchor', w: salonThirty.items[0]!.w, h: salonThirty.items[1]!.h },
  ...Array.from({ length: 2 * n }, (_, i) => ({ ...salonThirty.items[Math.floor(i / 2) % salonThirty.items.length]!, id: `f${i}` })),
];

describe('symmetric timing', () => {
  it('30 pairs and an anchor around a window: median under 300 ms on any runner', { timeout: 60_000 }, () => {
    const items = pairs(30);
    const zone = rect(0, 0, 400 * IN, 200 * IN);
    const { times, result } = time(() => distribute(items, salonWindow.obstacles, zone, symmetricOpts(0)));
    console.log(`symmetric, 61 pieces: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms over ${RUNS} runs`);
    expect(result).toMatchObject({ ok: true, warnings: [] });
    expect(median(times)).toBeLessThan(300);
  });

  it('250 pairs: an answer in under 4 seconds on any runner', { timeout: 60_000 }, () => {
    const items = pairs(250);
    const zone = rect(0, 0, 2000 * IN, 1000 * IN);
    const t0 = performance.now();
    const result = distribute(items, [], zone, symmetricOpts(0));
    const ms = performance.now() - t0;
    console.log(`symmetric, 501 pieces: ${ms.toFixed(0)} ms`);
    expect(result).toMatchObject({ ok: true, warnings: [] });
    expect(ms).toBeLessThan(4000);
  });

  it('a fallback costs one Salon run: unmatched frames, median under 1.5 s on any runner', { timeout: 60_000 }, () => {
    const { items, obstacles, zone } = salonThirty;
    // The 30 mixed sizes repeat, so drop the repeats: every piece left is unmatched.
    const unmatched = items.filter((it, i) => items.findIndex((o) => o.w === it.w && o.h === it.h) === i);
    expect(unmatched.length).toBeGreaterThan(3);
    const { times, result } = time(() => distribute(unmatched, obstacles, zone, symmetricOpts(0)));
    console.log(`symmetric fallback, ${unmatched.length} frames: median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`);
    expect(result).toMatchObject({ ok: true, warnings: [{ code: 'symmetric-fallback' }] });
    expect(median(times)).toBeLessThan(1500);
  });
});
