import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { salonNarrow } from '../src';
import { join, pieceOf } from '../src/salon/blocks';
import { canonicalOrder } from '../src/salon/layout';
import { bestPosition } from '../src/salon/place';
import { FOCAL_SWING } from '../src/salon/tuning';
import { makeVariants } from '../src/salon/variants';
import { EXAMPLE_MIXES, exampleItems, exampleRuns } from './exampleRoom';
import { BOTTOM, createBoard, hold, LEFT, place, probe, RIGHT, startPoint, TOP } from '../src/salon/board';
import { choosePlan, type Plan } from '../src/salon/plan';
import { boardWith, envOf, GAP, IN, item, obstacle, piece, planOf, SQUARE, variantOf } from './salon.helpers';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('createBoard', () => {
  const sw = obstacle('switch', rect(500, 500, 44, 72), 48);
  const vent = obstacle('vent', rect(1400, 1400, 100, 60), 48);
  const big = obstacle('window', rect(0, 0, 300, 300), 48);
  const env = envOf([sw, vent, big]);
  const frames = [item('a', 160, 160)];
  const plan = choosePlan(env, frames);
  const target = box(300, 300, 600, 600);

  it('treats a small obstacle inside the target as a frame to align with, and the rest as plain', () => {
    const board = createBoard(env, plan, variantOf(frames.map(pieceOf), target), 100);
    // The switch's keep-out (grown by 48) less the gap (32): grown by 16.
    expect(board.friends).toEqual([{ box: box(484, 484, 76, 104), need: GAP, friendly: true }]);
    expect(board.plain.map((r) => [r.box, r.need, r.friendly])).toEqual([
      [vent.rect, 48, false],
      [big.rect, 48, false],
    ]);
    expect(board.centerRef).toBeNull();
    expect(board.evaluations).toBe(100);
    expect([board.x0, board.x1]).toEqual([Infinity, -Infinity]);
  });

  it('treats every obstacle as plain for bottom-left packing', () => {
    const board = createBoard(env, plan, variantOf(frames.map(pieceOf), target, { bottomLeft: true }), 100);
    expect(board.friends).toEqual([]);
    expect(board.plain).toHaveLength(3);
  });

  it('does not make a virtual frame of an obstacle whose keep-out is thinner than the gap', () => {
    const thin = envOf([obstacle('wire', rect(500, 500, 10, 10), 8)]);
    const board = createBoard(thin, choosePlan(thin, frames), variantOf(frames.map(pieceOf), target), 100);
    expect(board.friends).toEqual([]);
    expect(board.plain).toHaveLength(1);
  });

  it('makes the centerpiece a friend that also holds, and counts it as mass on the axis', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const tvPlan = choosePlan(tvEnv, frames);
    expect(tvPlan.mode).toBe('centerpiece');
    const board = createBoard(tvEnv, tvPlan, variantOf(frames.map(pieceOf), target), 100);
    expect(board.centerRef).toEqual({ box: tv.rect, need: 32, friendly: true });
    expect(board.friends).toEqual([board.centerRef]);
    expect(board.area).toBe(320 * 320);
    expect(board.mx / board.area).toBe(50 * IN);
  });

  it('modalH is the most common piece height, ties going to the larger', () => {
    const modal = (heights: readonly number[]): number =>
      createBoard(env, plan, variantOf(heights.map((h, i) => pieceOf(item(`m${i}`, 100, h))), target), 100).modalH;
    expect(modal([120, 160, 160, 200])).toBe(160);
    expect(modal([200, 120, 120, 200, 160])).toBe(200);
    expect(modal([120])).toBe(120);
    // A block counts as one piece of its own height.
    const pair = join(pieceOf(item('a', 100, 100)), pieceOf(item('b', 100, 100)), 'column', GAP, 2);
    const board = createBoard(env, plan, variantOf([pair, pieceOf(item('c', 100, 232)), pieceOf(item('d', 100, 100))], target), 100);
    expect(board.modalH).toBe(232);
  });
});

