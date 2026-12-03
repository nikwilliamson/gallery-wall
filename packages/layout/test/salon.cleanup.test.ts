import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { Placed } from '../src/salon/board';
import { justify, pocketFill, recenter, slideDown } from '../src/salon/cleanup';
import { boundsOf, separation } from '../src/salon/box';
import { compositionCentreY } from '../src/salon/centre';
import { POCKET_LOW } from '../src/salon/tuning';
import { boardWith, envOf, GAP, obstacle, SQUARE } from './salon.helpers';

const xy = (b: { x: number; y: number }): [number, number] => [b.x, b.y];

function expectValid(placed: readonly Placed[], gap = GAP): void {
  for (const a of placed) for (const b of placed) if (a !== b) expect(separation(a, b)).toBeGreaterThanOrEqual(gap);
}

describe('pocketFill', () => {
  // A U of three large pieces with a pocket in the middle, and a small piece dangling off a corner.
  const U: ReadonlyArray<readonly [number, number, number, number]> = [
    [400, 400, 200, 432], // left arm
    [864, 400, 200, 432], // right arm
    [632, 400, 200, 200], // base between them
  ];

  it('moves a dangling small piece into the pocket', () => {
    const board = boardWith(envOf(), [...U, [1096, 864, 100, 100]], { target: { x: 400, y: 400, w: 664, h: 432 } });
    pocketFill(board);
    const small = board.placed[3]!;
    // Into the pocket above the base: held on two sides or more, inside the cluster.
    expect(small.x).toBeGreaterThanOrEqual(632);
    expect(small.x + small.w).toBeLessThanOrEqual(832);
    expect(small.y).toBe(632);
    expectValid(board.placed);
    // The large pieces did not move.
    expect(board.placed.slice(0, 3).map(xy)).toEqual(U.map(([x, y]) => [x, y]));
  });

  it('leaves a piece that is already held on two sides inside the cluster', () => {
    const board = boardWith(envOf(), [...U, [632, 632, 100, 100]], { target: { x: 400, y: 400, w: 664, h: 432 } });
    const before = board.placed.map(xy);
    pocketFill(board);
    expect(board.placed.map(xy)).toEqual(before);
  });

  it('re-seats a large piece only when it has less than one side covered', () => {
    // Four pieces; the largest hangs by a corner. Half of four is two, so it is not in the "small" half.
    const board = boardWith(
      envOf(),
      [
        [400, 400, 100, 100],
        [532, 400, 100, 100],
        [400, 532, 100, 100],
        [664, 532, 300, 300],
      ],
      { target: { x: 300, y: 300, w: 700, h: 700 } },
    );
    pocketFill(board);
    const big = board.placed[3]!;
    expect(xy(big)).not.toEqual([664, 532]);
    expectValid(board.placed);
  });

  it('charges a seat under the low line: POCKET_LOW sixteenths of centre under it cost a covered side', () => {
    // The pocket seat centres the small piece at 682. With the low line far under it (anchor 800, line 512) it moves in;
    // with the line at its current centre (914, anchor 1202) the pocket is 232 under it, over 3.6 sides at 64 each: it
    // does not drop to the pocket's floor, and stops 100 higher, held by the left arm alone (132 under the line).
    const target = { x: 400, y: 400, w: 664, h: 432 };
    const free = boardWith(envOf([], SQUARE, { anchorY: 800 }), [...U, [1096, 864, 100, 100]], { target });
    pocketFill(free);
    expect(xy(free.placed[3]!)).toEqual([632, 632]);
    const high = boardWith(envOf([], SQUARE, { anchorY: 1202 }), [...U, [1096, 864, 100, 100]], { target });
    pocketFill(high);
    expect(xy(high.placed[3]!)).toEqual([632, 732]);
    expect(POCKET_LOW).toBe(64);
  });

  it('does nothing with fewer than two pieces, or with no budget', () => {
    const one = boardWith(envOf(), [[400, 400, 100, 100]]);
    pocketFill(one);
    expect(one.placed.map(xy)).toEqual([[400, 400]]);

    for (const budget of [0, 3]) {
      const broke = boardWith(envOf(), [...U, [1096, 864, 100, 100]], { budget });
      pocketFill(broke);
      expect(xy(broke.placed[3]!)).toEqual([1096, 864]);
      expect(broke.evaluations).toBe(0);
    }
  });
});

