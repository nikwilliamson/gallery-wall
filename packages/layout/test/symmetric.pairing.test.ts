import { describe, expect, it } from 'vitest';
import type { LayoutItem } from '../src';
import { centerColumn, pairUp, stackHeight } from '../src/symmetric/pairing';
import { item } from './salon.helpers';

const ids = (items: readonly LayoutItem[]): string[] => items.map((it) => it.id);
const keyed = (id: string, w: number, h: number, pairKey: string): LayoutItem => ({ ...item(id, w, h), pairKey });

describe('pairUp', () => {
  it('pairs pieces of exactly the same size, the earlier one on the left', () => {
    const { pairs, singles } = pairUp([item('a', 160, 200), item('b', 128, 160), item('c', 160, 200), item('d', 128, 160)]);
    expect(pairs.map((p) => [p.left.id, p.right.id, p.w, p.h])).toEqual([
      ['a', 'c', 160, 200],
      ['b', 'd', 128, 160],
    ]);
    expect(singles).toEqual([]);
  });

  it('does not pair a piece with its own size turned on its side', () => {
    const { pairs, singles } = pairUp([item('a', 160, 200), item('b', 200, 160)]);
    expect(pairs).toEqual([]);
    expect(ids(singles)).toEqual(['a', 'b']);
  });

  it('makes floor(n / 2) pairs of n equal pieces and leaves the last one single', () => {
    const five = pairUp(Array.from({ length: 5 }, (_, i) => item(`f${i}`, 128, 160)));
    expect(five.pairs.map((p) => [p.left.id, p.right.id])).toEqual([
      ['f0', 'f1'],
      ['f2', 'f3'],
    ]);
    expect(ids(five.singles)).toEqual(['f4']);
  });

  it('returns pairs and singles largest first: by area, then height, then input order', () => {
    const { pairs, singles } = pairUp([
      item('small1', 80, 112),
      item('wide', 200, 160),
      item('tall', 160, 200),
      item('big1', 256, 320),
      item('small2', 80, 112),
      item('big2', 256, 320),
      item('first', 100, 100),
      item('second', 100, 100),
      item('third', 100, 100),
      item('other', 50, 200),
    ]);
    expect(pairs.map((p) => p.left.id)).toEqual(['big1', 'first', 'small1']);
    // 'tall' and 'wide' have the same area: the taller one first. 'third' and 'other' have equal area too.
    expect(ids(singles)).toEqual(['tall', 'wide', 'other', 'third']);
  });

  it('pairs keyed pieces only with the same key, and only when the sizes are equal', () => {
    const { pairs, singles } = pairUp([
      keyed('a1', 128, 160, 'A'),
      keyed('b1', 128, 160, 'B'),
      item('plain', 128, 160),
      keyed('a2', 128, 160, 'A'),
      keyed('b2', 130, 160, 'B'),
    ]);
    expect(pairs.map((p) => [p.left.id, p.right.id])).toEqual([['a1', 'a2']]);
    expect(ids(singles)).toEqual(['b2', 'b1', 'plain']);
  });

  it('copes with no pieces and with one', () => {
    expect(pairUp([])).toEqual({ pairs: [], singles: [] });
    expect(ids(pairUp([item('only', 10, 10)]).singles)).toEqual(['only']);
  });
});

describe('centerColumn', () => {
  const [a, b, c] = [item('a', 256, 320), item('b', 192, 192), item('c', 160, 128)];

  it('is empty, the anchor alone, or two with the larger on top', () => {
    expect(centerColumn([])).toEqual([]);
    expect(ids(centerColumn([a!]))).toEqual(['a']);
    expect(ids(centerColumn([a!, b!]))).toEqual(['a', 'b']);
  });

  it('puts the largest of three in the middle', () => {
    expect(ids(centerColumn([a!, b!, c!]))).toEqual(['b', 'a', 'c']);
  });
});

describe('stackHeight', () => {
  it('adds a gap between pieces, not around them', () => {
    expect(stackHeight([], 32)).toBe(0);
    expect(stackHeight([{ h: 100 }], 32)).toBe(100);
    expect(stackHeight([{ h: 100 }, { h: 50 }, { h: 10 }], 32)).toBe(224);
  });
});