describe('startPoint', () => {
  const pieces = [item('a', 160, 200), item('b', 100, 100), item('c', 100, 100)].map(pieceOf);
  const plan: Plan = { mode: 'region', region: SQUARE, axisX: 400, anchorY: 350, center: null };

  it('starts the focal piece on the plan axis at the anchor height', () => {
    const v = variantOf(pieces, box(0, 0, 1000, 600));
    expect(startPoint(v, GAP, plan)).toEqual({ x: plan.axisX, y: plan.anchorY });
    // Not the target's middle (500, 300): the centerline, wherever the target was clamped.
    expect(startPoint(v, GAP, { ...plan, axisX: 500, anchorY: 580 })).toEqual({ x: 500, y: 580 });
  });

  it('clamps the focal point into the target', () => {
    expect(startPoint(variantOf(pieces, box(0, 400, 1000, 600)), GAP, plan)).toEqual({ x: 400, y: 400 });
    expect(startPoint(variantOf(pieces, box(500, 0, 1000, 300)), GAP, plan)).toEqual({ x: 500, y: 300 });
  });

  it('is raised by the variant\'s lift (the re-pack\'s correction), still inside the target', () => {
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 600), { lift: -50 }), GAP, plan)).toEqual({ x: 400, y: 300 });
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 600), { lift: 400 }), GAP, plan)).toEqual({ x: 400, y: 600 });
  });

  it('swings off the axis by FOCAL_SWING of the target\'s width, to the variant\'s side', () => {
    // Target 1000 wide: 0.2 of it is 200.
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 600), { swing: -1 }), GAP, plan)).toEqual({ x: 200, y: 350 });
    expect(startPoint(variantOf(pieces, box(0, 0, 1000, 600), { swing: 1 }), GAP, plan)).toEqual({ x: 600, y: 350 });
    // Still clamped into the target.
    expect(startPoint(variantOf(pieces, box(300, 0, 1000, 600), { swing: -1 }), GAP, plan)).toEqual({ x: 300, y: 350 });
  });

  it('is at an edge when centering in the region would leave strips too narrow for the other frames', () => {
    // A region 300 wide: centered, 70 remains each side (no room for a 100 piece plus the gap); at an edge, 140.
    const narrow = box(0, 0, 300, 900);
    const on: Plan = { ...plan, region: narrow, axisX: 150, anchorY: 450 };
    expect(startPoint(variantOf(pieces, narrow, { edge: -1 }), GAP, on)).toEqual({ x: 80, y: 450 });
    expect(startPoint(variantOf(pieces, narrow, { edge: 1 }), GAP, on)).toEqual({ x: 220, y: 450 });
    // Too narrow even from the edge: stay on the axis.
    const narrower = box(0, 0, 250, 900);
    expect(startPoint(variantOf(pieces, narrower), GAP, { ...on, region: narrower, axisX: 125 }).x).toBe(125);
    // A single piece is always on the axis.
    expect(startPoint(variantOf(pieces.slice(0, 1), narrow), GAP, on).x).toBe(150);
    // The same narrow target on a roomy wall (the region 1600 wide): the rule is about the wall, so the axis.
    expect(startPoint(variantOf(pieces, narrow, { edge: -1 }), GAP, { ...on, region: SQUARE })).toEqual({ x: 150, y: 450 });
    // Frames, not blocks: two 100-wide frames in a row block (232 wide) still fit a 140 strip one by one.
    const block = join(pieceOf(item('d', 100, 100)), pieceOf(item('e', 100, 100)), 'row', GAP, 2);
    expect(startPoint(variantOf([pieces[0]!, block], box(0, 0, 500, 900), { edge: -1 }), GAP, { ...on, region: box(0, 0, 500, 900), axisX: 250 }).x).toBe(250);
    // No pieces: the focal point.
    expect(startPoint(variantOf([], narrow), GAP, on)).toEqual({ x: 150, y: 450 });
  });

  it('the narrow-wall fixture still starts at the target\'s edge', () => {
    const { env, plan: narrowPlan } = planOf(salonNarrow);
    const variants = makeVariants(env, narrowPlan, canonicalOrder(salonNarrow.items), 4);
    // Region 30" wide (x 3" to 33"), first frame 16" wide: the strips beside a centred one hold too few of the others.
    expect(variants.map((v) => startPoint(v, env.gap, narrowPlan, env).x)).toEqual([176, 176, 400, 400]);
  });

  describe('clear of small fixtures (example room, between the doors, 12 frames)', () => {
    const run = exampleRuns(exampleItems(EXAMPLE_MIXES[12][0]!)).find((r) => r.id === 'between-doors')!;
    const { env, plan: doors } = run;
    const variants = makeVariants(env, doors, canonicalOrder(run.items), 48);
    const sw = env.fixtures.find((f) => f.id === 'switch')!;
    const keepOutX = sw.box.x - sw.clearance; // 112.5"

    it('variant 31 no longer starts over the switch: on the axis, and the packer sets the 18x24 just left of the switch', () => {
      const v = variants[31]!;
      expect(v.swing).toBe(0);
      // Before: the edge rule fired on the 41" target and started it at 119.0", inside the switch's keep-out (112.5-121.25").
      const s = startPoint(v, env.gap, doors, env);
      expect(s).toEqual({ x: doors.axisX, y: 928 }); // 107.1": blocked by the keep-out, and nothing nearer is clear
      const board = createBoard(env, doors, v, 1e9);
      expect(board.startX).toBe(s.x);
      // The nearest valid spot: its right edge on the keep-out, 3.6" left of the axis, still on the line.
      expect(bestPosition(board, v.order[0]!)).toEqual({ x: keepOutX - 288, y: 928 - 192 });
    });

    it('a swing variant swings when the edge rule does not fire, and swings the other way off the switch', () => {
      const left = variants[5]!;
      expect(left.swing).toBe(-1);
      expect(startPoint(left, env.gap, doors, env).x).toBe(doors.axisX - FOCAL_SWING * left.targets[0]!.w);
      const right = variants[35]!;
      expect(right.swing).toBe(1);
      // Swung right it would sit on the switch: mirrored to the left.
      expect(startPoint(right, env.gap, doors).x).toBe(doors.axisX + FOCAL_SWING * right.targets[0]!.w);
      expect(startPoint(right, env.gap, doors, env).x).toBe(doors.axisX - FOCAL_SWING * right.targets[0]!.w);
    });
  });
});

