import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { Box } from '../src/salon/box';
import { choosePlan, type Plan } from '../src/salon/plan';
import { relation, SCORE_TERMS, scoreLayout, together } from '../src/salon/score';
import { lines } from '../src/salon/shape';
import { BESIDE_HEIGHT_REACH, BESIDE_WEIGHTS, CENTERPIECE_WEIGHTS, CENTRE_REACH, RELATION_REACH, SCORE_WEIGHTS, STRAGGLER_SIDES } from '../src/salon/tuning';
import { envOf, IN, item, obstacle, piece, SQUARE, voidArea } from './salon.helpers';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const env = envOf([], SQUARE, { anchorY: 800 });
const plan: Plan = { mode: 'region', region: SQUARE, axisX: 800, anchorY: 800, center: null };

/** A 2 x 2 grid of equal frames, the gap apart, centered on the anchor. */
const grid = [box(584, 584, 200, 200), box(816, 584, 200, 200), box(584, 816, 200, 200), box(816, 816, 200, 200)];

describe('scoreLayout', () => {
  it('has a weight for every term', () => {
    expect(SCORE_TERMS).toHaveLength(17);
    for (const term of SCORE_TERMS) expect(SCORE_WEIGHTS[term]).toBeGreaterThan(0);
  });

  it('gives fewer than two frames a perfect score', () => {
    expect(scoreLayout([], env, plan).total).toBe(1);
    const one = scoreLayout([box(0, 0, 10, 10)], env, plan);
    expect(one.total).toBe(1);
    for (const term of SCORE_TERMS) expect(one[term]).toBe(1);
  });

  it('scores a tight, centered grid of equal frames at the top of most terms', () => {
    const s = scoreLayout(grid, env, plan);
    expect(s).toMatchObject({ attached: 1, straggler: 1, height: 1, center: 1, aspect: 1, balance: 1, lines: 1, gaps: 1 });
    // Every side of the outline is frame edge except the gap in its middle.
    expect(s.edge).toBeCloseTo(400 / 432, 10);
    // Fill counts half a gap around each frame, so a gapped grid is exactly full.
    expect(s.fill).toBe(1);
    // No frame is "the largest in the middle": each is half the cluster's half-size off-center.
    expect(s.anchor).toBeCloseTo(1 - 116 / 216, 10);
    expect(s.total).toBeGreaterThan(0.94);
    expect(s.total).toBeLessThan(1);
  });

  it('marks down a frame that hangs off the cluster', () => {
    const base = scoreLayout(grid, env, plan);
    const dangling = scoreLayout([...grid, box(1048, 1048, 100, 100)], env, plan);
    expect(dangling.straggler).toBe(0);
    expect(dangling.fill).toBeLessThan(base.fill);
    expect(dangling.edge).toBeLessThan(base.edge);
    expect(dangling.total).toBeLessThan(base.total - 0.1);
    // Half a side covered: short of the STRAGGLER_SIDES it takes to be held.
    const half = scoreLayout([...grid, box(1048, 916, 100, 200)], env, plan);
    expect(half.straggler).toBeCloseTo(0.5 / STRAGGLER_SIDES, 10);
  });

  it('marks down wide gaps and misaligned edges', () => {
    const loose = scoreLayout([grid[0]!, box(826, 590, 200, 200), grid[2]!, grid[3]!], env, plan);
    expect(loose.gaps).toBeLessThan(1);
    expect(loose.lines).toBeLessThan(1);
    expect(loose.attached).toBeLessThan(1);
    // A neighbour more than three gaps away is not counted as a neighbour at all.
    const apart = scoreLayout([box(0, 0, 100, 100), box(300, 0, 100, 100)], env, plan);
    expect(apart.gaps).toBe(1);
    expect(apart.straggler).toBe(0);
  });

  it('lines: shape.ts `lines` of the frames; a mixed row resting on a focal piece\'s keep-out is no accident', () => {
    // Three heights on one bottom line, and a tall frame beside them making the cluster 736 wide.
    const run = [box(500, 992, 160, 160), box(692, 992, 160, 224), box(884, 992, 160, 320), box(1076, 896, 160, 480)];
    expect(scoreLayout(run, env, plan).lines).toBe(lines(run, env.gap, env.q));
    expect(scoreLayout(run, env, plan).lines).toBe(0);
    // A TV (a short centerpiece, the focal piece) whose keep-out top is at 960 + 32: the same row rests on it.
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const tvPlan = choosePlan(tvEnv, [item('a', 160, 160)]);
    expect(tvPlan.center?.id).toBe('tv');
    expect(scoreLayout(run, tvEnv, tvPlan).lines).toBe(lines(run, env.gap, env.q, 992));
    expect(scoreLayout(run, tvEnv, tvPlan).lines).toBeCloseTo((3 * (544 / 736) ** 2) / 4, 12);
  });

  it('marks down a cluster off the anchor height or off the axis', () => {
    const shift = (dx: number, dy: number): Box[] => grid.map((b) => box(b.x + dx, b.y + dy, b.w, b.h));
    expect(scoreLayout(shift(0, 24), env, plan).height).toBeCloseTo(1 - 24 / CENTRE_REACH, 10);
    expect(scoreLayout(shift(0, -400), env, plan).height).toBe(0);
    expect(scoreLayout(shift(200, 0), env, plan).center).toBeCloseTo(0.5, 10);
    expect(scoreLayout(shift(200, 0), env, plan).balance).toBe(0);
    expect(scoreLayout(shift(200, 0), env, plan).height).toBe(1);
  });

  it('height is the visual centre against the centerline, 6" reach', () => {
    const at58 = envOf([], SQUARE, { anchorY: 928 });
    const on58: Plan = { ...plan, anchorY: 928 };
    // A large frame centred on the line and a small one well below it: the box's centre is 6 1/2" low, the visual centre is not.
    const heavy = scoreLayout([box(560, 688, 480, 480), box(784, 480, 32, 32)], at58, on58);
    expect(heavy.height).toBeGreaterThan(0.97);
    // Two frames side by side centred at 61": 3" off, half of the 6" reach.
    const s = scoreLayout([box(624, 896, 160, 160), box(816, 896, 160, 160)], at58, on58);
    expect(s.height).toBeCloseTo(0.5, 9);
  });

  it('low: 1 less twice the share of frames centred under the low line', () => {
    // Anchor 58": the low line is at 40" (640).
    const at58 = envOf([], SQUARE, { anchorY: 928 });
    const on58: Plan = { ...plan, anchorY: 928 };
    const fourFramesOneLow = [box(600, 900, 160, 160), box(792, 900, 160, 160), box(600, 708, 160, 160), box(792, 400, 160, 160)];
    expect(scoreLayout(fourFramesOneLow, at58, on58).low).toBe(0.5);
    // A frame centred exactly on the line is not low; half the frames low scores nothing, and more cannot go below 0.
    const onLine = fourFramesOneLow.map((b, i) => (i === 3 ? box(b.x, 560, b.w, b.h) : b));
    expect(scoreLayout(onLine, at58, on58).low).toBe(1);
    const twoLow = [box(600, 900, 160, 160), box(792, 900, 160, 160), box(600, 400, 160, 160), box(792, 400, 160, 160)];
    expect(scoreLayout(twoLow, at58, on58).low).toBe(0);
    expect(scoreLayout(twoLow.map((b) => box(b.x, 300, b.w, b.h)), at58, on58).low).toBe(0);
  });

  it('low has the same weight in every plan kind: region, around a centerpiece, and beside a piece', () => {
    // Task 7 restored the full weight beside a piece (it was half, a stopgap from Task 4): the levels a block is tried
    // at include one with the frames' centre on the line, so a block standing low on a TV's bottom line now pays for it.
    expect(SCORE_WEIGHTS.low).toBeGreaterThan(0);
    expect(CENTERPIECE_WEIGHTS.low).toBe(SCORE_WEIGHTS.low);
    expect(BESIDE_WEIGHTS.low).toBe(SCORE_WEIGHTS.low);
  });

  it('wants the largest frame in the middle', () => {
    const centered = [box(700, 700, 200, 200), box(568, 700, 100, 200), box(932, 700, 100, 200)];
    const aside = [box(568, 700, 200, 200), box(800, 700, 100, 200), box(932, 700, 100, 200)];
    expect(scoreLayout(centered, env, plan).anchor).toBe(1);
    expect(scoreLayout(aside, env, plan).anchor).toBeLessThan(0.6);
  });

  it('marks down a very wide or very tall cluster unless the region forces it', () => {
    const row = Array.from({ length: 6 }, (_, i) => box(100 + i * 132, 750, 100, 100));
    expect(scoreLayout(row, env, plan).aspect).toBeLessThan(0.1);
    const column = Array.from({ length: 6 }, (_, i) => box(750, 100 + i * 132, 100, 100));
    expect(scoreLayout(column, env, plan).aspect).toBeLessThan(0.1);
    // The same row in a region it nearly fills: nothing else was possible.
    const tight = { ...plan, region: rect(100, 745, 800, 110), axisX: 500 };
    expect(scoreLayout(row, env, tight).aspect).toBe(1);
    const tall = { ...plan, region: rect(745, 100, 110, 800) };
    expect(scoreLayout(column, env, tall).aspect).toBe(1);
    // A row in a region with room for a second row was a choice, and so was a column beside free wall.
    expect(scoreLayout(row, env, { ...plan, region: rect(100, 700, 800, 400), axisX: 500 }).aspect).toBeLessThan(0.1);
    expect(scoreLayout(column, env, { ...plan, region: rect(700, 100, 400, 800) }).aspect).toBeLessThan(0.1);
  });

  it('does not count a wrapped keep-out as a hole, or its side of the outline as ragged', () => {
    // A U around a switch: without the obstacle the middle is empty.
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    const open = scoreLayout(u, env, plan);
    const sw = envOf([obstacle('switch', rect(780, 780, 104, 104), 48)], SQUARE, { anchorY: 800 });
    const wrapped = scoreLayout(u, sw, plan);
    expect(wrapped.fill).toBeGreaterThan(open.fill);
    expect(wrapped.edge).toBeGreaterThan(open.edge);
    // An obstacle outside the cluster changes nothing.
    const far = envOf([obstacle('vent', rect(0, 0, 50, 50), 10)], SQUARE, { anchorY: 800 });
    expect(scoreLayout(u, far, plan)).toEqual(open);
  });

  it('does not raise fill or edge for a void inside the cluster, as it does for an obstacle', () => {
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    const hole = rect(780, 780, 104, 104);
    const open = scoreLayout(u, env, plan);
    const asVoid = scoreLayout(u, envOf([voidArea('keep', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    const asObstacle = scoreLayout(u, envOf([obstacle('switch', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    expect(asObstacle.fill).toBeGreaterThan(open.fill);
    expect(asVoid.fill).toBe(open.fill);
    expect(asVoid.edge).toBe(open.edge);
    expect(asVoid).toEqual(open);
  });

  it('does not lower clear for a void inside the cluster: it is a hole the user asked for, not a switch in the way', () => {
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    const hole = rect(780, 780, 104, 104);
    const asObstacle = scoreLayout(u, envOf([obstacle('switch', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    const asVoid = scoreLayout(u, envOf([voidArea('keep', hole, 48)], SQUARE, { anchorY: 800 }), plan);
    expect(asObstacle.clear).toBeLessThan(1);
    expect(asVoid.clear).toBe(1);
    // Nor does it cover the rim for outline, as a keep-out the cluster wraps does.
    expect(asVoid.outline).toBe(scoreLayout(u, env, plan).outline);
  });

  it('counts an obstacle on each side of the outline', () => {
    const pair = [box(600, 600, 100, 100), box(900, 900, 100, 100)];
    const bare = scoreLayout(pair, env, plan).edge;
    for (const r of [rect(580, 700, 60, 200), rect(960, 700, 60, 200), rect(700, 580, 200, 60), rect(700, 960, 200, 60)]) {
      const withObstacle = envOf([obstacle('o', r, 0)], SQUARE, { anchorY: 800 });
      expect(scoreLayout(pair, withObstacle, plan).edge).toBeGreaterThan(bare);
    }
  });

  it('around a centerpiece: the obstacle holds frames and the largest frame need not be central', () => {
    const tv = obstacle('tv', rect(40 * IN, 40 * IN, 20 * IN, 20 * IN), 32);
    const tvEnv = envOf([tv], SQUARE, { anchorY: 50 * IN });
    const tvPlan = choosePlan(tvEnv, [item('a', 160, 320)]);
    const flank = [box(640 - 32 - 160, 640, 160, 320), box(960 + 32, 640, 160, 320)];
    const s = scoreLayout(flank, tvEnv, tvPlan);
    expect(s).toMatchObject({ anchor: 1, aspect: 1, straggler: 1, center: 1, balance: 1, edge: 1, mirror: 1, structure: 1 });
    // Frames that do not face each other at all still count as attached, through the TV.
    expect(s.attached).toBe(0.5);
    // Lopsided: the cluster's box is not centered on the TV.
    const lop = scoreLayout([flank[0]!, box(960 + 32, 640, 300, 320)], tvEnv, tvPlan);
    expect(lop.center).toBeLessThan(1);
    expect(lop.mirror).toBeLessThan(1);
    // Columns either side and a row above are three clusters, each judged on its own.
    const above = scoreLayout([...flank, box(700, 992, 100, 100), box(832, 992, 100, 100)], tvEnv, tvPlan);
    expect(above.structure).toBe(1);
  });

  it('marks down a small obstacle inside the cluster, by the share of its keep-out that is', () => {
    const u = [box(500, 500, 200, 432), box(964, 500, 200, 432), box(732, 500, 200, 200)];
    expect(scoreLayout(u, env, plan).clear).toBe(1);
    const inside = envOf([obstacle('switch', rect(780, 780, 104, 104), 20)], SQUARE, { anchorY: 800 });
    expect(scoreLayout(u, inside, plan).clear).toBe(0);
    const half = envOf([obstacle('switch', rect(800, 912, 64, 40), 0)], SQUARE, { anchorY: 800 });
    expect(scoreLayout(u, half, plan).clear).toBeCloseTo(0.5, 10);
  });

  it('scores rows and columns that line up above a pinwheel', () => {
    const s = scoreLayout(grid, env, plan);
    expect(s).toMatchObject({ tidy: 1, structure: 1, outline: 1, mirror: 1, clear: 1 });
    // Four frames chasing each other round a hole: no straight cut separates them.
    const pinwheel = [box(600, 600, 232, 100), box(864, 600, 100, 232), box(732, 864, 232, 100), box(600, 732, 100, 232)];
    const p = scoreLayout(pinwheel, env, plan);
    expect(p.structure).toBe(0);
    expect(p.total).toBeLessThan(s.total);
  });

  it('never returns NaN, even for frames of no size', () => {
    for (const frames of [[box(5, 5, 0, 0), box(5, 5, 0, 0)], [box(0, 0, 0, 100), box(0, 132, 0, 100)], [box(0, 0, 100, 0), box(132, 0, 100, 0)]]) {
      const zero = envOf([], rect(0, 0, 0, 0), { gap: 0 });
      const s = scoreLayout(frames, zero, { ...plan, region: zero.zone });
      for (const term of SCORE_TERMS) expect(Number.isNaN(s[term])).toBe(false);
      expect(Number.isNaN(s.total)).toBe(false);
    }
  });
});

describe('scoreLayout beside a staying piece (docs/spikes/salon-locked.md)', () => {
  // A 400 x 300 piece at the left of the square zone, at the anchor height, held at a 64 clearance.
  const art = piece('art', rect(100, 650, 400, 300), 64);
  const besideEnv = envOf([art], SQUARE, { anchorY: 800 });
  const besidePlan = choosePlan(besideEnv, [item('a', 200, 200)]);
  const k = 500 + 64;
  // A block of four 132-pitch frames standing against the piece, bottom and top on its lines.
  const block = [box(k, 650, 134, 134), box(k + 166, 650, 134, 134), box(k, 816, 134, 134), box(k + 166, 816, 134, 134)];

  it('is the beside plan, and the block stands against the piece sharing both its lines', () => {
    expect(besidePlan).toMatchObject({ mode: 'beside', side: 1 });
    const s = scoreLayout(block, besideEnv, besidePlan);
    expect(s).toMatchObject({ relation: 1, together: 1, anchor: 1, mirror: 1 });
  });

  it('weighs every term over BESIDE_WEIGHTS; a region or centerpiece layout over SCORE_WEIGHTS alone, its two beside terms 1', () => {
    const s = scoreLayout(block, besideEnv, besidePlan);
    const keys = Object.keys(BESIDE_WEIGHTS) as Array<keyof typeof BESIDE_WEIGHTS>;
    const sum = keys.reduce((a, t) => a + BESIDE_WEIGHTS[t] * s[t], 0);
    const weights = keys.reduce((a, t) => a + BESIDE_WEIGHTS[t], 0);
    expect(s.total).toBeCloseTo(sum / weights, 12);
    const r = scoreLayout(grid, env, plan);
    expect(r).toMatchObject({ relation: 1, together: 1 });
    const base = SCORE_TERMS.reduce((a, t) => a + SCORE_WEIGHTS[t] * r[t], 0) / SCORE_TERMS.reduce((a, t) => a + SCORE_WEIGHTS[t], 0);
    expect(r.total).toBe(base);
  });

  it('height: the frames\' visual centre against the centerline, nothing at BESIDE_HEIGHT_REACH of the zone\'s height', () => {
    // The block's frames are centred on 800, the anchor: full marks. Raised 100 the piece and block's box would be
    // centred 50 off; what counts is the frames' own centre, 100 off, against a sixth of the 1600 zone.
    expect(scoreLayout(block, besideEnv, besidePlan).height).toBe(1);
    const up = (d: number) => block.map((b) => box(b.x, b.y + d, b.w, b.h));
    expect(scoreLayout(up(100), besideEnv, besidePlan).height).toBeCloseTo(1 - 100 / (1600 * BESIDE_HEIGHT_REACH), 10);
    expect(scoreLayout(up(-100), besideEnv, besidePlan).height).toBeCloseTo(1 - 100 / (1600 * BESIDE_HEIGHT_REACH), 10);
    expect(scoreLayout(up(300), besideEnv, besidePlan).height).toBe(0);
  });

  it('height: a frame under the piece is left out of the centre and scored as off by the full reach', () => {
    // The block raised 60 is 60 off the line. A fifth frame of the same size under the piece (within its width, below its
    // top) would pull the five's centre down to 800 + 60 - (800 + 60 - 467) / 5 = 781.4, nearer the line; instead it is
    // left out and its fifth of the area scores nothing.
    const raised = block.map((b) => box(b.x, b.y + 60, b.w, b.h));
    const withUnder = [...raised, box(200, 400, 134, 134)];
    const alone = scoreLayout(raised, besideEnv, besidePlan).height;
    expect(alone).toBeCloseTo(1 - 60 / (1600 * BESIDE_HEIGHT_REACH), 10);
    expect(scoreLayout(withUnder, besideEnv, besidePlan).height).toBeCloseTo((4 / 5) * alone, 10);
    // A frame beside the piece, below its top but outside its width, still counts.
    expect(scoreLayout([...block, box(k, 400, 134, 134)], besideEnv, besidePlan).height).toBeLessThan(1);
    // All frames under the piece: nothing.
    expect(scoreLayout([box(150, 300, 134, 134), box(320, 300, 134, 134)], besideEnv, besidePlan).height).toBe(0);
  });

  it('judges the piece and the frames as one shape: the piece is filled wall, and its keep-out covers the rim', () => {
    const s = scoreLayout(block, besideEnv, besidePlan);
    // Without the piece in the box the same block is a perfect little grid; with it, the outline is the piece's and the block's.
    expect(s.outline).toBeGreaterThan(0.9);
    expect(s.fill).toBeGreaterThan(0.9);
    // A block twice as tall, bottom on the piece's line, leaves a deep space above the piece: the composite's outline shows it.
    const tall = [...block, box(k, 982, 134, 134), box(k + 166, 982, 134, 134), box(k, 1148, 134, 134), box(k + 166, 1148, 134, 134)];
    expect(scoreLayout(tall, besideEnv, besidePlan).outline).toBeLessThan(s.outline - 0.1);
  });

  it('judges the frames\' own block too: a tower beside the piece makes a fine rectangle with it, and is still a tower', () => {
    const tower = Array.from({ length: 5 }, (_, i) => box(k, 650 + i * 166, 134, 134));
    const s = scoreLayout(tower, besideEnv, besidePlan);
    expect(s.aspect).toBeLessThan(0.1);
    // The square block is fine on its own; what it loses is the piece and block together being 2.5 times as wide as tall.
    expect(scoreLayout(block, besideEnv, besidePlan).aspect).toBeCloseTo(1 - Math.log2(764 / 300 / 2.2), 10);
  });

  it('center: the piece and frames against the zone\'s middle; balance: their mass, the piece\'s included, against their own', () => {
    const s = scoreLayout(block, besideEnv, besidePlan);
    // Piece and block span 100..864, centered on 482; the zone's middle is 800 and a quarter of its width 400.
    expect(s.center).toBeCloseTo(1 - (800 - 482) / 400, 10);
    expect(s.balance).toBeGreaterThan(0);
    expect(s.balance).toBeLessThan(1);
  });
});

describe('relation and together', () => {
  const art = { id: 'art', box: rect(100, 650, 400, 300), clearance: 64, large: true, void: false, piece: true };
  const k = 564;

  it('relation: 1 against the piece at its clearance on a shared line, falling to 0 at RELATION_REACH gaps', () => {
    const gap = 32;
    expect(relation([box(k, 650, 100, 100)], art, 1, gap)).toBe(1);
    expect(relation([box(k, 850, 100, 100)], art, 1, gap)).toBe(1); // top line
    expect(relation([box(k, 750, 100, 100)], art, 1, gap)).toBe(1); // middle line
    expect(relation([box(k + gap, 650, 100, 100)], art, 1, gap)).toBeCloseTo(1 - 1 / RELATION_REACH, 10);
    expect(relation([box(k + RELATION_REACH * gap, 650, 100, 100)], art, 1, gap)).toBe(0);
    expect(relation([box(k, 650 + 16, 100, 100)], art, 1, gap)).toBeCloseTo(1 - 16 / (RELATION_REACH * gap), 10);
    // Frames above the piece are not beside it; with none beside it there is no relation.
    expect(relation([box(100, 1000, 100, 100)], art, 1, gap)).toBe(0);
    // On the left: the frames' right edge at the clearance.
    expect(relation([box(100 - 64 - 100, 650, 100, 100)], art, -1, gap)).toBe(1);
    // Task 8: under a row standing on the keep-out (top 950 + 64), a block ending a gap under the row shares its line.
    const block = box(k, 700, 100, 1014 - gap - 700);
    expect(relation([block], art, 1, gap)).toBe(0.5); // its top a gap over the piece's, nothing under it shares it
    expect(relation([block, box(150, 1014, 100, 100)], art, 1, gap)).toBe(1);
  });

  it('together: the share of frame area in the largest group of frames within reach of each other', () => {
    const a = box(0, 0, 100, 100);
    const b = box(132, 0, 100, 100);
    const far = box(600, 0, 200, 100);
    expect(together([a, b], 32)).toBe(1);
    expect(together([a, b, far], 32)).toBe(0.5);
    expect(together([a, b, far], 400)).toBe(1);
    expect(together([], 32)).toBe(1);
  });
});
