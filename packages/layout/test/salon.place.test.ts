import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { pieceOf } from '../src/salon/blocks';
import { createBoard } from '../src/salon/board';
import { separation } from '../src/salon/box';
import { bestPosition, placeAll } from '../src/salon/place';
import { choosePlan } from '../src/salon/plan';
import { envOf, GAP, IN, item, obstacle, SQUARE, variantOf } from './salon.helpers';

const frames = [item('a', 320, 320), item('b', 160, 160), item('c', 160, 160), item('d', 160, 160), item('e', 160, 160)];
const target = { x: 400, y: 400, w: 800, h: 800 };

function boardOf(items = frames, env = envOf(), extra: Parameters<typeof variantOf>[2] = {}, budget = 1e9) {
  return createBoard(env, choosePlan(env, items), variantOf(items.map(pieceOf), target, extra), budget);
}

describe('bestPosition', () => {
  it('puts the first piece in the middle of the target', () => {
    const board = boardOf();
    expect(bestPosition(board, board.variant.order[0]!)).toEqual({ x: 640, y: 640 });
  });

  it('moves the first piece off an obstacle that sits on the middle', () => {
    const env = envOf([obstacle('switch', rect(790, 790, 20, 20), 16)]);
    const board = boardOf(frames, env);
    const at = bestPosition(board, board.variant.order[0]!)!;
    expect(separation({ ...at, w: 320, h: 320 }, { x: 790, y: 790, w: 20, h: 20 })).toBeGreaterThanOrEqual(16);
    expect(Math.abs(at.x - 640) + Math.abs(at.y - 640)).toBeLessThan(400);
  });

  it('returns null when the piece fits nowhere', () => {
    const board = boardOf([item('huge', 2000, 100)]);
    expect(bestPosition(board, board.variant.order[0]!)).toBeNull();
  });

  it('returns null once the budget is spent', () => {
    const board = boardOf(frames, envOf(), {}, 0);
    expect(bestPosition(board, board.variant.order[0]!)).toBeNull();
  });

  it('breaks ties to the left, then down', () => {
    // Bottom-left cost has no ties, so use a symmetric case: second piece beside a centered first.
    const board = boardOf([item('a', 200, 200), item('b', 200, 200)]);
    expect(placeAll(board)).toEqual([]);
    const [first, second] = board.placed;
    expect(first).toMatchObject({ x: 700, y: 700 });
    // Left and right cost the same; left wins.
    expect(second).toMatchObject({ x: 700 - GAP - 200, y: 700 });
  });
});

describe('placeAll', () => {
  it('places every piece, each exactly the gap from a neighbour', () => {
    const board = boardOf();
    expect(placeAll(board)).toEqual([]);
    expect(board.placed).toHaveLength(5);
    for (const a of board.placed) {
      const nearest = Math.min(...board.placed.filter((b) => b !== a).map((b) => separation(a, b)));
      expect(nearest).toBe(GAP);
    }
    // The large piece went down first, in the middle; the cluster is balanced about the axis.
    expect(board.placed[0]).toMatchObject({ x: 640, y: 640, w: 320 });
    expect(Math.abs(board.mx / board.area - 800)).toBeLessThan(80);
  });

  it('reports the piece that does not fit and every piece after it', () => {
    // 600 wide: the first piece starts from the left edge so the second fits beside it; the third cannot.
    const zone = rect(0, 0, 600, 400);
    const env = envOf([], zone);
    const items = [item('a', 320, 320), item('b', 160, 160), item('c', 400, 300), item('d', 10, 10)];
    const board = createBoard(env, choosePlan(env, items), variantOf(items.map(pieceOf), zone), 1e9);
    const left = placeAll(board);
    expect(left.map((p) => p.members[0]!.item.id)).toEqual(['c', 'd']);
    expect(board.placed.map((p) => p.x)).toEqual([0, 352]);
  });

  it('gives up when the budget runs out part-way', () => {
    const board = boardOf(frames, envOf(), {}, 40);
    const left = placeAll(board);
    expect(left.length).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(frames.length);
    expect(board.evaluations).toBe(0);
  });

  it('packs bottom-left when asked: lowest row first, from the left', () => {
    const zone = rect(0, 0, 600, 600);
    const env = envOf([], zone);
    const items = [item('a', 200, 200), item('b', 200, 200), item('c', 200, 200)];
    const board = createBoard(env, choosePlan(env, items), variantOf(items.map(pieceOf), zone, { bottomLeft: true }), 1e9);
    expect(placeAll(board)).toEqual([]);
    expect(board.placed.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [232, 0],
      [0, 232],
    ]);
  });

  it('builds around a centerpiece: nothing closer than its clearance, pieces on both sides', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const env = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const items = [item('a', 160, 320), item('b', 160, 320), item('c', 160, 160), item('d', 160, 160)];
    const plan = choosePlan(env, items);
    const side = { x: 640 - 32 - 160, y: 640, w: 320 + 64 + 320, h: 320 };
    const board = createBoard(env, plan, variantOf(items.map(pieceOf), side), 1e9);
    expect(placeAll(board)).toEqual([]);
    for (const p of board.placed) expect(separation(p, tv.rect)).toBeGreaterThanOrEqual(32);
    expect(board.placed.some((p) => p.x + p.w <= 640)).toBe(true);
    expect(board.placed.some((p) => p.x >= 960)).toBe(true);
    // The two tall pieces flank the TV at its clearance, level with it.
    expect(board.placed.slice(0, 2).map((p) => [p.x, p.y]).sort()).toEqual([
      [448, 640],
      [992, 640],
    ]);
  });
});
