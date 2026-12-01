import { rect, sx, type Rect } from '@salon/geometry';
import type { LayoutItem, Obstacle } from './types';

export interface LayoutFixture {
  readonly name: string;
  readonly wall: Rect;
  readonly zone: Rect;
  readonly obstacles: Obstacle[];
  readonly items: LayoutItem[];
}

const IN = 16;
const sized = (prefix: string, sizes: ReadonlyArray<readonly [number, number]>): LayoutItem[] =>
  sizes.map(([w, h], i) => ({ id: `${prefix}${i + 1}`, w: sx(w * IN), h: sx(h * IN) }));

/**
 * The v0 gate wall: 12' x 8', a door at the left, a light switch beside it and
 * a supply vent high on the wall. The switch and the vent sit inside the zone.
 */
const wall = rect(0, 0, 144 * IN, 96 * IN);
const zone = rect(50 * IN, 21 * IN, 91 * IN, 72 * IN); // centered on 57"
const obstacles: Obstacle[] = [
  { id: 'door', rect: rect(5 * IN, 0, 42 * IN, 83 * IN), clearance: sx(3 * IN) }, // 36" door + 3" casing
  { id: 'switch', rect: rect(52 * IN, 46 * IN, 44, 72), clearance: sx(3 * IN) }, // 2 3/4" x 4 1/2" plate
  { id: 'vent', rect: rect(100 * IN, 84 * IN, 12 * IN, 6 * IN), clearance: sx(3 * IN) },
];

export const gateWallEqual: LayoutFixture = {
  name: 'Gate wall, 12 equal 8x10 frames',
  wall,
  zone,
  obstacles,
  items: sized('f', Array.from({ length: 12 }, () => [8, 10] as const)),
};

export const gateWallMixed: LayoutFixture = {
  name: 'Gate wall, 12 mixed frames',
  wall,
  zone,
  obstacles,
  items: sized('m', [
    [16, 20], [11, 14], [11, 14], [8, 10], [8, 10], [8, 10],
    [5, 7], [5, 7], [12, 12], [10, 8], [14, 11], [7, 5],
  ]),
};

export const gateWallMixedMedium: LayoutFixture = {
  name: 'Gate wall, 12 mixed frames up to 11x14',
  wall,
  zone,
  obstacles,
  items: sized('n', [
    [11, 14], [11, 14], [14, 11], [8, 10], [8, 10], [8, 10],
    [5, 7], [5, 7], [12, 12], [10, 8], [10, 8], [7, 5],
  ]),
};

export const gateWallSmall: LayoutFixture = {
  name: 'Gate wall, 12 small 5x7 frames',
  wall,
  zone,
  obstacles,
  items: sized('s', Array.from({ length: 12 }, () => [5, 7] as const)),
};

export const fixtures: LayoutFixture[] = [gateWallEqual, gateWallMixed, gateWallMixedMedium, gateWallSmall];
