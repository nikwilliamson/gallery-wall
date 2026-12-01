import { describe, expect, it } from 'vitest';
import type { Box } from '../src/salon/box';
import { canonicalKey, similarity } from '../src/salon/canonical';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const layout = [box(0, 0, 200, 100), box(232, 0, 100, 100), box(0, 132, 100, 60), box(132, 132, 200, 60)];
const mirrorX = (frames: Box[], width: number): Box[] => frames.map((b) => box(width - b.x - b.w, b.y, b.w, b.h));
const mirrorY = (frames: Box[], height: number): Box[] => frames.map((b) => box(b.x, height - b.y - b.h, b.w, b.h));
const move = (frames: Box[], dx: number, dy: number): Box[] => frames.map((b) => box(b.x + dx, b.y + dy, b.w, b.h));

describe('canonicalKey', () => {
  it('is empty for no frames', () => {
    expect(canonicalKey([])).toBe('');
  });

  it('ignores where the cluster is, the order of the frames and which equal frame is where', () => {
    const key = canonicalKey(layout);
    expect(canonicalKey(move(layout, 517, -90))).toBe(key);
    expect(canonicalKey([...layout].reverse())).toBe(key);
  });

  it('ignores mirror images', () => {
    const key = canonicalKey(layout);
    expect(canonicalKey(mirrorX(layout, 332))).toBe(key);
    expect(canonicalKey(mirrorY(layout, 192))).toBe(key);
    expect(canonicalKey(mirrorY(mirrorX(layout, 332), 192))).toBe(key);
  });

  it('tells apart layouts that differ by one moved frame or one changed size', () => {
    const key = canonicalKey(layout);
    expect(canonicalKey([...layout.slice(0, 3), box(132, 134, 200, 60)])).not.toBe(key);
    expect(canonicalKey([...layout.slice(0, 3), box(132, 132, 200, 58)])).not.toBe(key);
    // Swapping two frames of different sizes is a different picture.
    expect(canonicalKey([box(0, 0, 100, 100), box(132, 0, 200, 100), layout[2]!, layout[3]!])).not.toBe(key);
  });
});

describe('similarity', () => {
  it('is 1 for the same layout, moved or mirrored', () => {
    expect(similarity(layout, layout, 0)).toBe(1);
    expect(similarity(layout, move(layout, 40, 900), 0)).toBe(1);
    expect(similarity(layout, mirrorX(layout, 332), 0)).toBe(1);
    expect(similarity(layout, mirrorY(mirrorX(layout, 332), 192), 0)).toBe(1);
  });

  it('is the share of frame area that stays in place', () => {
    // The 100 x 100 frame (10,000 of 48,000) is somewhere else entirely; the cluster box is unchanged.
    const other = [layout[0]!, box(232, 40, 100, 100), layout[2]!, layout[3]!, box(332, 192, 0, 0)];
    const base = [...layout, box(332, 192, 0, 0)];
    expect(similarity(base, other, 10)).toBeCloseTo(38000 / 48000, 10);
    // Within the tolerance it counts as in place.
    expect(similarity(base, other, 40)).toBe(1);
  });

  it('needs the same size, not just the same spot', () => {
    const resized = [box(0, 0, 200, 100), box(232, 0, 100, 100), box(0, 132, 100, 60), box(132, 132, 190, 60), box(322, 132, 10, 60)];
    expect(similarity(layout, resized, 20)).toBeCloseTo(36000 / 48000, 10);
  });

  it('is 0 against nothing and 1 between layouts of no area', () => {
    expect(similarity([], layout, 5)).toBe(0);
    expect(similarity(layout, [], 5)).toBe(0);
    expect(similarity([box(0, 0, 0, 5)], [box(9, 9, 0, 5)], 0)).toBe(1);
  });
});
