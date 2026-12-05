import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { choosePanels } from '../src/fill/panels';
import { sharePieces } from '../src/look/share';
import type { LayoutItem, Obstacle } from '../src/types';
import { FILL_WALLS } from './fillHarness';

const GAP = sx(32);
const piece = (id: string, wIn: number, hIn: number): LayoutItem => ({ id, w: sx(wIn * 16), h: sx(hIn * 16) });
const wall = (name: string) => FILL_WALLS.find((w) => w.name === name)!;

const window = wall('window');
const plain = wall('example-room');
const tv: Obstacle = { id: 'tv', rect: rect(2936, 462, 778, 446), clearance: sx(96), role: 'piece' };
const room = { zone: plain.spaces[0]!.rect, obstacles: [...plain.obstacles, tv] };

const SIZES: readonly [number, number][] = [[8, 10], [11, 14], [16, 20], [24, 30], [12, 12], [10, 8]];
const mixed = (n: number): LayoutItem[] => Array.from({ length: n }, (_, i) => piece(`p${i}`, ...SIZES[i % SIZES.length]!));

describe('sharePieces', () => {
  it('keeps a few pieces as one group in the largest clear panel', () => {
    const zone = window.spaces[0]!.rect;
    const items = [1, 2, 3, 4].map((i) => piece(`p${i}`, 16, 20));
    const share = sharePieces(items, window.obstacles, zone, GAP);
    const largest = choosePanels(zone, window.obstacles, sx(16 * 16) + 2 * GAP, GAP)[0]!;
    expect(share).toEqual({ kind: 'one', region: largest });
  });

  it('spreads pieces that need the whole wall over its panels, in proportion to clear area', () => {
    const items = mixed(40);
    const share = sharePieces(items, room.obstacles, room.zone, GAP);
    if (share.kind !== 'spread') throw new Error('expected a spread');
    const ids = share.shares.flat().map((i) => i.id).sort();
    expect(ids).toEqual(items.map((i) => i.id).sort());
    const pieceArea = (s: readonly LayoutItem[]): number => s.reduce((a, i) => a + i.w * i.h, 0);
    const totalPieces = pieceArea(items);
    const totalClear = share.panels.reduce((a, p) => a + p.w * p.h, 0);
    share.panels.forEach((p, k) => {
      const have = (pieceArea(share.shares[k]!) / totalPieces) * 100;
      const want = ((p.w * p.h) / totalClear) * 100;
      expect(Math.abs(have - want)).toBeLessThanOrEqual(15);
      for (const i of share.shares[k]!) {
        expect(i.w).toBeLessThanOrEqual(p.w);
        expect(i.h).toBeLessThanOrEqual(p.h);
      }
    });
  });

  it('sends a piece too large for every panel to the whole region', () => {
    const big = piece('big', 48, 40);
    const items = [big, ...mixed(40)];
    const panels = choosePanels(room.zone, room.obstacles, sx(8 * 16) + 2 * GAP, GAP);
    expect(panels.some((p) => big.w <= p.w && big.h <= p.h)).toBe(false);
    const share = sharePieces(items, room.obstacles, room.zone, GAP);
    if (share.kind !== 'spread') throw new Error('expected a spread');
    const k = share.shares.findIndex((s) => s.some((i) => i.id === 'big'));
    expect(k).toBeGreaterThanOrEqual(0);
    expect(share.panels[k]).toEqual(room.zone);
    expect(share.shares.flat()).toHaveLength(items.length);
  });

  it('is the same for the same pieces in any order', () => {
    const items = mixed(40);
    expect(sharePieces([...items].reverse(), room.obstacles, room.zone, GAP)).toEqual(sharePieces(items, room.obstacles, room.zone, GAP));
  });
});
