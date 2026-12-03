import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { join, pieceOf } from '../src/salon/blocks';
import { createBoard, place, probe } from '../src/salon/board';
import { contactBonus, flushCredit, lowCost, norm, outside, positionCost, reach, reachParts } from '../src/salon/cost';
import { choosePlan, type Plan } from '../src/salon/plan';
import { COST_FOCAL_ALIGNED, GRAVITY_BELOW } from '../src/salon/tuning';
import { boardWith, envOf, IN, item, obstacle, SQUARE, variantOf } from './salon.helpers';

describe('norm', () => {
  it('is the p-norm for powers of two', () => {
    expect(norm(3, 4, 2)).toBe(5);
    expect(norm(3, 4, 1)).toBe(7);
    expect(norm(3, 4, 4)).toBeCloseTo(Math.pow(81 + 256, 1 / 4), 12);
    expect(norm(3, 4, 8)).toBeCloseTo(Math.pow(3 ** 8 + 4 ** 8, 1 / 8), 12);
    expect(norm(0, 0, 8)).toBe(0);
  });

  it('approaches the larger side as p grows', () => {
    expect(norm(10, 10, 2)).toBeGreaterThan(norm(10, 10, 4));
    expect(norm(10, 10, 4)).toBeGreaterThan(norm(10, 10, 8));
    expect(norm(10, 10, 8)).toBeGreaterThan(10);
  });
});

describe('outside', () => {
  it('is zero inside the target and counts every side it sticks out of', () => {
    const board = boardWith(envOf(), [], { target: { x: 400, y: 400, w: 400, h: 400 } });
    expect(outside(board, 400, 400, 100, 100)).toBe(0);
    expect(outside(board, 390, 400, 100, 100)).toBe(10);
    expect(outside(board, 750, 750, 100, 100)).toBe(100);
    expect(outside(board, 390, 380, 100, 100)).toBe(30);
  });

  it('measures against the nearest of several target boxes', () => {
    const env = envOf();
    const pieces = [pieceOf(item('a', 100, 100))];
    const variant = { ...variantOf(pieces, env.zone), targets: [{ x: 0, y: 0, w: 200, h: 200 }, { x: 0, y: 300, w: 200, h: 100 }] };
    const board = createBoard(env, choosePlan(env, [item('a', 100, 100)]), variant, 10);
    expect(outside(board, 0, 300, 100, 100)).toBe(0);
    expect(outside(board, 0, 310, 100, 100)).toBe(10);
    expect(outside(board, 0, 210, 100, 100)).toBe(90);
  });
});

describe('reach', () => {
  it('region plan: far extent from the focal point, the same at a far side as at a far corner', () => {
    const target = { x: 0, y: 0, w: 800, h: 400 };
    // The focal point (the plan's axis at its anchor height) in the middle of the target.
    const plan: Plan = { mode: 'region', region: SQUARE, axisX: 400, anchorY: 200, center: null };
    const board = boardWith(envOf(), [], { target, plan, variant: { norm: 8 } });
    const center = reach(board, 350, 150, 100, 100);
    const side = reach(board, 700, 150, 100, 100);
    const corner = reach(board, 700, 300, 100, 100);
    expect(center).toBeLessThan(side);
    // On the target's edge the stretched extent is the scale (300) on that axis.
    expect(side).toBeGreaterThanOrEqual(300);
    expect(side).toBeLessThan(301);
    expect(corner / side).toBeLessThan(1.1); // boxy norm: a corner is barely further than a side
    const round = boardWith(envOf(), [], { target, plan, variant: { norm: 2 } });
    expect(reach(round, 700, 300, 100, 100) / reach(round, 700, 150, 100, 100)).toBeGreaterThan(1.3);
  });

  it('centerpiece plan: how far the piece sticks out past the obstacle, with a pull to the axis above it', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const env = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const frames = [item('a', 160, 160)];
    const board = createBoard(env, choosePlan(env, frames), variantOf(frames.map(pieceOf), env.zone), 10);
    // Beside the TV within its height: only the width past the keep-out counts.
    expect(reach(board, 960 + 32, 640, 160, 160)).toBe(160);
    expect(reach(board, 960 + 32, 800, 160, 160)).toBe(160);
    // Above it on the axis: only the height past its top.
    expect(reach(board, 720, 960 + 32, 160, 160)).toBe(192);
    // Above it and off the axis: further out by a quarter of the offset.
    expect(reach(board, 640, 960 + 32, 160, 160)).toBe(192 + 0.25 * 80);
  });
});

