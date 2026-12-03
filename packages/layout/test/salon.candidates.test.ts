import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { candidates } from '../src/salon/candidates';
import { boardWith, envOf, obstacle, SQUARE } from './salon.helpers';

const pairs = (flat: number[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push(`${flat[i]},${flat[i + 1]}`);
  return out;
};

describe('candidates', () => {
  it('offers the start point and the zone corners for the first piece', () => {
    const board = boardWith(envOf(), [], { target: { x: 400, y: 400, w: 800, h: 600 } });
    const list = pairs(candidates(board, 100, 60, -1, false));
    // Start point is the focal point, the plan's axis at its anchor height (800, 800) inside the target: the piece
    // centered on it. (Task 5: it was the target's center, (800, 700).)
    expect(list).toContain('750,770');
    expect(list).toContain('0,0');
    expect(list).toContain('1500,1540');
    // Flush with the target's edges.
    expect(list).toContain('400,400');
    expect(list).toContain('1100,940');
    expect(new Set(list).size).toBe(list.length);
  });

  it('puts a piece exactly the gap off each side of a neighbour, aligned or centered', () => {
    const board = boardWith(envOf(), [[500, 500, 200, 100]]);
    const list = pairs(candidates(board, 100, 60, -1, false));
    // Right of it: bottoms level, tops level, centered.
    expect(list).toEqual(expect.arrayContaining(['732,500', '732,540', '732,520']));
    // Left of it.
    expect(list).toEqual(expect.arrayContaining(['368,500', '368,540', '368,520']));
    // Above: left edges level, right edges level, centered. Below likewise.
    expect(list).toEqual(expect.arrayContaining(['500,632', '600,632', '550,632']));
    expect(list).toEqual(expect.arrayContaining(['500,408', '600,408', '550,408']));
    expect(new Set(list).size).toBe(list.length);
    // One neighbour, three alignments on each of four sides, with nothing else to line up with.
    expect(list).toHaveLength(12);
  });

  it('offers the corner where two neighbours meet', () => {
    // A tall piece, and a low one to its right: the corner above the low one, beside the tall one.
    const board = boardWith(envOf(), [
      [500, 500, 100, 300],
      [632, 500, 200, 100],
    ]);
    const list = pairs(candidates(board, 150, 80, -1, false));
    expect(list).toContain('632,632');
    // And beside the low one, on top of nothing: aligned with its bottom.
    expect(list).toContain('864,500');
  });

  it('keeps to the quantum grid when sizes and the gap are odd', () => {
    const env = envOf([], rect(3, 5, 1601, 1603), { gap: 33, quantum: 4 });
    const board = boardWith(env, [
      [500, 500, 101, 99],
      [640, 500, 77, 55],
    ]);
    for (const all of [false, true]) {
      const list = candidates(board, 91, 67, -1, all);
      expect(list.length).toBeGreaterThan(0);
      for (const v of list) expect(v % 4).toBe(0);
    }
  });

  it('stays clear of a plain obstacle without lining up with it', () => {
    const env = envOf([obstacle('window', rect(900, 200, 400, 1000), 48)]);
    const board = boardWith(env, []);
    const list = pairs(candidates(board, 100, 60, -1, false));
    // At the clearance off its right side, centered on it; never level with its bottom or top edge.
    expect(list).toContain('1348,670');
    expect(list).not.toContain('1348,200');
    expect(list).not.toContain('1348,1140');
    expect(list).toContain('752,670');
    // Above it at the clearance, centered.
    expect(list).toContain('1050,1248');
  });

  it('lines up with a small obstacle swallowed by the target', () => {
    const env = envOf([obstacle('switch', rect(800, 800, 44, 72), 48)]);
    const board = boardWith(env, [], { target: { x: 400, y: 400, w: 800, h: 800 } });
    expect(board.friends).toHaveLength(1);
    const list = pairs(candidates(board, 100, 60, -1, false));
    // Right of the switch at its clearance (800 + 44 + 48), level with the bottom of its virtual frame.
    expect(list).toContain('892,784');
  });

  it('offers positions flush with the cluster and with the target', () => {
    const board = boardWith(
      envOf(),
      [
        [500, 500, 200, 100],
        [500, 632, 300, 100],
      ],
      { target: { x: 400, y: 400, w: 500, h: 500 } },
    );
    const list = pairs(candidates(board, 60, 60, -1, false));
    // Right of the first piece, flush with the cluster's right edge is not reachable there, but
    // above the second piece, flush with the cluster's right edge (800 - 60) is.
    expect(list).toContain('740,764');
    // Right of the first piece, on the target's bottom edge would not face it; flush with its top does.
    expect(list).toContain('732,540');
  });

  it('leaves out the piece being moved', () => {
    const board = boardWith(envOf(), [
      [500, 500, 200, 100],
      [900, 900, 100, 100],
    ]);
    const list = pairs(candidates(board, 100, 100, 1, false));
    expect(list).toContain('732,500');
    expect(list).not.toContain('1032,900');
  });

  it('casts the wider net when asked', () => {
    const board = boardWith(envOf(), [[500, 500, 200, 100]]);
    const near = candidates(board, 100, 60, -1, false);
    const wide = pairs(candidates(board, 100, 60, -1, true));
    expect(wide.length).toBeGreaterThan(near.length / 2);
    // Every x of interest crossed with every y: a zone corner, and off the piece's corner.
    expect(wide).toEqual(expect.arrayContaining(['0,0', '732,632', '368,408', '500,1540']));
    expect(new Set(wide).size).toBe(wide.length);
  });

  it('stops listing once past the budget', () => {
    const boxes = Array.from({ length: 30 }, (_, i) => [100 + (i % 6) * 132, 100 + Math.floor(i / 6) * 132, 100, 100] as const);
    const full = boardWith(envOf([], SQUARE), boxes);
    const tight = boardWith(envOf([], SQUARE), boxes, { budget: 10 });
    for (const all of [false, true]) {
      const whole = candidates(full, 50, 50, -1, all).length / 2;
      const cut = candidates(tight, 50, 50, -1, all).length / 2;
      expect(whole).toBeGreaterThan(200);
      expect(cut).toBeGreaterThanOrEqual(10);
      expect(cut).toBeLessThan(whole / 2);
    }
  });
});
