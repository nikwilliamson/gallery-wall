import { describe, expect, it } from 'vitest';
import { boundsOf, type Box } from '../src/salon/box';
import { cutApart, evenness, lines, mirror, structure, tidiness } from '../src/salon/shape';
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

describe('lines', () => {
  const b = box;

  it('gives a row on one line full credit, takes an accidental bottom run below zero, and counts a centre through-line', () => {
    expect(lines([b(0, 0, 160, 160), b(192, 0, 160, 160), b(384, 0, 160, 160)], 32, 2)).toBe(1);
    // Three heights on one bottom line, 544 of the cluster's 736 wide (under 0.8), sharing nothing else.
    expect(lines([b(0, 96, 160, 160), b(192, 96, 160, 224), b(384, 96, 160, 320), b(576, 0, 160, 480)], 32, 2)).toBe(0);
    // The same heights centred on one line that runs the cluster's width.
    expect(lines([b(0, 176, 160, 160), b(192, 144, 160, 224), b(384, 96, 160, 320), b(576, 16, 160, 480)], 32, 2)).toBe(1);
  });

  it('gives a short run span squared, and an outer edge full credit', () => {
    // A tall frame far off (no neighbour, so not counted itself) makes the cluster 1100 wide; the pair spans 352.
    const far = b(1000, 0, 100, 1000);
    expect(lines([b(0, 500, 160, 160), b(192, 500, 160, 160), far], 32, 2)).toBeCloseTo((352 / 1100) ** 2, 12);
    // A pair of heights 160 and 320 on the cluster's bottom edge: an outer edge.
    expect(lines([b(0, 0, 160, 160), b(192, 0, 160, 320), far], 32, 2)).toBe(1);
    expect(lines([b(0, 16, 160, 160), b(192, 16, 160, 320), far], 32, 2)).toBeCloseTo((352 / 1100) ** 2, 12);
  });

  it('counts vertical lines for stacked frames, horizontal ones for frames side by side, and nothing for a loner', () => {
    expect(lines([b(0, 0, 160, 160), b(0, 192, 160, 160)], 32, 2)).toBe(1);
    // A narrower frame centred on the one below it: the centre line runs the column.
    expect(lines([b(0, 0, 160, 160), b(40, 192, 80, 160)], 32, 2)).toBe(1);
    // Stacked off every line: a stacked neighbour, no shared line.
    expect(lines([b(0, 0, 160, 160), b(30, 192, 160, 160)], 32, 2)).toBe(0);
    // More than three gaps apart: not neighbours, nothing counted.
    expect(lines([b(0, 0, 160, 160), b(30, 500, 160, 160)], 32, 2)).toBe(1);
  });

  it('does not call a mixed bottom run resting on the given line, or a symmetric one, an accident', () => {
    const run = [b(0, 96, 160, 160), b(192, 96, 160, 224), b(384, 96, 160, 320), b(576, 0, 160, 480)];
    const partial = (3 * (544 / 736) ** 2) / 4;
    expect(lines(run, 32, 2, 96)).toBeCloseTo(partial, 12);
    expect(lines(run, 32, 2, 100)).toBe(0);
    const symmetric = [b(0, 96, 160, 160), b(192, 96, 160, 224), b(384, 96, 160, 160), b(576, 0, 160, 480)];
    expect(lines(symmetric, 32, 2)).toBeCloseTo(partial, 12);
  });

  it("counts the owner's complaint as accidental: 5x7, 5x7, 11x14, 11x14 on one bottom line, though each shares its top with its twin", () => {
    // In sixteenths: 80 x 112 and 176 x 224, the gap apart, standing on an 800-wide frame (the run spans 608, under 0.8).
    const base = b(0, 0, 800, 300);
    const row = [b(0, 332, 80, 112), b(112, 332, 80, 112), b(224, 332, 176, 224), b(432, 332, 176, 224)];
    // Every frame of the run scores -1 across; up and down only the first 5x7 and the base share a line (their left edge).
    expect(lines([base, ...row], 32, 2)).toBe(0);
    // Hung from one top line instead, the same four frames make a line, not an accident: the cluster's top edge, 1 each
    // across; up and down the base and the two 11x14s on it share nothing (the 5x7s, 4 gaps up, are not stacked on it).
    const hung = [b(0, 444, 80, 112), b(112, 444, 80, 112), b(224, 332, 176, 224), b(432, 332, 176, 224)];
    expect(lines([base, ...hung], 32, 2)).toBe(4 / 7);
  });

  it('has accidents only along the bottom: a mixed-width column flush left scores as its mirror, flush right', () => {
    // Three widths stacked on one left edge, 544 of the cluster's 900 high, and a tall frame beside them.
    const left = [b(0, 0, 160, 160), b(0, 192, 100, 160), b(0, 384, 200, 160), b(232, 0, 160, 900)];
    const mirrored = left.map((f) => b(392 - f.x - f.w, f.y, f.w, f.h));
    // Across: the first frame and the tall one share the bottom edge (1 each), the third shares nothing; up and down
    // the column's shared edge is the cluster's outer edge, 1 each (as an accident it scored -1 each, and 0 in all).
    expect(lines(left, 32, 2)).toBe(5 / 6);
    expect(lines(mirrored, 32, 2)).toBe(lines(left, 32, 2));
  });

  it('puts edges within a quantum on one line', () => {
    expect(lines([b(0, 0, 160, 160), b(192, 2, 160, 160), b(384, 0, 160, 160)], 32, 2)).toBe(1);
    expect(lines([b(0, 0, 160, 160), b(192, 4, 160, 160)], 32, 2)).toBe(0);
  });

  it('is 1 with nothing to judge, and never NaN', () => {
    expect(lines([], 32, 2)).toBe(1);
    expect(lines([b(0, 0, 160, 160)], 32, 2)).toBe(1);
    expect(lines([b(0, 0, 0, 0), b(32, 0, 0, 0)], 32, 2)).not.toBeNaN();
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
