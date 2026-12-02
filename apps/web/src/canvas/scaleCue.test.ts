import { describe, expect, it } from 'vitest';
import { clampCueX, cueShapes, cueX, defaultCueX, SCALE_CUE_KINDS, SCALE_CUE_SIZE, type CueShape } from './scaleCue';

const IN = 16;
const WALL = 144 * IN;

const extent = (shape: CueShape): { left: number; right: number; bottom: number; top: number } =>
  shape.kind === 'rect'
    ? { left: shape.x, right: shape.x + shape.w, bottom: shape.y, top: shape.y + shape.h }
    : { left: shape.cx - shape.rx, right: shape.cx + shape.rx, bottom: shape.cy - shape.ry, top: shape.cy + shape.ry };

describe('scale cue sizes', () => {
  it('is a 6 foot person and an 84 by 34 inch sofa', () => {
    expect(SCALE_CUE_SIZE.person.h).toBe(72 * IN);
    expect(SCALE_CUE_SIZE.sofa).toEqual({ w: 84 * IN, h: 34 * IN });
  });

  it.each(SCALE_CUE_KINDS)('the %s fills its box exactly and stands on the floor', (kind) => {
    const all = cueShapes(kind).map(extent);
    expect(Math.min(...all.map((e) => e.left))).toBe(0);
    expect(Math.max(...all.map((e) => e.right))).toBe(SCALE_CUE_SIZE[kind].w);
    expect(Math.min(...all.map((e) => e.bottom))).toBe(0);
    expect(Math.max(...all.map((e) => e.top))).toBe(SCALE_CUE_SIZE[kind].h);
  });

  it.each(SCALE_CUE_KINDS)('the %s is the same either side of its middle', (kind) => {
    const mid = SCALE_CUE_SIZE[kind].w / 2;
    const all = cueShapes(kind).map(extent);
    const mirrored = all.map((e) => ({ ...e, left: 2 * mid - e.right, right: 2 * mid - e.left }));
    const key = (e: { left: number; right: number; bottom: number; top: number }): string => `${e.left},${e.right},${e.bottom},${e.top}`;
    expect(mirrored.map(key).sort()).toEqual(all.map(key).sort());
  });

  it.each(SCALE_CUE_KINDS)('no corner of the %s is rounder than its rectangle allows', (kind) => {
    for (const shape of cueShapes(kind)) {
      if (shape.kind === 'rect') expect(shape.r).toBeLessThanOrEqual(Math.min(shape.w, shape.h) / 2);
    }
  });
});

describe('where a scale cue stands', () => {
  it('starts the person centred on the left third and the sofa in the middle', () => {
    expect(defaultCueX('person', WALL) + SCALE_CUE_SIZE.person.w / 2).toBe(WALL / 3);
    expect(defaultCueX('sofa', WALL) + SCALE_CUE_SIZE.sofa.w / 2).toBe(WALL / 2);
  });

  it('keeps the whole cue on the wall', () => {
    expect(clampCueX('person', -500, WALL)).toBe(0);
    expect(clampCueX('person', 1e9, WALL)).toBe(WALL - SCALE_CUE_SIZE.person.w);
    expect(clampCueX('person', 100.4, WALL)).toBe(100);
    expect(clampCueX('person', Number.NaN, WALL)).toBe(0);
  });

  it('centres a cue on a wall narrower than it is', () => {
    const narrow = 60 * IN;
    expect(clampCueX('sofa', 0, narrow)).toBe((narrow - SCALE_CUE_SIZE.sofa.w) / 2);
    expect(defaultCueX('sofa', narrow)).toBe((narrow - SCALE_CUE_SIZE.sofa.w) / 2);
    // A person on a wall narrower than a third of a person still starts on the wall.
    expect(defaultCueX('person', 30 * IN)).toBe(0);
  });

  it('uses the dragged position when there is one, held on the wall as it is now', () => {
    expect(cueX('person', null, WALL)).toBe(defaultCueX('person', WALL));
    expect(cueX('person', 320, WALL)).toBe(320);
    // The wall was made narrower since the cue was dragged.
    expect(cueX('person', 2000, 100 * IN)).toBe(100 * IN - SCALE_CUE_SIZE.person.w);
  });
});
