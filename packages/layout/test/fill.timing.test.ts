/**
 * The fill's time budget: the example room's whole wall, mosaic, medium, with every family's menu and the app's default
 * limits (floor to ceiling, no frame limit), under 1000 ms on a developer machine (about 450 ms when this was written, 240 ms after the
 * mosaic fix round with a floor line and 40 frames over the two layout areas, about 460 ms on the whole wall with no limits). The assert is a sanity bound for a slow shared runner
 * (CI runs under coverage, about 9x a developer machine); the measured median is printed.
 */
import { describe, expect, it } from 'vitest';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_ALL } from './fillMenu';

declare const console: { log(...args: unknown[]): void };

const RUNS = 5;

describe('fill timing', () => {
  it('example room, whole wall: median under 20 s on any runner (budget 1000 ms on a developer machine)', { timeout: 300_000 }, () => {
    const req = fillRequestFor(FILL_WALLS.find((w) => w.name === 'example-room')!, 'mosaic', 'medium', FILL_MENU_ALL);
    runFill(req); // warm-up, so the JIT is not what gets timed
    const times = Array.from({ length: RUNS }, () => runFill(req).ms).sort((a, b) => a - b);
    const median = times[Math.floor(RUNS / 2)]!;
    console.log(`fill, example room, mosaic medium: median ${median.toFixed(0)} ms, max ${times[RUNS - 1]!.toFixed(0)} ms over ${RUNS} runs (budget 1000 ms)`);
    expect(median).toBeLessThan(20_000);
  });
});
