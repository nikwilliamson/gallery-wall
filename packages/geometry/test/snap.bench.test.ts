import { describe, expect, it } from 'vitest';
import { buildSnapIndex, rect, snapMove, sx, type Rect } from '../src';

/**
 * Spike S3 (docs/PLAN.md section 4, docs/spikes/S3-snapping.md): the snap math must be far
 * below a frame. Targets: `snapMove` under 0.2 ms and the index build under 5 ms with 200
 * static items. The assertions are looser than the targets so a busy CI machine does not
 * fail the build; the measured numbers are printed.
 */

// This package compiles without the DOM or Node libraries, so the two globals a timing
// test needs are declared here. Both exist wherever Vitest runs.
declare const performance: { now(): number };
declare const console: { log(message: string): void };

/** A small deterministic generator (mulberry32), so every run measures the same wall. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wall = rect(0, 0, 9600, 1536); // 50 ft x 8 ft

function scene(): { neighbors: { id: string; rect: Rect }[]; fixtures: { id: string; rect: Rect }[] } {
  const next = rng(3);
  const even = (max: number): number => Math.floor((next() * max) / 2) * 2;
  const neighbors = Array.from({ length: 200 }, (_, i) => ({
    id: `item-${i}`,
    rect: rect(even(9200), 100 + even(1200), 96 + even(320), 96 + even(320)),
  }));
  const fixtures = Array.from({ length: 20 }, (_, i) => ({ id: `fixture-${i}`, rect: rect(even(9400), even(1400), 48 + even(64), 48 + even(96)) }));
  return { neighbors, fixtures };
}

const build = (input: ReturnType<typeof scene>) =>
  buildSnapIndex({ ...input, wall, layoutArea: rect(48, 128, 9504, 1360), centerlineHeight: sx(912), minGap: sx(32) });

describe('S3: snap performance with 200 items and 20 fixtures', () => {
  it('builds the index in well under 5 ms', () => {
    const input = scene();
    build(input); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      build(input);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[10] ?? 0;
    console.log(`S3 index build: median ${median.toFixed(3)} ms, worst ${(times.at(-1) ?? 0).toFixed(3)} ms (target < 5 ms)`);
    expect(median).toBeLessThan(5);
  });

  it('runs snapMove 10,000 times at a mean far under 0.2 ms', () => {
    const index = build(scene());
    const next = rng(11);
    const boxes = Array.from({ length: 10_000 }, () =>
      rect(Math.floor(next() * 4600) * 2, Math.floor(next() * 650) * 2, 160 + Math.floor(next() * 80) * 2, 160 + Math.floor(next() * 80) * 2),
    );
    const threshold = sx(20); // 6 px at fit-to-view on a laptop
    for (let i = 0; i < 2000; i++) snapMove(boxes[i] as Rect, index, threshold); // warm-up

    let snapped = 0;
    let guides = 0;
    const t0 = performance.now();
    for (const box of boxes) {
      const out = snapMove(box, index, threshold);
      if (out.dx !== 0 || out.dy !== 0) snapped++;
      guides += out.guides.length;
    }
    const mean = (performance.now() - t0) / boxes.length;
    console.log(
      `S3 snapMove: mean ${(mean * 1000).toFixed(2)} µs over ${boxes.length} calls (target < 200 µs); ${snapped} snapped, ${guides} guides`,
    );
    expect(snapped).toBeGreaterThan(1000);
    expect(mean).toBeLessThan(0.5);
  });
});