describe('justify', () => {
  it('moves a rim piece out to the cluster edge when neighbours still hold it', () => {
    // Two rows. The top right piece stops 20 short of the cluster's right edge.
    const board = boardWith(envOf(), [
      [400, 400, 200, 100],
      [632, 400, 220, 100],
      [400, 532, 200, 100],
      [632, 532, 200, 100], // right edge at 832; the cluster's is 852
      [632, 664, 220, 100],
    ]);
    justify(board);
    expect(xy(board.placed[3]!)).toEqual([652, 532]);
    expectValid(board.placed);
    // It is still held above and below at exactly the gap.
    expect(separation(board.placed[3]!, board.placed[1]!)).toBe(GAP);
    expect(separation(board.placed[3]!, board.placed[4]!)).toBe(GAP);
  });

  it('does not move a piece that would be left hanging', () => {
    // The short piece is held only by its left neighbour: moved out it would have half a side.
    const board = boardWith(envOf(), [
      [400, 400, 200, 100],
      [632, 400, 220, 100],
      [400, 532, 200, 100],
      [632, 532, 200, 40],
    ]);
    justify(board);
    expect(xy(board.placed[3]!)).toEqual([632, 532]);
  });

  it('does not strand the neighbour it would move away from', () => {
    // The small piece at the far left faces only the short piece. If the short piece moved right,
    // the small one would have no neighbour at the gap.
    const board = boardWith(envOf(), [
      [632, 400, 220, 100],
      [632, 532, 200, 100],
      [632, 664, 220, 100],
      [500, 532, 100, 100],
    ]);
    justify(board);
    expect(xy(board.placed[1]!)).toEqual([632, 532]);
    // Without the small piece it moves.
    const free = boardWith(envOf(), [
      [632, 400, 220, 100],
      [632, 532, 200, 100],
      [632, 664, 220, 100],
    ]);
    justify(free);
    expect(xy(free.placed[1]!)).toEqual([652, 532]);
  });

  it('leaves a piece more than 3" short of the edge', () => {
    const board = boardWith(envOf(), [
      [632, 400, 300, 100],
      [632, 532, 200, 100],
      [632, 664, 300, 100],
    ]);
    justify(board);
    expect(xy(board.placed[1]!)).toEqual([632, 532]);
  });

  it('justifies downward and to the left as well, in whole quanta', () => {
    // Anchor 600: the low line (312) is well under the pieces. (Task 5: at the default anchor, 800, the move would put the
    // middle piece's centre under the low line, 512, and is not made; see the next test.)
    const board = boardWith(envOf([], SQUARE, { quantum: 4, anchorY: 600 }), [
      [400, 400, 100, 221],
      [532, 421, 100, 200], // bottom 21 above the cluster's
      [664, 400, 100, 221],
    ]);
    justify(board);
    expect(xy(board.placed[1]!)).toEqual([532, 401]);
    expectValid(board.placed);
  });

  it('does not justify a piece down under the low line, nor further under it', () => {
    const scene: ReadonlyArray<readonly [number, number, number, number]> = [
      [400, 400, 100, 221],
      [532, 421, 100, 200], // centre 521; justified down 20 its centre would be 501
      [664, 400, 100, 221],
    ];
    // Low line at 510 (anchor 798): the move would put its centre 9 under it. Not made.
    const crossing = boardWith(envOf([], SQUARE, { quantum: 4, anchorY: 798 }), scene);
    justify(crossing);
    expect(xy(crossing.placed[1]!)).toEqual([532, 421]);
    // Low line at 501 (anchor 789): its centre would sit exactly on it, which is not low. Made.
    const onLine = boardWith(envOf([], SQUARE, { quantum: 4, anchorY: 789 }), scene);
    justify(onLine);
    expect(xy(onLine.placed[1]!)).toEqual([532, 401]);
    // Low line at 600 (anchor 888): already under it, the move would take it further. Not made.
    const under = boardWith(envOf([], SQUARE, { quantum: 4, anchorY: 888 }), scene);
    justify(under);
    expect(xy(under.placed[1]!)).toEqual([532, 421]);
  });

  it('is a no-op on an empty board', () => {
    const board = boardWith(envOf(), []);
    justify(board);
    expect(board.placed).toEqual([]);
  });
});

