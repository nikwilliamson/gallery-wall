/**
 * Blocks: small frames packed together so none is left to dangle.
 *
 * A frame is "small" when its area is under a quarter of the largest frame's.
 * Placed one at a time, small frames end up wherever a hole is left, each on
 * its own. Instead they are paired up front, side by side ('row', nearest
 * heights together) or stacked ('column', nearest widths together), exactly
 * the gap apart and centered on each other, and each pair is then packed as if
 * it were one frame. With six or more small frames the pairs pair up again the
 * other way into two-by-two blocks. An odd one out stays single.
 *
 * The packer works on `Piece`s: a piece is a single frame or a block. A block
 * carries its members' offsets from its own left/bottom corner, so turning a
 * placed block back into frames is one addition per member. Offsets are on the
 * quantum grid, and members sit at least the gap apart, so a block placed on
 * the grid at a valid spot yields valid frames on the grid.
 */
import type { LayoutItem } from '../types';
import { ceilQ, floorQ } from './box';
import { QUAD_BLOCKS_FROM, SMALL_FRAME_SHARE } from './tuning';

/** One frame of a piece, by its offset from the piece's left/bottom corner. */
export interface Member {
  readonly item: LayoutItem;
  readonly dx: number;
  readonly dy: number;
}

/** What the packer places: one frame, or a block of small frames that moves as one. */
export interface Piece {
  readonly w: number;
  readonly h: number;
  readonly members: readonly Member[];
}

export type Pairing = 'row' | 'column' | 'none';

export const pieceOf = (item: LayoutItem): Piece => ({ w: item.w, h: item.h, members: [{ item, dx: 0, dy: 0 }] });

const shifted = (p: Piece, dx: number, dy: number): Member[] =>
  p.members.map((m) => ({ item: m.item, dx: m.dx + dx, dy: m.dy + dy }));

/** Two pieces the gap apart, side by side ('row') or stacked ('column'), centered on each other. */
export function join(a: Piece, b: Piece, dir: 'row' | 'column', gap: number, q: number): Piece {
  if (dir === 'row') {
    const dx = ceilQ(a.w + gap, q);
    const h = Math.max(a.h, b.h);
    return {
      w: dx + b.w,
      h,
      members: [...shifted(a, 0, floorQ((h - a.h) / 2, q)), ...shifted(b, dx, floorQ((h - b.h) / 2, q))],
    };
  }
  const dy = ceilQ(a.h + gap, q);
  const w = Math.max(a.w, b.w);
  return {
    w,
    h: dy + b.h,
    members: [...shifted(a, floorQ((w - a.w) / 2, q), 0), ...shifted(b, floorQ((w - b.w) / 2, q), dy)],
  };
}

/** Joins neighbours two by two; an odd last piece is passed through. */
function pairUp(pieces: readonly Piece[], dir: 'row' | 'column', gap: number, q: number): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i + 1 < pieces.length; i += 2) out.push(join(pieces[i]!, pieces[i + 1]!, dir, gap, q));
  if (pieces.length % 2 === 1) out.push(pieces[pieces.length - 1]!);
  return out;
}

/**
 * The items as pieces: large frames one each, in input order, then the small
 * frames in blocks. 'none' makes every frame its own piece.
 */
export function toPieces(items: readonly LayoutItem[], pairing: Pairing, gap: number, q: number): Piece[] {
  let maxArea = 0;
  for (const it of items) maxArea = Math.max(maxArea, it.w * it.h);
  const isSmall = (it: LayoutItem): boolean => it.w * it.h < SMALL_FRAME_SHARE * maxArea;
  const small = items.filter(isSmall);
  if (pairing === 'none' || small.length < 2) return items.map(pieceOf);

  // Similar frames end up in the same block: by height for rows, by width for columns.
  small.sort((a, b) => (pairing === 'row' ? b.h - a.h || b.w - a.w : b.w - a.w || b.h - a.h));
  let blocks = pairUp(small.map(pieceOf), pairing, gap, q);
  if (small.length >= QUAD_BLOCKS_FROM) {
    const pairs = blocks.filter((b) => b.members.length === 2);
    const single = blocks.filter((b) => b.members.length !== 2);
    blocks = [...pairUp(pairs, pairing === 'row' ? 'column' : 'row', gap, q), ...single];
  }
  return [...items.filter((it) => !isSmall(it)).map(pieceOf), ...blocks];
}

/** A frame at its final position. */
export interface PlacedItem {
  readonly item: LayoutItem;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A placed piece turned back into its frames. */
export function framesOf(piece: Piece, x: number, y: number): PlacedItem[] {
  return piece.members.map((m) => ({ item: m.item, x: x + m.dx, y: y + m.dy, w: m.item.w, h: m.item.h }));
}