describe('reachParts: gravity, more reluctant downward', () => {
  it('region plan: measured from the focal point; below it the vertical part is GRAVITY_BELOW times as far', () => {
    // Target 800 x 800 at the origin, the focal point in its middle; a 100 x 100 piece at x 350, centred 150 above vs 150 below.
    const plan: Plan = { mode: 'region', region: SQUARE, axisX: 400, anchorY: 400, center: null };
    const board = boardWith(envOf(), [], { target: { x: 0, y: 0, w: 800, h: 800 }, plan });
    expect([board.startX, board.startY]).toEqual([400, 400]);
    const above = reachParts(board, 350, 500, 100, 100);
    const below = reachParts(board, 350, 200, 100, 100);
    expect(GRAVITY_BELOW).toBe(1.5);
    expect(below.ey).toBeCloseTo(1.5 * above.ey, 9);
    expect(below.ex).toBe(above.ex);
    // Far extent over the target's half-size, times the scale (800 + 800) / 4: 200 above, 1.5 x 200 below.
    expect(above).toEqual({ ex: 50, ey: 200 });
    expect(below.ey).toBe(300);
    // Level with the focal point (centred on it) a piece pays only its half-height, as above it; a sixteenth lower
    // and its whole extent counts GRAVITY_BELOW times. A level neighbour costs no more than one stacked above.
    expect(reachParts(board, 350, 350, 100, 100).ey).toBe(50);
    expect(reachParts(board, 350, 360, 100, 100).ey).toBe(60);
    expect(reachParts(board, 350, 349, 100, 100).ey).toBe(1.5 * 51);
    expect(reach(board, 350, 200, 100, 100)).toBe(norm(50, 300, 2));
  });

  it('region plan: once the focal frame is placed, measured from its centre, not the focal point', () => {
    // Focal point (400, 400), but the focal frame was put at (500, 500), 100 x 100: centre (550, 550).
    const plan: Plan = { mode: 'region', region: SQUARE, axisX: 400, anchorY: 400, center: null };
    const board = boardWith(envOf(), [[500, 500, 100, 100]], { target: { x: 0, y: 0, w: 800, h: 800 }, plan });
    expect([board.startX, board.startY]).toEqual([400, 400]);
    // Centred 150 above it and 150 left of it: (150 + 50) / 400 x 400 on each axis.
    expect(reachParts(board, 350, 650, 100, 100)).toEqual({ ex: 200, ey: 200 });
    // Centred 150 below it: 1.5 x 200. Measured from the focal point it would be above the line and cost 100.
    expect(reachParts(board, 350, 350, 100, 100)).toEqual({ ex: 200, ey: 300 });
  });

  it('centerpiece: 64 below the TV\'s bottom costs GRAVITY_BELOW times 64 above its top', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const env = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const frames = [item('a', 160, 160)];
    const board = createBoard(env, choosePlan(env, frames), variantOf(frames.map(pieceOf), env.zone), 10);
    // Right of the TV at its clearance, sticking 64 above its top or 64 below its bottom.
    const partsAbove = reachParts(board, 960 + 32, 960 + 64 - 160, 160, 160);
    const partsBelow = reachParts(board, 960 + 32, 640 - 64, 160, 160);
    expect(partsBelow.ex).toBe(partsAbove.ex);
    // Off the axis both carry the same row pull, a quarter of the 272 between the piece's centre and the axis.
    const pull = 0.25 * 272;
    expect(partsAbove.ey).toBe(64 + pull);
    expect(partsBelow.ey - pull).toBeCloseTo(1.5 * (partsAbove.ey - pull), 9);
    // On the axis, the row pull is nothing: the vertical parts alone.
    const onAxisAbove = reachParts(board, 720, 960 + 32, 160, 160);
    const onAxisBelow = reachParts(board, 720, 640 - 32 - 160, 160, 160);
    expect(onAxisAbove.ey).toBe(192);
    expect(onAxisBelow.ey).toBeCloseTo(1.5 * onAxisAbove.ey, 9);
  });
});

describe('lowCost', () => {
  // Anchor 58": the low line is 18" below it, at 40" (640).
  const env = envOf([], SQUARE, { anchorY: 928 });

  it('charges COST_LOW per sixteenth of a frame\'s centre below the low line, nothing at or above it', () => {
    expect(lowCost(env, 400, 160)).toBe(320); // centre 480, 160 below
    expect(lowCost(env, 640, 160)).toBe(0); // centre 720
    expect(lowCost(env, 560, 160)).toBe(0); // centre exactly on the line
  });
});

