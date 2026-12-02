import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { arrangeAround, arrangeCluster, isValid, layBand, middleOut, seat, toFrames, type Spot } from '../src/salon/arrange';
import { shelve, type Size } from '../src/salon/bands';
import type { PlacedItem } from '../src/salon/blocks';
import { boundsOf, top } from '../src/salon/box';
import { choosePlan, type Plan } from '../src/salon/plan';
import { envOf, GAP, IN, item, obstacle, SQUARE } from './salon.helpers';

const size = (w: number, h: number): Size => ({ w, h });
const at = (spots: readonly Spot[], id: number): Spot => spots.find((s) => s.id === id)!;

describe('middleOut', () => {
  it('puts the first in the middle and the rest alternately either side', () => {
    expect(middleOut([1, 2, 3, 4, 5], true)).toEqual([5, 3, 1, 2, 4]);
    expect(middleOut([1, 2, 3, 4, 5], false)).toEqual([4, 2, 1, 3, 5]);
    expect(middleOut([], true)).toEqual([]);
  });
});

describe('layBand', () => {
  // A 200-wide band: a 200 x 300, a 100 x 100 and a pair of 84 x 60 side by side (84 + 32 + 84 = 200).
  const sizes = [size(200, 300), size(100, 100), size(84, 60), size(84, 60)];
  const band = shelve(sizes, [0, 1, 2, 3], GAP, 2);

  it('stacks the shelves the gap apart, largest in the middle, and sets shelf-mates the gap apart', () => {
    const out: Spot[] = [];
    layBand(band, sizes, GAP, 2, 1000, 500, 0, -1, out);
    // Bottom to top: the 100 x 100 (the smallest shelf), the 200 x 300, the pair.
    expect(at(out, 1)).toEqual({ id: 1, x: 1050, y: 500 });
    expect(at(out, 0)).toEqual({ id: 0, x: 1000, y: 632 });
    expect(at(out, 2)).toEqual({ id: 2, x: 1000, y: 964 });
    expect(at(out, 3)).toEqual({ id: 3, x: 1116, y: 964 });
  });

  it('pushes a narrow shelf to either edge, and puts the anchor shelf in the middle', () => {
    const low: Spot[] = [];
    layBand(band, sizes, GAP, 2, 0, 0, -1, -1, low);
    expect(at(low, 1).x).toBe(0);
    const high: Spot[] = [];
    layBand(band, sizes, GAP, 2, 0, 0, 1, 1, high);
    expect(at(high, 1).x).toBe(100);
    // Frame 1 is the anchor: its shelf is in the middle, the 200 x 300 above it, the pair below.
    expect(at(high, 1).y).toBe(92);
    expect(at(high, 0).y).toBe(224);
  });

  it('centers a short frame on its shelf', () => {
    const mixed = [size(200, 100), size(84, 100), size(84, 80)];
    const out: Spot[] = [];
    layBand(shelve(mixed, [0, 1, 2], GAP, 2), mixed, GAP, 2, 0, 0, 0, -1, out);
    expect(at(out, 2).y - at(out, 1).y).toBe(10);
  });
});

describe('arrangeCluster', () => {
  const sizes = [size(200, 300), size(100, 200), size(100, 200), size(160, 100)];
  const bands = [shelve(sizes, [1, 3], GAP, 2), shelve(sizes, [0], GAP, 2), shelve(sizes, [2], GAP, 2)];

  it('puts the anchor band in the middle, the bands the gap apart and centered on one line', () => {
    const out = arrangeCluster(bands, sizes, GAP, 2, 0, true, false);
    // Lengths: 332 (frames 1 and 3), 300 (the anchor), 200. Longest goes after the anchor when `anchorRight`.
    expect(at(out, 2).x).toBe(0);
    expect(at(out, 0).x).toBe(132);
    expect(at(out, 3).x).toBe(364);
    expect(at(out, 0).y).toBe(16);
    expect(at(out, 2).y).toBe(66);
    expect(arrangeCluster(bands, sizes, GAP, 2, 0, false, false).map((s) => s.id)).toContain(0);
    expect(at(arrangeCluster(bands, sizes, GAP, 2, 0, false, false), 3).x).toBe(0);
  });

  it('when `inward`, sets narrow shelves against the side that faces the anchor band', () => {
    const centered = arrangeCluster(bands, sizes, GAP, 2, 0, true, false);
    const inward = arrangeCluster(bands, sizes, GAP, 2, 0, true, true);
    // Frame 1 (100 wide in a 160-wide band right of the anchor) moves from centered to the band's left edge.
    expect(at(centered, 1).x).toBe(364 + 30);
    expect(at(inward, 1).x).toBe(364);
    // A band left of the anchor is flat on its right.
    const left = arrangeCluster([shelve(sizes, [1, 3], GAP, 2), shelve(sizes, [0], GAP, 2)], sizes, GAP, 2, 0, false, true);
    expect(at(left, 1).x).toBe(60);
  });
});

