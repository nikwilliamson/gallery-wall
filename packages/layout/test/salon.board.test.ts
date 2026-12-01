import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { pieceOf } from '../src/salon/blocks';
import { BOTTOM, createBoard, hold, LEFT, place, probe, RIGHT, startPoint, TOP } from '../src/salon/board';
import { choosePlan } from '../src/salon/plan';
import { boardWith, envOf, GAP, IN, item, obstacle, SQUARE, variantOf } from './salon.helpers';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('createBoard', () => {
  const sw = obstacle('switch', rect(500, 500, 44, 72), 48);
  const vent = obstacle('vent', rect(1400, 1400, 100, 60), 48);
  const big = obstacle('window', rect(0, 0, 300, 300), 48);
  const env = envOf([sw, vent, big]);
  const frames = [item('a', 160, 160)];
  const plan = choosePlan(env, frames);
  const target = box(300, 300, 600, 600);

  it('treats a small obstacle inside the target as a frame to align with, and the rest as plain', () => {
    const board = createBoard(env, plan, variantOf(frames.map(pieceOf), target), 100);
    // The switch's keep-out (grown by 48) less the gap (32): grown by 16.
    expect(board.friends).toEqual([{ box: box(484, 484, 76, 104), need: GAP, friendly: true }]);
    expect(board.plain.map((r) => [r.box, r.need, r.friendly])).toEqual([
      [vent.rect, 48, false],
      [big.rect, 48, false],
    ]);
    expect(board.centerRef).toBeNull();
    expect(board.evaluations).toBe(100);
    expect([board.x0, board.x1]).toEqual([Infinity, -Infinity]);
  });

  it('treats every obstacle as plain for bottom-left packing', () => {
    const board = createBoard(env, plan, variantOf(frames.map(pieceOf), target, { bottomLeft: true }), 100);
    expect(board.friends).toEqual([]);
    expect(board.plain).toHaveLength(3);
  });

  it('does not make a virtual frame of an obstacle whose keep-out is thinner than the gap', () => {
    const thin = envOf([obstacle('wire', rect(500, 500, 10, 10), 8)]);
    const board = createBoard(thin, choosePlan(thin, frames), variantOf(frames.map(pieceOf), target), 100);
    expect(board.friends).toEqual([]);
    expect(board.plain).toHaveLength(1);
  });

  it('makes the centerpiece a friend that also holds, and counts it as mass on the axis', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const tvPlan = choosePlan(tvEnv, frames);
    expect(tvPlan.mode).toBe('centerpiece');
    const board = createBoard(tvEnv, tvPlan, variantOf(frames.map(pieceOf), target), 100);
    expect(board.centerRef).toEqual({ box: tv.rect, need: 32, friendly: true });
    expect(board.friends).toEqual([board.centerRef]);
    expect(board.area).toBe(320 * 320);
    expect(board.mx / board.area).toBe(50 * IN);
  });
});

describe('startPoint', () => {
  const pieces = [item('a', 160, 200), item('b', 100, 100), item('c', 100, 100)].map(pieceOf);

  it('is the middle of the target', () => {
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 600)), GAP)).toEqual({ x: 500, y: 300 });
  });

  it('is on the bottom edge for a low variant, if the target is taller than the piece', () => {
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 600), { low: true }), GAP)).toEqual({ x: 500, y: 100 });
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 200), { low: true }), GAP)).toEqual({ x: 500, y: 100 });
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 150), { low: true }), GAP)).toEqual({ x: 500, y: 75 });
  });

  it('is at an edge when centering would leave strips too narrow for the other pieces', () => {
    // 300 wide: centered, 70 remains each side (no room for a 100 piece plus the gap); at an edge, 140.
    const narrow = box(0, 0, 300, 900);
    expect(startPoint(variantOf(pieces, narrow, { edge: -1 }), GAP)).toEqual({ x: 80, y: 450 });
    expect(startPoint(variantOf(pieces, narrow, { edge: 1 }), GAP)).toEqual({ x: 220, y: 450 });
    // Too narrow even from the edge: stay centered.
    expect(startPoint(variantOf(pieces, box(0, 0, 250, 900)), GAP).x).toBe(125);
    // A single piece is always centered.
    expect(startPoint(variantOf(pieces.slice(0, 1), narrow), GAP).x).toBe(150);
  });
});

describe('place', () => {
  it('grows the bounding box and the mass', () => {
    const board = boardWith(envOf(), [
      [100, 200, 100, 50],
      [300, 100, 50, 100],
    ]);
    expect([board.x0, board.y0, board.x1, board.y1]).toEqual([100, 100, 350, 250]);
    expect(board.area).toBe(10000);
    expect(board.mx / board.area).toBe((5000 * 150 + 5000 * 325) / 10000);
    expect(board.my / board.area).toBe((5000 * 225 + 5000 * 150) / 10000);
    place(board, pieceOf(item('z', 10, 10)), 0, 0);
    expect(board.placed).toHaveLength(3);
    expect([board.x0, board.y0]).toEqual([0, 0]);
  });
});