describe('positionCost', () => {
  const target = { x: 400, y: 400, w: 800, h: 800 };

  it('first piece of a region plan: distance from the start point', () => {
    const board = boardWith(envOf(), [], { target });
    expect(positionCost(board, 750, 750, 100, 100)).toBe(0);
    expect(positionCost(board, 780, 790, 100, 100)).toBe(50);
  });

  it('bottom-left packing: lowest first, then leftmost', () => {
    const board = boardWith(envOf(), [[0, 0, 100, 100]], { variant: { bottomLeft: true } });
    expect(positionCost(board, 1500, 0, 100, 100)).toBeLessThan(positionCost(board, 0, 2, 100, 100));
    expect(positionCost(board, 100, 2, 100, 100)).toBeLessThan(positionCost(board, 102, 2, 100, 100));
    expect(contactBonus(board)).toBe(0);
  });

  it('charges 2 per sixteenth outside the target', () => {
    const board = boardWith(envOf(), [[700, 700, 200, 200]], { target });
    // Two positions mirrored about the cluster, one sticking 20 out of the target.
    const insideCost = positionCost(board, 932, 720, 100, 100);
    const outsideCost = positionCost(board, 932 + 188, 720, 100, 100);
    expect(outsideCost - insideCost).toBeGreaterThan(2 * 20);
  });

  it('rewards an edge on the target and an edge on the cluster box', () => {
    // The pieces are 200 high, so a 100 x 200 piece is of the modal height and its bottom and top count too.
    const board = boardWith(envOf(), [
      [700, 700, 200, 200],
      [700, 932, 200, 200],
    ], { target });
    expect(board.modalH).toBe(200);
    // Same spot one sixteenth apart: on the cluster's bottom edge line or just off it.
    const on = positionCost(board, 932, 700, 100, 200);
    const off = positionCost(board, 932, 702, 100, 200);
    expect(off - on).toBeGreaterThan(90);
    expect(off - on).toBeLessThan(100);
    // On the target's left edge: 0.5 per sixteenth of the piece's height.
    const flush = positionCost(board, 400, 760, 100, 100);
    const near = positionCost(board, 402, 760, 100, 100);
    expect(near - flush).toBeGreaterThan(45);
    expect(near - flush).toBeLessThan(55);
  });

  it('rewards bottom and top edges on the target and the cluster box only for a piece of the modal height', () => {
    const board = boardWith(envOf(), [[700, 700, 200, 200]], { target });
    // A 100 x 100 piece on the cluster's bottom line, or a sixteenth off it: no shelf credit either way.
    const on = positionCost(board, 932, 700, 100, 100);
    const off = positionCost(board, 932, 702, 100, 100);
    expect(Math.abs(off - on)).toBeLessThan(10);
    // Its bottom on the target's bottom edge earns nothing; its left edge on the target's left edge still does.
    expect(Math.abs(positionCost(board, 932, 400, 100, 100) - positionCost(board, 932, 402, 100, 100))).toBeLessThan(10);
  });

  it('charges for pulling the center of mass off the axis', () => {
    const board = boardWith(envOf(), [[700, 700, 200, 200]], { target });
    // The cluster sits on the axis (800). Left and right of it cost the same; both more than above it.
    const left = positionCost(board, 568, 750, 100, 100);
    const right = positionCost(board, 932, 750, 100, 100);
    expect(left).toBeCloseTo(right, 9);
    place(board, pieceOf(item('z', 100, 100)), 932, 750);
    // Now the mass leans right, so the left side is cheaper.
    expect(positionCost(board, 568, 750, 100, 100)).toBeLessThan(positionCost(board, 1064, 750, 100, 100));
  });

  it('pulls a small piece toward the middle less than a large one', () => {
    const big = boardWith(envOf(), [[700, 700, 200, 200]], { target });
    // maxArea is 40,000 here; a 60 x 60 piece is scaled by the floor of 0.4.
    const far = positionCost(big, 1100, 1100, 60, 60) - positionCost(big, 932, 760, 60, 60);
    const farBig = positionCost(big, 1000, 1000, 200, 200) - positionCost(big, 932, 700, 200, 200);
    expect(far).toBeGreaterThan(0);
    expect(farBig).toBeGreaterThan(far);
  });

  it('adds lowCost: the same spot costs COST_LOW more per sixteenth its centre is under the low line', () => {
    // One plan for both, so only the low line moves: at anchor 50" it is at 32" (512), at 68.75" at 50.75" (812).
    const plan: Plan = { mode: 'region', region: SQUARE, axisX: 800, anchorY: 800, center: null };
    const high = boardWith(envOf([], SQUARE, { anchorY: 800 }), [[700, 700, 200, 200]], { target, plan });
    const raised = boardWith(envOf([], SQUARE, { anchorY: 1100 }), [[700, 700, 200, 200]], { target, plan });
    // Centre 750: 62 under the raised line, above the other.
    expect(positionCost(raised, 932, 700, 100, 100) - positionCost(high, 932, 700, 100, 100)).toBe(124);
  });

  it('charges a block of small frames per frame: the lower frame of a stack centred on the low line is low', () => {
    // A 100 x 100 frame stacked on another (gap 32): 232 tall. Centred on the low line (640 at anchor 928), the block
    // itself is not low, but its lower frame's centre is 66 under the line, its upper one 66 over it.
    const env = envOf([], SQUARE, { anchorY: 928 });
    const plan: Plan = { mode: 'region', region: SQUARE, axisX: 800, anchorY: 928, center: null };
    const stack = join(pieceOf(item('a', 100, 100)), pieceOf(item('b', 100, 100)), 'column', 32, 2);
    expect(stack.h).toBe(232);
    const board = boardWith(env, [[700, 700, 200, 200]], { target, plan });
    const y = 640 - 116;
    expect(lowCost(env, y, 232)).toBe(0);
    expect(positionCost(board, 932, y, 100, 232, stack.members) - positionCost(board, 932, y, 100, 232)).toBe(2 * 66);
    // A plain frame is charged as before, with or without its member list.
    const single = pieceOf(item('c', 100, 232));
    expect(positionCost(board, 932, y, 100, 232, single.members)).toBe(positionCost(board, 932, y, 100, 232));
  });

  it('bottom-left packing pays no lowCost', () => {
    const plan: Plan = { mode: 'region', region: SQUARE, axisX: 800, anchorY: 800, center: null };
    const opts = { plan, variant: { bottomLeft: true } };
    const low = boardWith(envOf([], SQUARE, { anchorY: 1600 }), [[0, 0, 100, 100]], opts);
    const plain = boardWith(envOf([], SQUARE, { anchorY: 800 }), [[0, 0, 100, 100]], opts);
    expect(positionCost(low, 100, 0, 100, 100)).toBe(positionCost(plain, 100, 0, 100, 100));
  });

  it('copes with pieces of no area', () => {
    const board = boardWith(envOf(), [[700, 700, 0, 0]], { target });
    expect(Number.isFinite(positionCost(board, 732, 700, 0, 0))).toBe(true);
  });
});