describe('place', () => {
  it('grows the bounding box and the mass', () => {
    const board = boardWith(envOf(), [
      [100, 200, 100, 50],
      [300, 100, 50, 100],
    ]);
    expect([board.x0, board.y0, board.x1, board.y1]).toEqual([100, 100, 350, 250]);
    expect(board.area).toBe(10000);
    expect(board.mx / board.area).toBe((5000 * 150 + 5000 * 325) / 10000);
    expect(board.my / board.area).toBe((5000 * 225 + 5000 * 150) / 10000);
    place(board, pieceOf(item('z', 10, 10)), 0, 0);
    expect(board.placed).toHaveLength(3);
    expect([board.x0, board.y0]).toEqual([0, 0]);
  });
});

describe('probe', () => {
  const env = envOf([obstacle('vent', rect(1000, 1000, 100, 100), 48)]);

  it('rejects a piece outside the zone on any side', () => {
    const board = boardWith(env, []);
    expect(probe(board, 0, 0, 100, 100, -1)).toBe(true);
    expect(probe(board, -1, 0, 100, 100, -1)).toBe(false);
    expect(probe(board, 0, -1, 100, 100, -1)).toBe(false);
    expect(probe(board, 1501, 0, 100, 100, -1)).toBe(false);
    expect(probe(board, 0, 1501, 100, 100, -1)).toBe(false);
    expect(probe(board, 1500, 1500, 100, 100, -1)).toBe(true);
  });

  it('keeps the clearance from an obstacle, measured like the validator', () => {
    const board = boardWith(env, []);
    expect(probe(board, 852, 1000, 100, 100, -1)).toBe(true); // exactly 48 to the left
    expect(probe(board, 853, 1000, 100, 100, -1)).toBe(false);
    expect(probe(board, 853, 852, 100, 100, -1)).toBe(true); // diagonal: 48 below is enough
    expect(probe(board, 1000, 1148, 100, 100, -1)).toBe(true);
    expect(probe(board, 1000, 1147, 100, 100, -1)).toBe(false);
  });

  it('keeps the gap from placed pieces and records what the piece would touch', () => {
    const board = boardWith(env, [
      [200, 200, 100, 100],
      [332, 200, 100, 60],
    ]);
    expect(probe(board, 200, 331, 100, 100, -1)).toBe(false);
    // Above the first piece at exactly the gap, same left and right edges.
    expect(probe(board, 200, 332, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 100, 0]);
    expect(board.aligned).toBe(2);
    expect(hold(board, 100, 100)).toBe(1);
    // Above both, shifted: 68 over the first, and too far from the lower second piece to touch it.
    expect(probe(board, 232, 332, 200, 50, -1)).toBe(true);
    expect(board.touch[BOTTOM]).toBe(68);
    expect(board.aligned).toBe(0);
    expect(hold(board, 200, 50)).toBeCloseTo(0.34);
    // In the corner right of the first and above the second.
    expect(probe(board, 332, 292, 100, 100, -1)).toBe(true);
    expect([board.touch[LEFT], board.touch[BOTTOM], board.touch[RIGHT], board.touch[TOP]]).toEqual([8, 100, 0, 0]);
    expect(board.aligned).toBe(2);
    // Left of the first, bottoms level.
    expect(probe(board, 68, 200, 100, 150, -1)).toBe(true);
    expect(board.touch).toEqual([0, 100, 0, 0]);
    expect(board.aligned).toBe(1);
    // Below the first: touches with its top.
    expect(probe(board, 200, 68, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 100]);
  });

  it('does not count a diagonal neighbour or one further than the gap', () => {
    const board = boardWith(env, [[200, 200, 100, 100]]);
    expect(probe(board, 332, 332, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
    expect(probe(board, 340, 200, 100, 100, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
    expect(hold(board, 100, 100)).toBe(0);
  });

  it('counts a neighbour within a quantum of the gap when the gap is off the grid', () => {
    const odd = envOf([], SQUARE, { gap: 33 });
    const board = boardWith(odd, [[200, 200, 100, 100]]);
    expect(probe(board, 334, 200, 100, 100, -1)).toBe(true); // 34 away: the nearest grid position
    expect(board.touch[LEFT]).toBe(100);
    expect(probe(board, 336, 200, 100, 100, -1)).toBe(true);
    expect(board.touch[LEFT]).toBe(0);
  });

  it('ignores the piece being moved', () => {
    const board = boardWith(env, [
      [200, 200, 100, 100],
      [332, 200, 100, 100],
    ]);
    expect(probe(board, 210, 200, 100, 100, -1)).toBe(false);
    expect(probe(board, 190, 200, 100, 100, 0)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
    expect(probe(board, 200, 200, 100, 100, 0)).toBe(true);
    expect(board.touch).toEqual([0, 100, 0, 0]);
  });

  it('counts a shared centre line as aligned, where no edge on that axis lines up', () => {
    const board = boardWith(env, [
      [200, 200, 160, 320],
      [600, 600, 320, 160],
    ]);
    // A 160 x 160 piece beside the 160 x 320 one, centres level.
    expect(probe(board, 392, 280, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    // Centres a quantum apart are level (as in shape.ts `lines`); two quanta apart they are not.
    expect(probe(board, 392, 282, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    expect(probe(board, 392, 284, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(0);
    // Heights an odd number of quanta apart (162 beside 320) can never have centres exactly level on the grid; a
    // quantum off is level.
    expect(probe(board, 392, 278, 160, 162, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    // Stacked on the 320 x 160 one, centred on it.
    expect(probe(board, 680, 792, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    // Same size and level: the two edges, the centre line adding nothing to them.
    expect(probe(board, 600, 792, 320, 160, -1)).toBe(true);
    expect(board.aligned).toBe(2);
  });

  it('counts a centre line level with the centerpiece\'s, within a quantum', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 40);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const frames = [item('a', 160, 160)];
    const board = createBoard(tvEnv, choosePlan(tvEnv, frames), variantOf(frames.map(pieceOf), tvEnv.zone), 100);
    // Right of the TV (640..960 high), centred on it at 800, a sixteenth off, a quantum off, two quanta off.
    expect(probe(board, 960 + 40, 720, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    expect(probe(board, 960 + 40, 721, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    expect(probe(board, 960 + 40, 722, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
    expect(probe(board, 960 + 40, 724, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(0);
    // Above it, centred on it.
    expect(probe(board, 720, 960 + 40, 160, 160, -1)).toBe(true);
    expect(board.aligned).toBe(1);
  });

  it('lets the centerpiece hold a piece at its clearance, on every side', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 40);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const frames = [item('a', 160, 160)];
    const plan = choosePlan(tvEnv, frames);
    const board = createBoard(tvEnv, plan, variantOf(frames.map(pieceOf), tvEnv.zone), 100);
    // Right of the TV at the clearance, bottoms level.
    expect(probe(board, 960 + 40, 640, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([160, 0, 0, 0]);
    expect(board.aligned).toBe(1);
    // Left of it, tops level.
    expect(probe(board, 640 - 40 - 160, 800, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 160, 0, 0]);
    expect(board.aligned).toBe(1);
    // Above it, left edges level; below it, right edges level.
    expect(probe(board, 640, 960 + 40, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 160, 0]);
    expect(board.aligned).toBe(1);
    expect(probe(board, 800, 640 - 40 - 160, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 160]);
    expect(board.aligned).toBe(1);
    // Closer than the clearance is invalid; further than it is valid but not held.
    expect(probe(board, 960 + 38, 640, 160, 160, -1)).toBe(false);
    expect(probe(board, 960 + 60, 640, 160, 160, -1)).toBe(true);
    expect(board.touch).toEqual([0, 0, 0, 0]);
  });
});

describe('probe: lines shared with the focal piece', () => {
  it('region plan: counts the edges and the centre line a piece touching the first piece shares with it', () => {
    const board = boardWith(envOf(), [
      [400, 400, 200, 100],
      [632, 400, 100, 100],
    ]);
    // Centred on top of the focal piece, narrower: only the centre line.
    expect(probe(board, 450, 532, 100, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(1);
    // On top, left edges level: one edge.
    expect(probe(board, 400, 532, 100, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(1);
    // Left of it, same height: bottom, top and centre line.
    expect(probe(board, 268, 400, 100, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(3);
    // Touching only the second piece: nothing, though its lines are level with the focal piece's.
    expect(probe(board, 764, 400, 100, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(0);
    // Near the focal piece but not at the gap: nothing.
    expect(probe(board, 400, 540, 200, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(0);
    // Moving the focal piece itself: nothing.
    expect(probe(board, 400, 400, 200, 100, 0)).toBe(true);
    expect(board.alignedFocal).toBe(0);
  });

  it('a staying piece\'s edges earn no focal bonus: around a TV, around a door, beside a staying piece', () => {
    const frames = [item('a', 160, 160)];
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 40);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const tvPlan = choosePlan(tvEnv, frames);
    expect(tvPlan.mode).toBe('centerpiece');
    const tvBoard = createBoard(tvEnv, tvPlan, variantOf(frames.map(pieceOf), tvEnv.zone), 100);
    expect(tvBoard.focalFirst).toBe(false);
    // Above the TV, centred on it and its edges level with the TV's: aligned, but no focal lines.
    expect(probe(tvBoard, 640, 960 + 40, 320, 160, -1)).toBe(true);
    expect(tvBoard.aligned).toBe(2);
    expect(tvBoard.alignedFocal).toBe(0);
    // Right of it, bottoms level.
    expect(probe(tvBoard, 960 + 40, 640, 160, 160, -1)).toBe(true);
    expect(tvBoard.aligned).toBe(1);
    expect(tvBoard.alignedFocal).toBe(0);
    // Beside a staying piece: the same.
    const art = piece('art', rect(0, 40 * IN, 30 * IN, 30 * IN), 40);
    const artEnv = envOf([art], SQUARE, { anchorY: 50 * IN });
    const artPlan = choosePlan(artEnv, frames);
    expect(artPlan.mode).toBe('beside');
    const artBoard = createBoard(artEnv, artPlan, variantOf(frames.map(pieceOf), artEnv.zone), 100);
    expect(probe(artBoard, 480 + 40, 640, 160, 160, -1)).toBe(true);
    expect(artBoard.aligned).toBe(1);
    expect(artBoard.alignedFocal).toBe(0);
    // A door: aligned with its bottom, no focal lines.
    const door = obstacle('door', rect(40 * IN, 0, 20 * IN, 80 * IN), 40);
    const doorEnv = envOf([door], SQUARE, { anchorY: 50 * IN });
    const doorBoard = createBoard(doorEnv, choosePlan(doorEnv, frames), variantOf(frames.map(pieceOf), doorEnv.zone), 100);
    expect(probe(doorBoard, 960 + 40, 0, 160, 160, -1)).toBe(true);
    expect(doorBoard.aligned).toBe(1);
    expect(doorBoard.alignedFocal).toBe(0);
  });
});

describe('hold', () => {
  it('counts a side as fully covered at most once, and a zero-length side as covered', () => {
    const board = boardWith(envOf(), [
      [200, 200, 300, 100],
      [200, 432, 300, 100],
    ]);
    expect(probe(board, 250, 332, 100, 68, -1)).toBe(true);
    expect(hold(board, 100, 68)).toBe(2);
    expect(probe(board, 250, 332, 0, 68, -1)).toBe(true);
    expect(hold(board, 0, 68)).toBe(2);
  });
});
