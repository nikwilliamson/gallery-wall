import { describe, expect, it } from 'vitest';
import { boundsOf, type Box } from '../src/salon/box';
import { cutApart, evenness, mirror, structure, tidiness } from '../src/salon/shape';
import { OUTLINE_DEPTH } from '../src/salon/tuning';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const GAP = 32;

/** Two rows of two 100 x 100 frames, the gap apart. */
const grid = [box(0, 0, 100, 100), box(132, 0, 100, 100), box(0, 132, 100, 100), box(132, 132, 100, 100)];
/** Four frames chasing each other round a hole. */
const pinwheel = [box(0, 0, 232, 100), box(264, 0, 100, 232), box(132, 264, 232, 100), box(0, 132, 100, 232)];

describe('evenness', () => {
  it('is 1 for a straight rim; the gaps between columns do not count', () => {
    expect(evenness(grid, [], boundsOf(grid)!)).toBe(1);
  });

  it('marks down a chimney: one frame alone on a side leaves the rest of it deep', () => {
    const chimney = [...grid, box(0, 264, 100, 100)];
    const bb = boundsOf(chimney)!;
    const e = evenness(chimney, [], bb);
    // From above, 100 of the 200 covered is flush and 100 is 132 deep, past the cap; from the right, 100 of 300.
    const cap = OUTLINE_DEPTH * bb.h;
    expect(cap).toBeLessThan(132);
    expect(e).toBeCloseTo((1 + 1 + 0.5 + (1 - 100 / 300)) / 4, 10);
  });

  it('counts a shallow notch by its depth', () => {
    const notched = [box(0, 0, 100, 400), box(132, 0, 100, 380)];
    const bb = boundsOf(notched)!;
    // From above: half the covered length is 20 deep, against a cap of 80. From the right: the top 20 of 400 shows the
    // other frame, a column further in than the cap.
    expect(evenness(notched, [], bb)).toBeCloseTo((2 + (1 - 20 / 400) + (1 - 0.5 * (20 / (OUTLINE_DEPTH * 400)))) / 4, 10);
  });

  it('lets a keep-out cover the rim like a frame', () => {
    const u = [box(0, 0, 100, 300), box(364, 0, 100, 300)];
    const bb = boundsOf(u)!;
    const bare = evenness(u, [], bb);
    const covered = evenness(u, [box(100, 0, 264, 300)], bb);
    expect(bare).toBe(1); // nothing behind the middle stretch: not counted
    expect(covered).toBe(1);
    const low = evenness([...u, box(132, 0, 200, 100)], [], bb);
    expect(evenness([...u, box(132, 0, 200, 100)], [box(132, 132, 200, 168)], bb)).toBeGreaterThan(low);
  });

  it('is 1 for a cluster of no size', () => {
    const dots = [box(5, 5, 0, 0), box(5, 5, 0, 0)];
    expect(evenness(dots, [], boundsOf(dots)!)).toBe(1);
  });
});

describe('cutApart', () => {
  it('groups boxes that no straight cut separates', () => {
    const cols = cutApart(grid, true);
    expect(cols.map((g) => g.length)).toEqual([2, 2]);
    expect(cutApart(grid, false).map((g) => g.length)).toEqual([2, 2]);
    expect(cutApart(pinwheel, true)).toHaveLength(1);
    expect(cutApart(pinwheel, false)).toHaveLength(1);
    // Touching boxes can still be cut apart; overlapping ones cannot.
    expect(cutApart([box(0, 0, 10, 10), box(10, 0, 10, 10)], true)).toHaveLength(2);
    expect(cutApart([box(0, 0, 10, 10), box(9, 0, 10, 10)], true)).toHaveLength(1);
    expect(cutApart([], true)).toEqual([]);
  });
});