describe('arrangeAround', () => {
  const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
  const env = envOf([tv], SQUARE, { anchorY: 50 * IN });
  const sizes = [size(160, 320), size(160, 200), size(120, 100), size(100, 120), size(100, 100)];
  const flipped = sizes.map((s) => size(s.h, s.w));
  const plan = choosePlan(env, [item('a', 160, 320)]);
  const center = plan.center!;

  it('stands columns against the keep-out, centered on the given height, longest nearest', () => {
    const parts = { left: [shelve(sizes, [1], GAP, 2), shelve(sizes, [0], GAP, 2)], right: [shelve(sizes, [2, 3], GAP, 2)], above: null };
    const out = arrangeAround(env, center, 800, parts, sizes, flipped);
    expect(at(out, 0)).toEqual({ id: 0, x: 640 - 32 - 160, y: 640 });
    expect(at(out, 1)).toEqual({ id: 1, x: 640 - 32 - 160 - 32 - 160, y: 700 });
    // Right of the TV, narrow shelves sit against it.
    expect(at(out, 2).x).toBe(960 + 32);
    expect(at(out, 3).x).toBe(960 + 32);
    expect(isValid(toFrames(out, sizes.map((s, i) => item(`p${i}`, s.w, s.h)), false), env)).toBe(true);
  });

  it('lays the row above along the keep-out top, centered on the obstacle, flat on its bottom', () => {
    const parts = { left: [shelve(sizes, [0], GAP, 2)], right: [shelve(sizes, [1], GAP, 2)], above: shelve(flipped, [2, 3, 4], GAP, 2) };
    const out = arrangeAround(env, center, 800, parts, sizes, flipped);
    const row = [2, 3, 4].map((id) => at(out, id));
    for (const s of row) expect(s.y).toBe(960 + 32);
    // 120 + 32 + 100 + 32 + 100 = 384 long, centered on x = 800.
    expect(Math.min(...row.map((s) => s.x))).toBe(800 - 192);
    expect(isValid(toFrames(out, sizes.map((s, i) => item(`p${i}`, s.w, s.h)), false), env)).toBe(true);
  });

  it('lifts the row above over a column that reaches into it', () => {
    const wide = [size(160, 500), size(600, 100)];
    const flippedWide = wide.map((s) => size(s.h, s.w));
    const parts = { left: [shelve(wide, [0], GAP, 2)], right: [], above: shelve(flippedWide, [1], GAP, 2) };
    const out = arrangeAround(env, center, 800, parts, wide, flippedWide);
    // The column tops out at 1050; the 600-long row spans it, so it sits a gap above that, not on the keep-out.
    expect(at(out, 0).y).toBe(550);
    expect(at(out, 1).y).toBe(1050 + 32);
  });
});

describe('toFrames and isValid', () => {
  const items = [item('a', 100, 200), item('b', 100, 100)];

  it('turns spots into frames, swapping axes for a flipped layout', () => {
    const spots = [
      { id: 0, x: 10, y: 20 },
      { id: 1, x: 150, y: 20 },
    ];
    expect(toFrames(spots, items, false)).toEqual([
      { item: items[0], x: 10, y: 20, w: 100, h: 200 },
      { item: items[1], x: 150, y: 20, w: 100, h: 100 },
    ]);
    expect(toFrames(spots, items, true)[1]).toEqual({ item: items[1], x: 20, y: 150, w: 100, h: 100 });
  });

  it('checks the zone, the obstacles and the gap', () => {
    const env = envOf([obstacle('o', rect(500, 500, 100, 100), 20)]);
    const frame = (x: number, y: number): PlacedItem => ({ item: items[1]!, x, y, w: 100, h: 100 });
    expect(isValid([frame(0, 0), frame(132, 0)], env)).toBe(true);
    expect(isValid([frame(0, 0), frame(130, 0)], env)).toBe(false);
    expect(isValid([frame(-2, 0)], env)).toBe(false);
    expect(isValid([frame(382, 500)], env)).toBe(false);
    expect(isValid([frame(380, 500)], env)).toBe(true);
    expect(isValid([], env)).toBe(true);
  });
});

describe('seat', () => {
  const frames: PlacedItem[] = [
    { item: item('a', 200, 200), x: 0, y: 0, w: 200, h: 200 },
    { item: item('b', 200, 200), x: 232, y: 0, w: 200, h: 200 },
  ];
  const plan = (region = SQUARE): Plan => ({ mode: 'region', region, axisX: 800, anchorY: 800, center: null });

  it('centers the cluster on the axis at the anchor height', () => {
    const seated = seat(frames, envOf(), plan())!;
    const bb = boundsOf(seated)!;
    expect(bb).toEqual({ x: 800 - 216, y: 700, w: 432, h: 200 });
  });

  it('keeps it inside the region, and gives up when it is too big or there is nothing to seat', () => {
    const corner = rect(0, 0, 500, 300);
    expect(boundsOf(seat(frames, envOf(), plan(corner))!)).toEqual({ x: 68, y: 100, w: 432, h: 200 });
    expect(seat(frames, envOf(), plan(rect(0, 0, 400, 300)))).toBeNull();
    expect(seat(frames, envOf(), plan(rect(0, 0, 500, 100)))).toBeNull();
    expect(seat([], envOf(), plan())).toBeNull();
  });

  it('slides the shorter way, up or down, off a small obstacle', () => {
    // A switch whose keep-out (740..860) crosses the cluster's lower part (700..900): up is 160, down is 140 + ...
    const low = envOf([obstacle('switch', rect(780, 760, 40, 60), 20)]);
    const up = seat(frames, low, plan())!;
    expect(boundsOf(up)!.y).toBe(840);
    const high = envOf([obstacle('switch', rect(780, 820, 40, 60), 20)]);
    const down = seat(frames, high, plan())!;
    expect(top(boundsOf(down)!)).toBe(800);
    for (const [seated, env] of [[up, low], [down, high]] as const) expect(isValid(seated, env)).toBe(true);
  });

  it('gives up when neither way is clear, and never slides sideways', () => {
    const boxedIn = envOf([obstacle('switch', rect(780, 760, 40, 60), 20)]);
    expect(seat(frames, boxedIn, plan(rect(0, 640, 1600, 320)))).toBeNull();
  });
});