describe('recenter', () => {
  const env = envOf([], SQUARE, { anchorY: 800 });
  const plan = { mode: 'region' as const, region: SQUARE, axisX: 800, anchorY: 800, center: null };
  const cluster = (dx: number, dy: number): Placed[] => {
    const board = boardWith(env, [
      [dx, dy, 200, 100],
      [dx + 232, dy, 100, 100],
    ]);
    return board.placed;
  };

  it('slides the cluster so its bounding box sits on the anchor', () => {
    const boxes = cluster(100, 200);
    recenter(env, plan, boxes);
    expect(boundsOf(boxes)).toEqual({ x: 634, y: 750, w: 332, h: 100 });
    expect(boxes.map(xy)).toEqual([
      [634, 750],
      [866, 750],
    ]);
  });

  it('recenter puts the visual centre on the anchor height', () => {
    // A 20" frame over four 5" frames: the box is centred at 63.75", the visual centre at 66". The anchor is 58".
    // (Task 5: the small frames were at 40", where centring would have put them under the low line; see slideDown.)
    const at58 = envOf([], SQUARE, { anchorY: 928 });
    const board = boardWith(at58, [
      [640, 960, 320, 320],
      [600, 760, 80, 80],
      [712, 760, 80, 80],
      [824, 760, 80, 80],
      [936, 760, 80, 80],
    ]);
    const boxes = board.placed;
    expect(compositionCentreY(boxes, null)).toBe(1056);
    recenter(at58, { ...plan, anchorY: 928 }, boxes);
    expect(Math.abs(compositionCentreY(boxes, null) - 928)).toBeLessThanOrEqual(2);
    expectValid(boxes);
  });

  it('slides down only until a frame would cross the low line', () => {
    // The scene above with the small frames at 40" (centres 680), the line at 58" (928) and the low line at 640: the
    // visual centre (1032) wants 104 down, but after 40 the small frames' centres would be under the low line, where
    // each further sixteenth costs COST_LOW (2) per frame against COST_BALANCE (1) of centring.
    const at58 = envOf([], SQUARE, { anchorY: 928 });
    const boxes = boardWith(at58, [
      [640, 960, 320, 320],
      [600, 640, 80, 80],
      [712, 640, 80, 80],
      [824, 640, 80, 80],
      [936, 640, 80, 80],
    ]).placed;
    expect(slideDown(at58, boxes, -104)).toBe(-40);
    recenter(at58, { ...plan, anchorY: 928 }, boxes);
    expect(boxes.map((b) => b.y)).toEqual([920, 600, 600, 600, 600]);
    expect(compositionCentreY(boxes, null) - 928).toBe(64);
    // Up slides are never charged; a frame already under the line stops any slide down.
    expect(slideDown(at58, boxes, 50)).toBe(50);
    expect(slideDown(at58, [{ x: 0, y: 500, w: 80, h: 80 }], -30)).toBe(0);
    // Nothing near the line: the whole slide.
    expect(slideDown(at58, [{ x: 0, y: 900, w: 80, h: 80 }], -30)).toBe(-30);
  });

  it('leaves a centered cluster alone', () => {
    const boxes = cluster(634, 750);
    recenter(env, plan, boxes);
    expect(boxes.map(xy)).toEqual([
      [634, 750],
      [866, 750],
    ]);
  });

  it('stops short when an obstacle is in the way', () => {
    // A vent just right of the centered position blocks the full move and the 3/4 move.
    const blocked = envOf([obstacle('vent', rect(900, 700, 40, 40), 16)], SQUARE, { anchorY: 800 });
    const boxes = cluster(100, 750);
    recenter(blocked, plan, boxes);
    const bb = boundsOf(boxes)!;
    expect(bb.x).toBeGreaterThan(100);
    expect(bb.x).toBeLessThan(634);
    for (const b of boxes) expect(separation(b, { x: 900, y: 700, w: 40, h: 40 })).toBeGreaterThanOrEqual(16);
  });

  // The cluster starts at (100, 200) and wants to go 534 right and 550 up. Each spot below sits in
  // one of the positions `recenter` tries, in the order it tries them.
  const spot = (id: string, x: number, y: number) => obstacle(id, rect(x, y, 20, 20), 0);
  const diagonals = [
    spot('full', 700, 790),
    spot('three quarters', 600, 650),
    spot('half, and half of y only', 400, 500),
    spot('quarter', 500, 400),
  ];
  const sideways = spot('x only', 700, 250);

  it('moves on one axis when the diagonal moves are blocked', () => {
    const blocked = envOf([...diagonals, sideways], SQUARE, { anchorY: 800 });
    const boxes = cluster(100, 200);
    recenter(blocked, plan, boxes);
    expect(boxes.map(xy)).toEqual([
      [100, 750],
      [332, 750],
    ]);
  });

  it('stays put when every move is blocked', () => {
    const boxed = envOf([...diagonals, sideways, spot('y only', 200, 790), spot('half of x only', 500, 250)], SQUARE, {
      anchorY: 800,
    });
    const boxes = cluster(100, 200);
    recenter(boxed, plan, boxes);
    expect(boxes.map(xy)).toEqual([
      [100, 200],
      [332, 200],
    ]);
  });

  it('keeps a cluster inside its region, and uses the zone for one that has left it', () => {
    const left = { ...plan, region: rect(0, 0, 600, 1600), axisX: 300 };
    const inside = cluster(0, 750);
    recenter(env, { ...left, axisX: 500 }, inside);
    expect(boundsOf(inside)!.x).toBe(268); // as far right as the region allows
    const outside = cluster(700, 750);
    recenter(env, left, outside);
    expect(boundsOf(outside)!.x).toBe(134); // free to cross back, centered on the axis
  });

  it('moves in whole quanta and ignores an empty cluster', () => {
    const coarse = envOf([], SQUARE, { anchorY: 800, quantum: 8 });
    const boxes = cluster(96, 200);
    recenter(coarse, plan, boxes);
    for (const b of boxes) expect([(b.x - 96) % 8, (b.y - 200) % 8]).toEqual([0, 0]);
    const none: Placed[] = [];
    recenter(env, plan, none);
    expect(none).toEqual([]);
  });
});
