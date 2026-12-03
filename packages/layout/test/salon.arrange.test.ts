import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { salonRoomTvEight } from '../src';
import { arrangeAround, arrangeCluster, bandOrder, isValid, layBand, middleOut, seat, seatBeside, toFrames, type Spot } from '../src/salon/arrange';
import { shelve, type Size } from '../src/salon/bands';
import type { PlacedItem } from '../src/salon/blocks';
import { boundsOf, top } from '../src/salon/box';
import { compositionCentreY } from '../src/salon/centre';
import { choosePlan, type Plan } from '../src/salon/plan';
import { envOf, GAP, IN, item, obstacle, piece, planOf, SQUARE } from './salon.helpers';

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

describe('bandOrder', () => {
  // The clear wall's four-column layout (S1b-4, Task 5's ANCHOR_OFF_SEEDS): a 16x20 under a 14x11; three 8x10s; two
  // 11x14s and a 7x5; two 5x7s, a 12x12 and a 10x8.
  const IN16 = 16;
  const s = (w: number, h: number): Size => size(w * IN16, h * IN16);
  const sizes = [s(16, 20), s(14, 11), s(8, 10), s(8, 10), s(8, 10), s(11, 14), s(11, 14), s(7, 5), s(5, 7), s(5, 7), s(12, 12), s(10, 8)];
  const anchorBand = shelve(sizes, [0, 1], GAP, 2); // 256 wide
  const tens = shelve(sizes, [2, 3, 4], GAP, 2); // 128 wide, 544 long
  const elevens = shelve(sizes, [5, 6, 7], GAP, 2); // 176 wide, 592 long
  const mixed = shelve(sizes, [8, 9, 10, 11], GAP, 2); // 192 wide, 496 long
  const bands = [tens, anchorBand, elevens, mixed];

  it('puts the anchor band as near the middle as the widths allow, the widest other band alone opposite two', () => {
    expect([tens.h, elevens.h, mixed.h]).toEqual([544, 592, 496]);
    // middleOut set [8x10s, anchor, 11x14s, mixed]: 160 against 432 either side. Balanced: 224 against 368.
    expect(bandOrder(bands, GAP, 0, true)).toEqual([mixed, anchorBand, elevens, tens]);
    expect(bandOrder(bands, GAP, 0, false)).toEqual([tens, elevens, anchorBand, mixed]);
    const out = arrangeCluster(bands, sizes, GAP, 2, 0, true, false);
    // 192 + 32: the 16x20 starts at 224 of 848; its centre 72 (4.5") off the middle, where it was 136 (8.5").
    expect(at(out, 0).x).toBe(224);
    expect(Math.max(...out.map((p) => p.x + sizes[p.id]!.w))).toBe(848);
  });

  it('with like widths keeps middleOut\'s order, and breaks a tie in length by the smallest frame index', () => {
    const like = [s(10, 10), s(10, 12), s(10, 8), s(10, 6), s(10, 4)];
    const one = (id: number) => shelve(like, [id], GAP, 2);
    const [a, b, c, d, e] = [one(0), one(1), one(2), one(3), one(4)];
    // Anchor a; by length b, c, d, e: middleOut gives e, c, a, b, d.
    expect(bandOrder([b, c, a, d, e], GAP, 0, true)).toEqual([e, c, a, b, d]);
    const twin = shelve(like, [3], GAP, 2);
    const twin2 = shelve([...like, s(10, 6)], [5], GAP, 2);
    // Two bands of one length: the one holding frame 3 counts as the longer.
    expect(bandOrder([twin2, a, twin], GAP, 0, true)).toEqual([twin2, a, twin]);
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
    // Frames of two sizes on one bottom line: the visual centre (90 up from the bottom), not the box's (100), goes on the anchor.
    const env = envOf();
    const uneven: PlacedItem[] = [frames[0]!, { item: item('c', 100, 100), x: 232, y: 0, w: 100, h: 100 }];
    const lifted = seat(uneven, env, plan())!;
    expect(Math.abs(compositionCentreY(lifted) - plan().anchorY)).toBeLessThanOrEqual(env.q);
  });

  it('keeps it inside the region (or BAND_OVERFLOW past it), and gives up when it is too big or there is nothing to seat', () => {
    const corner = rect(0, 0, 500, 300);
    expect(boundsOf(seat(frames, envOf(), plan(corner))!)).toEqual({ x: 68, y: 100, w: 432, h: 200 });
    // Task 8: up to BAND_OVERFLOW (64) wider than the region is seated (the 400-wide region took 432 here before); 72 is too much.
    expect(seat(frames, envOf(), plan(rect(0, 0, 360, 300)))).toBeNull();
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

  it('slides sideways when up and down are blocked; gives up when no direction is clear', () => {
    // Task 8: the brief's case. A 2000 square zone, a region 224 tall round the anchor height 512, a switch on the axis.
    const big = rect(0, 0, 2000, 2000);
    const env = envOf([obstacle('switch', rect(480, 476, 44, 72), 48)], big, { anchorY: 32 * IN });
    const pair: PlacedItem[] = [
      { item: item('a', 192, 192), x: 0, y: 0, w: 192, h: 192 },
      { item: item('b', 192, 192), x: 224, y: 0, w: 192, h: 192 },
    ];
    const regionPlan = (region: Plan['region'], axisX: number): Plan => ({ mode: 'region', region, axisX, anchorY: 512, center: null });
    // Up (180) and down (180) leave the region grown by BAND_OVERFLOW; left (276) is shorter than right (280).
    expect(boundsOf(seat(pair, env, regionPlan(rect(0, 400, 1000, 224), 500))!)).toEqual({ x: 16, y: 416, w: 416, h: 192 });
    // A region 412 wide holds the 416-wide cluster: it may overflow by up to BAND_OVERFLOW, inside the zone.
    const narrow = seat(pair, envOf([], big, { anchorY: 32 * IN }), regionPlan(rect(800, 400, 412, 224), 1006));
    expect(narrow).not.toBeNull();
    expect(boundsOf(narrow!)).toEqual({ x: 798, y: 416, w: 416, h: 192 });
    // More than BAND_OVERFLOW wider than the region (66), or wider than the zone at the region: no seat.
    expect(seat(pair, envOf([], big, { anchorY: 32 * IN }), regionPlan(rect(800, 400, 350, 224), 975))).toBeNull();
    expect(seat(pair, envOf([], rect(800, 0, 414, 2000), { anchorY: 32 * IN }), regionPlan(rect(800, 400, 410, 224), 1005))).toBeNull();
    // Keep-out 760..840 x 740..840 on a cluster at 584..1016 x 700..900: up (140) and down (160) leave the grown region.
    const boxedIn = envOf([obstacle('switch', rect(780, 760, 40, 60), 20)]);
    // Left (256, to x 328) and right (256, to 840..1272) leave it too: nothing.
    expect(seat(frames, boxedIn, plan(rect(400, 640, 800, 320)))).toBeNull();
    // With room on the left, the cluster slides left; never further out than BAND_OVERFLOW.
    expect(boundsOf(seat(frames, boxedIn, plan(rect(100, 640, 1000, 320)))!)!.x).toBe(328);
  });

  it('a slide that would hang frames under the low line costs: the longer slide up wins over a short one down', () => {
    // The wall's centerline at 800 puts the low line at 800 - 288 = 512; the plan seats the cluster at 500..700 (centres 600).
    const env = envOf([obstacle('switch', rect(780, 500, 40, 100), 20)], SQUARE, { anchorY: 800 });
    const p: Plan = { mode: 'region', region: rect(0, 300, 1600, 1000), axisX: 800, anchorY: 600, center: null };
    // Keep-out 480..620: up is 120, down 220, sideways 256. The shortest, up.
    expect(boundsOf(seat(frames, env, p)!)!.y).toBe(620);
    // Keep-out 520..720: down (180) is shorter than up (220) and sideways (256), but would centre both frames at 420, 92
    // under the low line; up wins.
    const low = envOf([obstacle('switch', rect(780, 540, 40, 160), 20)], SQUARE, { anchorY: 800 });
    expect(boundsOf(seat(frames, low, { ...p, region: rect(0, 200, 1600, 1100) })!)!.y).toBe(720);
  });
});

describe('arrangeAround beside a piece', () => {
  // A 40" x 22" piece at the left of the square zone, its middle under the anchor height, 6" clearance.
  const tv = piece('tv', rect(10 * IN, 34 * IN, 40 * IN, 22 * IN), 96);
  const env = envOf([tv], SQUARE, { anchorY: 57 * IN });
  const plan = choosePlan(env, [item('a', 160, 320)]);
  const center = plan.center!;
  const sizes = [size(160, 320), size(160, 200), size(120, 100), size(100, 120), size(100, 100)];
  const flipped = sizes.map((s) => size(s.h, s.w));
  const items = sizes.map((s, i) => item(`p${i}`, s.w, s.h));
  const keepRight = 50 * IN + 96;

  it('stands the columns on the piece\'s bottom line, against its keep-out on the open side', () => {
    expect(plan).toMatchObject({ mode: 'beside', side: 1 });
    const parts = { left: [], right: [shelve(sizes, [0], GAP, 2), shelve(sizes, [1], GAP, 2)], above: null };
    const out = arrangeAround(env, center, 0, parts, sizes, flipped, 1);
    expect(at(out, 0)).toEqual({ id: 0, x: keepRight, y: 34 * IN });
    expect(at(out, 1)).toEqual({ id: 1, x: keepRight + 160 + 32, y: 34 * IN });
    expect(isValid(toFrames(out, items, false), env)).toBe(true);
  });

  it('starts the row above at the piece\'s far edge, or with `rowNear` a gap short of the columns', () => {
    const parts = { left: [], right: [shelve(sizes, [0], GAP, 2)], above: shelve(flipped, [2, 3, 4], GAP, 2) };
    const far = arrangeAround(env, center, 0, parts, sizes, flipped, 1);
    const row = (out: Spot[]): Spot[] => [2, 3, 4].map((id) => at(out, id));
    expect(Math.min(...row(far).map((s) => s.x))).toBe(10 * IN);
    for (const s of row(far)) expect(s.y).toBe(56 * IN + 96);
    // The row is 384 long and stops short of the column: its near end a gap before the keep-out's edge.
    const near = arrangeAround(env, center, 0, parts, sizes, flipped, 1, true);
    expect(Math.max(...row(near).map((s) => s.x + sizes[s.id]!.w))).toBe(keepRight - 32);
    expect(isValid(toFrames(near, items, false), env)).toBe(true);
  });

  it('Task 8: columns end level with the longest (level 0) or a gap under the keep-out (1); a second row stands on the first', () => {
    // Columns 320 and 200 long; the keep-out's top is 56" + 96 = 992, the piece's bottom 34" = 544.
    const parts = { left: [], right: [shelve(sizes, [0], GAP, 2), shelve(sizes, [1], GAP, 2)], above: null };
    const level = (l: -1 | 0 | 1) => arrangeAround(env, center, 0, parts, sizes, flipped, 1, false, -1, l);
    expect([at(level(-1), 0).y, at(level(-1), 1).y]).toEqual([544, 544]);
    expect([at(level(0), 0).y, at(level(0), 1).y]).toEqual([544, 664]);
    // 992 - 32 - 320 = 640, above the bottom line: each column ends a gap under the keep-out's top.
    expect([at(level(1), 0).y, at(level(1), 1).y]).toEqual([640, 760]);
    // Two rows: a 120 x 100 and a 100 x 120 in the first (120 tall), a 100 x 100 in the second, both from the far edge.
    const rows = { left: [], right: [], above: shelve(flipped, [2, 3], GAP, 2), above2: shelve(flipped, [4], GAP, 2) };
    const out = arrangeAround(env, center, 0, rows, sizes, flipped, 1);
    expect(at(out, 2).y).toBe(992);
    expect(at(out, 4).y).toBe(992 + 120 + 32);
    expect(at(out, 4).x).toBe(10 * IN);
    expect(isValid(toFrames(out, items, false), env)).toBe(true);
  });

  it('lays the row above centred on one line when rowAlign is 0', () => {
    // Heights 100, 120 and 100: bottom-aligned (the default) they share the keep-out's top; centred, one middle line.
    const parts = { left: [], right: [shelve(sizes, [0], GAP, 2)], above: shelve(flipped, [2, 3, 4], GAP, 2) };
    const ids = [2, 3, 4];
    const rowOf = (out: Spot[]) => ids.map((id) => ({ ...at(out, id), h: sizes[id]!.h }));
    for (const near of [false, true]) {
      const row = rowOf(arrangeAround(env, center, 0, parts, sizes, flipped, 1, near, 0));
      const ys = row.map((f) => 2 * f.y + f.h);
      expect(new Set(ys).size).toBe(1);
      // The tallest frame still stands on the keep-out's top.
      expect(Math.min(...row.map((f) => f.y))).toBe(56 * IN + 96);
      expect(isValid(toFrames(arrangeAround(env, center, 0, parts, sizes, flipped, 1, near, 0), items, false), env)).toBe(true);
    }
    const bottoms = rowOf(arrangeAround(env, center, 0, parts, sizes, flipped, 1, false, -1)).map((f) => f.y);
    expect(new Set(bottoms).size).toBe(1);
  });

  it('with `rowNear`, a row that runs over the columns ends on their outer edge', () => {
    // 800 long: more than the 704 from the piece's far edge to a gap short of the column.
    const long = [size(160, 200), size(800, 100)];
    const longFlipped = long.map((s) => size(s.h, s.w));
    const parts = { left: [], right: [shelve(long, [0], GAP, 2)], above: shelve(longFlipped, [1], GAP, 2) };
    const out = arrangeAround(env, center, 0, parts, long, longFlipped, 1, true);
    expect(at(out, 1).x + 800).toBe(keepRight + 160);
  });

  it('on the left of a piece the row ends at the piece\'s far edge, and with `rowNear` starts on the columns\' outer edge', () => {
    const rightTv = piece('tv', rect(900, 34 * IN, 40 * IN, 22 * IN), 96);
    const leftEnv = envOf([rightTv], SQUARE, { anchorY: 57 * IN });
    const leftPlan = choosePlan(leftEnv, [item('a', 160, 320)]);
    expect(leftPlan).toMatchObject({ mode: 'beside', side: -1 });
    const long = [size(160, 200), size(800, 100)];
    const longFlipped = long.map((s) => size(s.h, s.w));
    const parts = { left: [shelve(long, [0], GAP, 2)], right: [], above: shelve(longFlipped, [1], GAP, 2) };
    const far = arrangeAround(leftEnv, leftPlan.center!, 0, parts, long, longFlipped, -1);
    expect(at(far, 1).x + 800).toBe(900 + 40 * IN);
    expect(at(far, 0).x).toBe(900 - 96 - 160);
    const near = arrangeAround(leftEnv, leftPlan.center!, 0, parts, long, longFlipped, -1, true);
    expect(at(near, 1).x).toBe(900 - 96 - 160);
    const short = { left: [shelve(long, [0], GAP, 2)], right: [], above: shelve(flipped, [2, 3], GAP, 2) };
    const nearShort = arrangeAround(leftEnv, leftPlan.center!, 0, short, sizes, flipped, -1, true);
    expect(Math.min(...[2, 3].map((id) => at(nearShort, id).x))).toBe(900 - 96 + 32);
  });
});

describe('seatBeside', () => {
  const art = piece('art', rect(10 * IN, 40 * IN, 30 * IN, 20 * IN), 32);
  const env = envOf([art], SQUARE, { anchorY: 50 * IN });
  const plan = choosePlan(env, [item('a', 200, 200)]);
  const k = 40 * IN + 32;
  const frames = (h: number): PlacedItem[] => [
    { item: item('a', 200, h), x: 0, y: 0, w: 200, h },
    { item: item('b', 200, h), x: 232, y: 0, w: 200, h },
  ];

  it('stands the cluster against the piece\'s keep-out with its bottom, middle or top on the piece\'s line', () => {
    expect(plan).toMatchObject({ mode: 'beside', side: 1 });
    const bottom = boundsOf(seatBeside(frames(200), env, plan, -1)!)!;
    expect(bottom).toEqual({ x: k, y: 40 * IN, w: 432, h: 200 });
    expect(boundsOf(seatBeside(frames(200), env, plan, 1)!)!.y).toBe(60 * IN - 200);
    expect(boundsOf(seatBeside(frames(200), env, plan, 0)!)!.y).toBe(50 * IN - 100);
  });

  it('holds it inside the zone, slides it off a small obstacle, and gives up when it cannot', () => {
    // 1200 tall from the piece's top line down would leave the zone: it is held at the zone's bottom.
    expect(boundsOf(seatBeside(frames(1200), env, plan, 1)!)!.y).toBe(0);
    const sw = envOf([art, obstacle('switch', rect(k + 220, 40 * IN + 20, 40, 60), 20)], SQUARE, { anchorY: 50 * IN });
    const slid = seatBeside(frames(200), sw, choosePlan(sw, [item('a', 200, 200)]), -1)!;
    expect(isValid(slid, sw)).toBe(true);
    expect(boundsOf(slid)!.x).toBe(k);
    expect(seatBeside(frames(1700), env, plan, 0)).toBeNull();
    expect(seatBeside([], env, plan, 0)).toBeNull();
    // Not beside a piece: nothing to stand against.
    expect(seatBeside(frames(200), envOf(), choosePlan(envOf(), [item('a', 200, 200)]), 0)).toBeNull();
  });

  it('level 2: the composition\'s centre on the centerline, held under the zone top', () => {
    // The default room right of the door (anchor 57"), the TV at its left end. Two 16x20s stacked are 42" tall: their
    // centre goes on 57" (top at 78", under the zone's 87"). Three stacked are 64": centred on 57" their top would be at
    // 89", so they are held at the zone's top. (The plan's sketch held two at the top: that counted the TV toward the
    // centre, which the visual centre no longer does: it is the frames' alone.)
    const { env: roomEnv, plan: roomPlan } = planOf(salonRoomTvEight);
    expect(roomPlan).toMatchObject({ mode: 'beside', side: 1 });
    const stack = (count: number): PlacedItem[] =>
      Array.from({ length: count }, (_, i) => ({ item: item(`s${i}`, 256, 320), x: 0, y: i * (320 + GAP), w: 256, h: 320 }));
    const two = seatBeside(stack(2), roomEnv, roomPlan, 2)!;
    expect(compositionCentreY(two)).toBe(roomEnv.anchorY);
    expect(top(boundsOf(two)!)).toBeLessThan(top(roomEnv.zone));
    const three = seatBeside(stack(3), roomEnv, roomPlan, 2)!;
    expect(top(boundsOf(three)!)).toBe(top(roomEnv.zone));
    const k = roomPlan.center!;
    for (const seated of [two, three]) {
      expect(isValid(seated, roomEnv)).toBe(true);
      expect(boundsOf(seated)!.x).toBe(k.box.x + k.box.w + k.clearance);
    }
  });

  it('on the left of a piece the cluster\'s right edge is at the keep-out', () => {
    const leftEnv = envOf([piece('art', rect(1200, 40 * IN, 30 * IN, 20 * IN), 32)], SQUARE, { anchorY: 50 * IN });
    const leftPlan = choosePlan(leftEnv, [item('a', 200, 200)]);
    const bb = boundsOf(seatBeside(frames(200), leftEnv, leftPlan, -1)!)!;
    expect(bb.x + bb.w).toBe(1200 - 32);
  });
});
