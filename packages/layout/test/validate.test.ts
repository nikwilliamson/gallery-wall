import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createRng, validatePlacements, type LayoutItem, type Obstacle } from '../src';

const zone = rect(0, 0, 1600, 800);
const items: LayoutItem[] = [
  { id: 'a', w: sx(160), h: sx(160) },
  { id: 'b', w: sx(160), h: sx(160) },
];
const gap = sx(32);

describe('validatePlacements', () => {
  it('accepts items exactly one gap apart', () => {
    const placements = [
      { id: 'a', x: sx(0), y: sx(0) },
      { id: 'b', x: sx(192), y: sx(0) },
    ];
    expect(validatePlacements(items, placements, [], zone, gap)).toEqual([]);
  });

  it('reports an overlap and a too-small gap as item-gap', () => {
    const overlap = [
      { id: 'a', x: sx(0), y: sx(0) },
      { id: 'b', x: sx(100), y: sx(0) },
    ];
    expect(validatePlacements(items, overlap, [], zone, gap)).toEqual([
      { kind: 'item-gap', a: 'a', b: 'b', separation: -60 },
    ]);
    const tight = [
      { id: 'a', x: sx(0), y: sx(0) },
      { id: 'b', x: sx(176), y: sx(0) },
    ];
    expect(validatePlacements(items, tight, [], zone, gap)).toEqual([
      { kind: 'item-gap', a: 'a', b: 'b', separation: 16 },
    ]);
  });

  it('reports placements outside the zone, missing items and unknown ids', () => {
    const placements = [
      { id: 'a', x: sx(1500), y: sx(0) },
      { id: 'zzz', x: sx(0), y: sx(0) },
    ];
    expect(validatePlacements(items, placements, [], zone, gap).map((v) => v.kind).sort()).toEqual([
      'missing',
      'outside-zone',
      'unknown',
    ]);
  });

  it('enforces obstacle clearance', () => {
    const switchPlate: Obstacle = { id: 'switch', rect: rect(400, 0, 44, 72), clearance: sx(48) };
    const placements = [
      { id: 'a', x: sx(208), y: sx(0) }, // right edge at 368: 32 from the switch, needs 48
      { id: 'b', x: sx(492), y: sx(0) }, // left edge 48 past the switch's right edge at 444
    ];
    expect(validatePlacements(items, placements, [switchPlate], zone, gap)).toEqual([
      { kind: 'obstacle-clearance', id: 'a', obstacle: 'switch', separation: 32 },
    ]);
  });
});

describe('createRng', () => {
  it('is reproducible per seed and differs across seeds', () => {
    const seq = (seed: number) => {
      const r = createRng(seed);
      return [r.next(), r.next(), r.int(100)];
    };
    expect(seq(7)).toEqual(seq(7));
    expect(seq(7)).not.toEqual(seq(8));
  });
});
