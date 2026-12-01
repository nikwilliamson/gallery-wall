import { describe, expect, it } from 'vitest';
import { framesOf, join, pieceOf, toPieces, type Piece } from '../src/salon/blocks';
import { separation } from '../src/salon/box';
import { item } from './salon.helpers';

const ids = (p: Piece): string[] => p.members.map((m) => m.item.id);

describe('join', () => {
  const a = pieceOf(item('a', 80, 112));
  const b = pieceOf(item('b', 112, 80));

  it('puts two pieces side by side, the gap apart, centered on each other', () => {
    const row = join(a, b, 'row', 32, 2);
    expect([row.w, row.h]).toEqual([80 + 32 + 112, 112]);
    expect(row.members).toEqual([
      { item: a.members[0]!.item, dx: 0, dy: 0 },
      { item: b.members[0]!.item, dx: 112, dy: 16 },
    ]);
  });

  it('stacks two pieces, the gap apart, centered on each other', () => {
    const column = join(a, b, 'column', 32, 2);
    expect([column.w, column.h]).toEqual([112, 112 + 32 + 80]);
    expect(column.members.map((m) => [m.dx, m.dy])).toEqual([
      [16, 0],
      [0, 144],
    ]);
  });

  it('rounds offsets to the quantum without closing the gap', () => {
    const row = join(pieceOf(item('a', 81, 100)), pieceOf(item('b', 80, 95)), 'row', 33, 4);
    const [first, second] = row.members;
    expect(second!.dx).toBe(116); // 81 + 33 = 114, rounded up
    expect(second!.dy).toBe(0); // (100 - 95) / 2 = 2.5, rounded down to the grid
    expect(first!.dx).toBe(0);
    expect(row.w).toBe(196);
  });
});

describe('toPieces', () => {
  const big = item('big', 256, 320); // area 81,920: small is under 20,480
  const mid = item('mid', 176, 224);
  const smalls = [item('s1', 80, 112), item('s2', 112, 80), item('s3', 80, 112), item('s4', 96, 96)];

  it("makes every frame its own piece for 'none'", () => {
    const pieces = toPieces([big, ...smalls], 'none', 32, 2);
    expect(pieces.map(ids)).toEqual([['big'], ['s1'], ['s2'], ['s3'], ['s4']]);
  });

  it('leaves the frames alone when fewer than two are small', () => {
    expect(toPieces([big, mid, smalls[0]!], 'row', 32, 2).map(ids)).toEqual([['big'], ['mid'], ['s1']]);
    expect(toPieces([big], 'column', 32, 2).map(ids)).toEqual([['big']]);
  });

  it('pairs small frames of similar height side by side for rows', () => {
    const pieces = toPieces([smalls[0]!, big, smalls[1]!, mid, smalls[2]!, smalls[3]!], 'row', 32, 2);
    // Large frames first in input order, then the blocks: tallest small frames together.
    expect(pieces.map(ids)).toEqual([['big'], ['mid'], ['s1', 's3'], ['s4', 's2']]);
    expect(pieces[2]).toMatchObject({ w: 80 + 32 + 80, h: 112 });
  });

  it('pairs small frames of similar width in a stack for columns', () => {
    const pieces = toPieces([big, ...smalls], 'column', 32, 2);
    expect(pieces.map(ids)).toEqual([['big'], ['s2', 's4'], ['s1', 's3']]);
    expect(pieces[1]).toMatchObject({ w: 112, h: 80 + 32 + 96 });
  });

  it('keeps an odd small frame single', () => {
    const pieces = toPieces([big, ...smalls.slice(0, 3)], 'row', 32, 2);
    expect(pieces.map(ids)).toEqual([['big'], ['s1', 's3'], ['s2']]);
  });

  it('pairs the pairs into two-by-two blocks from six small frames', () => {
    const six = [...smalls, item('s5', 80, 112), item('s6', 112, 80), item('s7', 64, 64)];
    const pieces = toPieces([big, ...six], 'row', 32, 2);
    // Three row pairs and one single: the first two pairs stack, the third stays, then the single.
    expect(pieces.map((p) => p.members.length)).toEqual([1, 4, 2, 1]);
    const quad = pieces[1]!;
    expect(ids(quad)).toEqual(['s1', 's3', 's5', 's4']);
  });

  it('keeps block members at least the gap apart and on the grid', () => {
    const six = [...smalls, item('s5', 81, 113), item('s6', 111, 79)];
    for (const pairing of ['row', 'column'] as const) {
      for (const [gap, q] of [[32, 2], [33, 4], [0, 1], [7, 2]] as const) {
        for (const piece of toPieces([big, ...six], pairing, gap, q)) {
          const frames = framesOf(piece, 1000, 2000);
          for (const f of frames) {
            expect((f.x - 1000) % q).toBe(0);
            expect((f.y - 2000) % q).toBe(0);
            expect(f.x).toBeGreaterThanOrEqual(1000);
            expect(f.y).toBeGreaterThanOrEqual(2000);
            expect(f.x + f.w).toBeLessThanOrEqual(1000 + piece.w);
            expect(f.y + f.h).toBeLessThanOrEqual(2000 + piece.h);
          }
          for (const a of frames) for (const b of frames) if (a !== b) expect(separation(a, b)).toBeGreaterThanOrEqual(gap);
        }
      }
    }
  });
});

describe('framesOf', () => {
  it('turns a placed block back into its frames', () => {
    const block = join(pieceOf(item('a', 80, 112)), pieceOf(item('b', 112, 80)), 'row', 32, 2);
    expect(framesOf(block, 100, 200).map((f) => [f.item.id, f.x, f.y, f.w, f.h])).toEqual([
      ['a', 100, 200, 80, 112],
      ['b', 212, 216, 112, 80],
    ]);
  });
});