describe('flushCredit', () => {
  it('is the length of edge on a target edge, bottom and top only for a piece of the modal height', () => {
    const env = envOf();
    const pieces = [item('a', 100, 160), item('b', 120, 160), item('c', 100, 120)].map(pieceOf);
    const board = createBoard(env, choosePlan(env, [item('a', 100, 160)]), variantOf(pieces, { x: 0, y: 0, w: 400, h: 400 }), 10);
    expect(board.modalH).toBe(160);
    expect(flushCredit(board, 0, 0, 100, 120)).toBe(120);
    expect(flushCredit(board, 0, 0, 100, 160)).toBe(260);
    // Top right corner: right edge and, at the modal height, the top.
    expect(flushCredit(board, 300, 240, 100, 160)).toBe(260);
    expect(flushCredit(board, 300, 280, 100, 120)).toBe(120);
    expect(flushCredit(board, 100, 100, 100, 160)).toBe(0);
  });
});

describe('contactBonus', () => {
  it('rewards touching length, aligned edges and touched sides', () => {
    const board = boardWith(envOf(), [
      [500, 500, 100, 100],
      [632, 500, 100, 60],
    ]);
    expect(probe(board, 500, 632, 100, 100, -1)).toBe(true);
    // 100 of contact, two aligned edges, one side; and the first piece is the focal piece: three lines shared with it.
    expect(contactBonus(board)).toBe(0.25 * 100 + 24 * 2 + 32 + COST_FOCAL_ALIGNED * 3);
    expect(probe(board, 632, 592, 100, 100, -1)).toBe(true);
    // 8 + 100 of contact on two sides, two aligned edges.
    expect(contactBonus(board)).toBe(0.25 * 108 + 24 * 2 + 32 * 2);
    expect(probe(board, 1000, 1000, 100, 100, -1)).toBe(true);
    expect(contactBonus(board)).toBe(0);
  });

  it('takes COST_FOCAL_ALIGNED off per edge or centre line shared with the focal piece it touches', () => {
    // Region plan: the first piece placed is the focal piece.
    const board = boardWith(envOf(), [
      [500, 500, 100, 100],
      [632, 500, 100, 60],
    ]);
    expect(COST_FOCAL_ALIGNED).toBe(48);
    // Stacked on the focal piece, same width: left, right and centre line shared.
    expect(probe(board, 500, 632, 100, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(3);
    expect(contactBonus(board)).toBe(0.25 * 100 + 24 * 2 + 32 + 48 * 3);
    // On the second piece instead: no focal bonus.
    expect(probe(board, 632, 592, 100, 100, -1)).toBe(true);
    expect(board.alignedFocal).toBe(0);
  });
});