describe('structure', () => {
  const of = (frames: Box[], cuts = 3): number => structure(frames, boundsOf(frames)!, cuts);

  it('is 1 for rows or columns of equal length and 0 for a pinwheel', () => {
    expect(of(grid)).toBe(1);
    expect(of(pinwheel)).toBe(0);
    expect(of([box(0, 0, 10, 10)])).toBe(1);
    expect(of([box(0, 0, 0, 10), box(5, 0, 0, 10)])).toBe(1);
  });

  it('takes apart columns whose shelves hold two frames, given three rounds of cuts', () => {
    // Left column: a wide frame over two narrow ones side by side. Right column: one tall frame.
    const frames = [box(0, 132, 232, 200), box(0, 0, 100, 100), box(132, 0, 100, 100), box(264, 0, 100, 332)];
    expect(of(frames, 3)).toBe(1);
    // With two rounds the pair stays together: only the other two frames come out alone.
    expect(of(frames, 2)).toBeCloseTo((232 * 200 + 100 * 332) / (232 * 200 + 2 * 100 * 100 + 100 * 332), 10);
  });

  it('marks down strips that stop short of the cluster', () => {
    const even = [box(0, 0, 100, 300), box(132, 0, 100, 300)];
    const short = [box(0, 0, 100, 300), box(132, 0, 100, 240)];
    expect(of(even)).toBe(1);
    // Mean shortfall 30 of 300, against a quarter of the length.
    expect(of(short)).toBeCloseTo(1 - 30 / 75, 10);
    expect(of([box(0, 0, 100, 300), box(132, 0, 100, 100)])).toBe(0);
  });
});

describe('tidiness', () => {
  it('is 1 when every stacked pair lines up, or every side-by-side pair', () => {
    expect(tidiness(grid, GAP, 2)).toBe(1);
    // A column of different widths on one center line; beside it a frame level with nothing.
    const column = [box(0, 0, 200, 100), box(50, 132, 100, 100), box(232, 20, 100, 150)];
    expect(tidiness(column, GAP, 2)).toBe(1);
    // A row sitting on one line, with one frame stacked off every line.
    const row = [box(0, 0, 100, 100), box(132, 0, 100, 160), box(20, 132, 60, 60)];
    expect(tidiness([row[0]!, row[1]!], GAP, 2)).toBe(1);
  });

  it('is the larger of the two shares when neither kind lines up throughout', () => {
    // Stacked: one pair of two lines up. Side by side: the only pair does not.
    const frames = [box(0, 0, 100, 100), box(0, 132, 100, 100), box(30, 264, 100, 100), box(132, 20, 100, 100)];
    expect(tidiness(frames, GAP, 2)).toBe(0.5);
  });

  it('ignores frames that are far apart, diagonal, or barely overlap', () => {
    expect(tidiness([box(0, 0, 100, 100), box(0, 400, 100, 100)], GAP, 2)).toBe(1);
    expect(tidiness([box(0, 0, 100, 100), box(132, 132, 100, 100)], GAP, 2)).toBe(1);
    // Stacked, but sharing less than half the narrower one's width.
    expect(tidiness([box(0, 0, 100, 100), box(70, 132, 100, 100)], GAP, 2)).toBe(1);
    expect(tidiness([box(0, 0, 100, 100), box(40, 132, 100, 100)], GAP, 2)).toBe(0);
    // Side by side, levels 30 apart.
    expect(tidiness([box(0, 0, 100, 100), box(132, 30, 100, 100)], GAP, 2)).toBe(0);
  });
});

describe('mirror', () => {
  const center = box(300, 0, 200, 400);

  it('is 1 for like blocks either side and 0 when a side is empty', () => {
    expect(mirror([box(168, 100, 100, 200), box(532, 100, 100, 200)], center)).toBe(1);
    expect(mirror([box(168, 100, 100, 200)], center)).toBe(0);
    expect(mirror([box(532, 100, 100, 200)], center)).toBe(0);
  });

  it('marks down blocks that differ in width, height or position, and ignores frames above', () => {
    const even = [box(168, 100, 100, 200), box(532, 100, 100, 200)];
    const wide = mirror([even[0]!, box(532, 100, 200, 200)], center);
    const tall = mirror([even[0]!, box(532, 100, 100, 300)], center);
    const low = mirror([even[0]!, box(532, 0, 100, 200)], center);
    // Twice the width against once: off by a half on one of three measures, doubled.
    expect(wide).toBeCloseTo(1 - (0.5 / 3) * 2, 10);
    expect(tall).toBeLessThan(1);
    expect(low).toBeCloseTo(1 - (0.5 / 3) * 2, 10);
    expect(mirror([...even, box(350, 432, 100, 100)], center)).toBe(1);
    // Far apart in every way is 0, not less.
    expect(mirror([box(0, 0, 10, 10), box(532, 300, 400, 400)], center)).toBe(0);
  });
});