describe('probe', () => {
  const env = envOf([obstacle('vent', rect(1000, 1000, 100, 100), 48)]);

  it('rejects a piece outside the zone on any side', () => {
    const board = boardWith(env, []);
    expect(probe(board, 0, 0, 100, 100, -1)).toBe(true);
    expect(probe(board, -1, 0, 100, 100, -1)).toBe(false);
    expect(probe(board, 0, -1, 100, 100, -1)).toBe(false);
    expect(probe(board, 1501, 0, 100, 100, -1)).toBe(false);
    expect(probe(board, 0, 1501, 100, 100, -1)).toBe(false);
    expect(probe(board, 1500, 1500, 100, 100, -1)).toBe(true);
  });

  it('keeps the clearance from an obstacle, measured like the validator', () => {
    const board = boardWith(env, []);
    expect(probe(board, 852, 1000, 100, 100, -1)).toBe(true); // exactly 48 to the left
    expect(probe(board, 853, 1000, 100, 100, -1)).toBe(false);
    expect(probe(board, 853, 852, 100, 100, -1)).toBe(true); // diagonal: 48 below is enough
    expect(probe(board, 1000, 1148, 100, 100, -1)).toBe(true);
    expect(probe(board, 1000, 1147, 100, 100, -1)).toBe(false);
  });

  it('keeps the gap from placed pieces and records what the piece would touch', () => {
    const board = boardWith(env, [
      [200, 200, 100, 100],
      [332, 200, 100, 60],
    ]);
    expect(probe(board, 200, 331, 100, 100, -1)).toBe(false);
    // Above the first piece at exactly the gap, same left and right edges.
    expect(probe(board, 200, 332, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 100, 0]);
    expect(board.aligned).toBe(2);
    expect(hold(board, 100, 100)).toBe(1);
    // Above both, shifted: 68 over the first, and too far from the lower second piece to touch it.
    expect(probe(board, 232, 332, 200, 50, -1)).toBe(true);
    expect(board.touch[BOTTOM]).toBe(68);
    expect(board.aligned).toBe(0);
    expect(hold(board, 200, 50)).toBeCloseTo(0.34);
    // In the corner right of the first and above the second.
    expect(probe(board, 332, 292, 100, 100, -1)).toBe(true);
    expect([board.touch[LEFT], board.touch[BOTTOM], board.touch[RIGHT], board.touch[TOP]]).toEqual([8, 100, 0, 0]);
    expect(board.aligned).toBe(2);
    // Left of the first, bottoms level.
    expect(probe(board, 68, 200, 100, 150, -1)).toBe(true);
    expect(board.touch).toEqual([0, 100, 0, 0]);
    expect(board.aligned).toBe(1);
    // Below the first: touches with its top.
    expect(probe(board, 200, 68, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 100]);
  });

  it('does not count a diagonal neighbour or one further than the gap', () => {
    const board = boardWith(env, [[200, 200, 100, 100]]);
    expect(probe(board, 332, 332, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
    expect(probe(board, 340, 200, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
    expect(hold(board, 100, 100)).toBe(0);
  });

  it('counts a neighbour within a quantum of the gap when the gap is off the grid', () => {
    const odd = envOf([], SQUARE, { gap: 33 });
    const board = boardWith(odd, [[200, 200, 100, 100]]);
    expect(probe(board, 334, 200, 100, 100, -1)).toBe(true); // 34 away: the nearest grid position
    expect(board.touch[LEFT]).toBe(100);
    expect(probe(board, 336, 200, 100, 100, -1)).toBe(true);
    expect(board.touch[LEFT]).toBe(0);
  });

  it('ignores the piece being moved', () => {
    const board = boardWith(env, [
      [200, 200, 100, 100],
      [332, 200, 100, 100],
    ]);
    expect(probe(board, 210, 200, 100, 100, -1)).toBe(false);
    expect(probe(board, 190, 200, 100, 100, 0)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
    expect(probe(board, 200, 200, 100, 100, 0)).toBe(true);
    expect(board.touch).toEqual([0, 100, 0, 0]);
  });

  it('lets the centerpiece hold a piece at its clearance, on every side', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 40);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const frames = [item('a', 160, 160)];
    const plan = choosePlan(tvEnv, frames);
    const board = createBoard(tvEnv, plan, variantOf(frames.map(pieceOf), tvEnv.zone), 100);
    // Right of the TV at the clearance, bottoms level.
    expect(probe(board, 960 + 40, 640, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([160, 0, 0, 0]);
    expect(board.aligned).toBe(1);
    // Left of it, tops level.
    expect(probe(board, 640 - 40 - 160, 800, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 160, 0, 0]);
    expect(board.aligned).toBe(1);
    // Above it, left edges level; below it, right edges level.
    expect(probe(board, 640, 960 + 40, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 160, 0]);
    expect(board.aligned).toBe(1);
    expect(probe(board, 800, 640 - 40 - 160, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 160]);
    expect(board.aligned).toBe(1);
    // Closer than the clearance is invalid; further than it is valid but not held.
    expect(probe(board, 960 + 38, 640, 160, 160, -1)).toBe(false);
    expect(probe(board, 960 + 60, 640, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
  });
});

describe('hold', () => {
  it('counts a side as fully covered at most once, and a zero-length side as covered', () => {
    const board = boardWith(envOf(), [
      [200, 200, 300, 100],
      [200, 432, 300, 100],
    ]);
    expect(probe(board, 250, 332, 100, 68, -1)).toBe(true);
    expect(hold(board, 100, 68)).toBe(2);
    expect(probe(board, 250, 332, 0, 68, -1)).toBe(true);
    expect(hold(board, 0, 68)).toBe(2);
  });
});
