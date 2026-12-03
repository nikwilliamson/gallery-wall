import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { salonClear, salonNarrow, salonTv } from '../src';
import { canonicalKey, similarity } from '../src/salon/canonical';
import { choosePlan } from '../src/salon/plan';
import { canonicalOrder } from '../src/salon/layout';
import { pack, packOnce } from '../src/salon/pack';
import { buildPool, centredFirst, cleanFirst, clearOfPiece, distinct, firstFit, heldTogether, type Ranked } from '../src/salon/pool';
import { scoreLayout } from '../src/salon/score';
import { BAND_EVALUATIONS, CENTRE_WARN, GREEDY_HANDICAP, LOW_REACH, POOL_SIZE, SAME_LOOK } from '../src/salon/tuning';
import { boundsOf } from '../src/salon/box';
import { compositionCentreY } from '../src/salon/centre';
import { bandedLayouts } from '../src/salon/banded';
import { makeVariants, variantCount } from '../src/salon/variants';
import { EXAMPLE_MIXES, exampleItems, exampleRuns } from './exampleRoom';
import { envOf, GAP, item, planOf } from './salon.helpers';

describe('centredFirst (region plans)', () => {
  it('moves a banded layout more than CENTRE_WARN further off the axis than the best greedy one just behind it', () => {
    const plan = { mode: 'region' as const, region: rect(0, 0, 1600, 1600), axisX: 800, anchorY: 800, center: null };
    const at = (key: string, x: number, rank: number, banded: boolean): Ranked =>
      ({ frames: [{ item: item(key, 200, 200), x, y: 700, w: 200, h: 200 }], score: {} as Ranked['score'], key, banded, rank }) as Ranked;
    // Box centres: far 1100 (300 off), near 750 (50 off), greedy 740 (60 off, the limit 60 + 48 = 108), late 700.
    const far = at('far', 1000, 0.9, true);
    const farther = at('farther', 1100, 0.88, true);
    const near = at('near', 650, 0.85, true);
    const greedy = at('greedy', 640, 0.8, false);
    const late = at('late', 600, 0.7, false);
    const out = centredFirst([far, farther, near, greedy, late], plan);
    expect(out.map((l) => l.key)).toEqual(['near', 'greedy', 'far', 'farther', 'late']);
    expect(out[2]!.rank).toBeLessThan(0.8);
    expect(out[3]!.rank).toBeGreaterThan(0.7);
    // No greedy layout, or a greedy one first: unchanged.
    expect(centredFirst([far, near], plan).map((l) => l.key)).toEqual(['far', 'near']);
    expect(centredFirst([greedy, far], plan).map((l) => l.key)).toEqual(['greedy', 'far']);
  });
});

describe('clearOfPiece (beside or around a staying piece)', () => {
  const tv = { id: 'tv', box: rect(0, 400, 800, 400), clearance: 96, large: true, void: false, piece: true };
  const beside = { mode: 'beside' as const, region: rect(900, 0, 700, 1600), axisX: 400, anchorY: 928, center: tv, side: 1 as const };
  const at = (key: string, x: number, y: number): Ranked =>
    ({ frames: [{ item: item(key, 160, 160), x, y, w: 160, h: 160 }], score: {} as Ranked['score'], key, banded: false, rank: 1 }) as Ranked;
  const under = at('under', 300, 100); // within the TV's width, below its top
  const clear = at('clear', 1000, 900);
  const alsoUnder = at('alsoUnder', 700, 600); // overlaps the TV's width by 100, bottom under its top

  it('drops the layouts with a frame under the piece when one has none', () => {
    expect(clearOfPiece([under, clear], beside).map((l) => l.key)).toEqual(['clear']);
  });

  it('keeps them all when every layout has one, and leaves a plan without a staying piece alone', () => {
    expect(clearOfPiece([under, alsoUnder], beside).map((l) => l.key)).toEqual(['under', 'alsoUnder']);
    expect(clearOfPiece([under, clear], { ...beside, center: { ...tv, piece: false } }).map((l) => l.key)).toEqual(['under', 'clear']);
  });
});

describe('heldTogether (beside or around a staying object)', () => {
  const tv = { id: 'tv', box: rect(0, 400, 800, 400), clearance: 96, large: true, void: false, piece: true };
  const beside = { mode: 'beside' as const, region: rect(900, 0, 700, 1600), axisX: 400, anchorY: 928, center: tv, side: 1 as const };
  const around = { mode: 'centerpiece' as const, region: rect(0, 0, 1600, 1600), axisX: 400, anchorY: 928, center: tv };
  const env = envOf();
  const at = (key: string, boxes: ReadonlyArray<readonly [number, number, number, number]>): Ranked =>
    ({ frames: boxes.map(([x, y, w, h], i) => ({ item: item(`${key}${i}`, w, h), x, y, w, h })), score: {} as Ranked['score'], key, banded: false, rank: 1 }) as Ranked;
  // Two frames a gap apart, side by side, stacked, or of two sizes: three looks that hold together.
  const row = at('row', [[1000, 600, 160, 160], [1192, 600, 160, 160]]);
  const stack = at('stack', [[1000, 600, 160, 160], [1000, 792, 160, 160]]);
  const pair = at('pair', [[1000, 600, 160, 160], [1192, 600, 200, 200]]);
  // Frames either side of the TV, each 32 off its keep-out: apart, unless the piece joins them.
  const flanks = at('flanks', [[-288, 600, 160, 160], [928, 600, 160, 160]]);

  it('drops the layouts with a frame apart when POOL_KEEP looks hold together; beside a piece the piece joins nothing', () => {
    expect(heldTogether([flanks, row, stack, pair], env, beside).map((l) => l.key)).toEqual(['row', 'stack', 'pair']);
  });

  it('with fewer looks that hold together, keeps the others behind them; with none, keeps the order', () => {
    expect(heldTogether([flanks, row], env, beside).map((l) => l.key)).toEqual(['row', 'flanks']);
    expect(heldTogether([flanks], env, beside).map((l) => l.key)).toEqual(['flanks']);
  });

  it('around a centerpiece the piece joins the blocks either side', () => {
    const apart = at('apart', [[1000, 600, 160, 160], [1400, 600, 160, 160]]);
    expect(heldTogether([apart, flanks], env, around).map((l) => l.key)).toEqual(['flanks', 'apart']);
  });
});

describe('cleanFirst (low frames)', () => {
  it('after the first layout, a centred one with a frame at knee height moves behind the last centred one without that no rule moved', () => {
    const env = envOf([], undefined, { anchorY: 912 }); // the low line at 912 - 288 = 624
    const at = (key: string, centres: readonly number[], rank: number): Ranked =>
      ({ frames: centres.map((cy, i) => ({ item: item(`${key}${i}`, 160, 160), x: 200 * i, y: cy - 80, w: 160, h: 160 })), score: { total: rank } as Ranked['score'], key, banded: true, rank }) as Ranked;
    // Centred on 912 either way; a pair 400 above and below hangs one frame at 512, under the low line.
    const low0 = at('low0', [1312, 512], 0.9);
    const low1 = at('low1', [1312, 512], 0.8);
    const high = at('high', [1312, 1312], 0.75); // off the line: neither clean nor moved
    const clean1 = at('clean1', [912], 0.7);
    const clean2 = at('clean2', [952, 872], 0.6);
    // Clean too, but not anchors: one a pool rule already moved (its rank under its score), and an extension layout.
    const moved = { ...at('moved', [912, 912], 0.55), score: { total: 0.9 } as Ranked['score'] };
    const tail = { ...at('tail', [912], 0.5), extension: true };
    const out = cleanFirst([low0, low1, high, clean1, clean2, moved, tail], env);
    expect(out.map((l) => l.key)).toEqual(['low0', 'high', 'clean1', 'clean2', 'low1', 'moved', 'tail']);
    expect(out.map((l) => l.rank)).toEqual([...out.map((l) => l.rank)].sort((a, b) => b - a));
  });
});

describe('buildPool', () => {
  it.each([salonClear, salonTv, salonNarrow])('$name: distinct layouts, best first', (fixture) => {
    const { env, plan } = planOf(fixture);
    const pool = buildPool(env, plan, fixture.items);
    expect(pool.unplaced).toEqual([]);
    expect(pool.layouts.length).toBeGreaterThanOrEqual(5);
    expect(pool.layouts.length).toBeLessThanOrEqual(POOL_SIZE);
    // Ranked by the score, a greedy layout's counting at GREEDY_HANDICAP (salon-r3: banded layouts rank first at equal scores).
    const ranks = pool.layouts.map((l) => l.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
    // Task 11: a layout keeps its rank (score x handicap) unless a pool rule moved it behind another, which lowers it.
    // Those not moved stay in rank order; each moved one is one a rule may move: `cleanFirst` (on the line, a frame under
    // the low line) or `centredFirst` (banded, more than CENTRE_WARN further off the axis than the first greedy layout).
    const own = (l: Ranked): number => l.score.total * (l.banded ? 1 : GREEDY_HANDICAP);
    const unmoved = pool.layouts.filter((l) => l.rank === own(l)).map((l) => l.rank);
    expect(unmoved).toEqual([...unmoved].sort((a, b) => b - a));
    const axisOff = (l: Ranked): number => {
      const bb = boundsOf(l.frames)!;
      return Math.abs(bb.x + bb.w / 2 - plan.axisX);
    };
    const greedy = pool.layouts.find((l) => !l.banded);
    for (const l of pool.layouts.filter((m) => m.rank !== own(m))) {
      expect(l.rank).toBeLessThan(own(l));
      const onLine = Math.abs(compositionCentreY(l.frames, null) - env.anchorY) <= CENTRE_WARN;
      const low = l.frames.some((f) => f.y + f.h / 2 < env.anchorY - LOW_REACH);
      const offAxis = plan.mode === 'region' && l.banded && greedy !== undefined && axisOff(l) > axisOff(greedy) + CENTRE_WARN;
      expect((onLine && low) || offAxis, `moved layout ${l.key}`).toBe(true);
    }
    // On the narrow wall a greedy layout ranks first since Task 6 (salon.walls GREEDY_FIRST, GREEDY_LEADS before Task 8).
    expect(pool.layouts[0]!.banded).toBe(fixture !== salonNarrow);
    expect(new Set(pool.layouts.map((l) => l.key)).size).toBe(pool.layouts.length);
    for (const l of pool.layouts) {
      expect(l.frames).toHaveLength(fixture.items.length);
      expect(l.key).toBe(canonicalKey(l.frames));
      expect(l.score).toEqual(scoreLayout(l.frames, env, plan));
    }
    // No two kept layouts look alike.
    const tolerance = 2 * GAP + 2;
    pool.layouts.forEach((a, i) => {
      for (const b of pool.layouts.slice(0, i)) expect(similarity(a.frames, b.frames, tolerance)).toBeLessThan(SAME_LOOK);
    });
  });

  it('falls back to bottom-left packing on a wall only that fits', () => {
    // Three 100 x 100 frames in a 364 x 100 strip: only a row from the left edge fits.
    const zone = rect(0, 0, 364, 100);
    const env = envOf([], zone);
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    const pool = buildPool(env, choosePlan(env, items), items);
    expect(pool.layouts).toHaveLength(1);
    expect(pool.layouts[0]!.frames.map((f) => f.x).sort((p, q) => p - q)).toEqual([0, 132, 264]);
  });

  it('extends a thin pool with the next variants, ranked behind every layout of the first ones', () => {
    // Example room, 18-frame random mix 3, right of the door: three looks from the banded shapes and the first variants.
    const run = exampleRuns(exampleItems(EXAMPLE_MIXES[18][3]!)).find((r) => r.id === 'right-of-door')!;
    const items = canonicalOrder(run.items);
    const made = [
      ...bandedLayouts(run.env, run.plan, items, { left: BAND_EVALUATIONS }),
      ...makeVariants(run.env, run.plan, items, variantCount(items.length)).map((v) => pack(run.env, run.plan, v, 1e9).frames),
    ];
    const firstKeys = new Set(made.map((frames) => canonicalKey(frames)));
    const pool = run.pool.layouts;
    const added = pool.findIndex((l) => !firstKeys.has(l.key));
    expect(added).toBeGreaterThan(0);
    expect(pool.slice(added).every((l) => !firstKeys.has(l.key))).toBe(true);
    const ranks = pool.map((l) => l.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
  });

  it('reports the fewest frames any variant left out when nothing fits', () => {
    const zone = rect(0, 0, 300, 100);
    const env = envOf([], zone);
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    const pool = buildPool(env, choosePlan(env, items), items);
    expect(pool.layouts).toEqual([]);
    expect(pool.unplaced).toHaveLength(1);
    expect(pool.exhausted).toBe(false);
  });

  it('reports every frame when none can be placed', () => {
    const env = envOf([], rect(0, 0, 50, 50));
    const items = [item('a', 100, 100), item('b', 100, 100)];
    expect(buildPool(env, choosePlan(env, items), items).unplaced).toEqual(items);
  });
});

describe('distinct', () => {
  const frame = (x: number) => ({ item: item('a', 100, 100), x, y: 0, w: 100, h: 100 });
  const ranked = (xs: number[], total: number): Ranked => ({
    frames: xs.map(frame),
    score: { ...scoreLayout([], envOf(), choosePlan(envOf(), [item('a', 1, 1)])), total },
    key: xs.join(),
    banded: false,
    rank: total,
  });

  it('keeps the first of each look and stops at the pool size', () => {
    const a = ranked([0, 132, 264], 0.9);
    const twin = ranked([0, 132, 266], 0.8); // one frame nudged
    const other = ranked([0, 200, 500], 0.7);
    expect(distinct([a, twin, other], 10)).toEqual([a, other]);
    const many = Array.from({ length: 30 }, (_, i) => ranked([0, 150 + 40 * i, 3000 + 400 * i], 1 - i / 100));
    expect(distinct(many, 10)).toEqual(many.slice(0, POOL_SIZE));
  });
});

describe('firstFit', () => {
  const { env, plan } = planOf(salonClear);

  it('is true on a roomy wall and spends some of the budget', () => {
    const budget = { left: 100_000 };
    expect(firstFit(env, plan, salonClear.items, budget)).toBe(true);
    expect(budget.left).toBeLessThan(100_000);
    expect(budget.left).toBeGreaterThan(90_000); // the first variant fits
  });

  it('is false when nothing fits, after trying the fallbacks', () => {
    const tiny = envOf([], rect(0, 0, 600, 600));
    const budget = { left: 1_000_000 };
    expect(firstFit(tiny, choosePlan(tiny, salonClear.items), salonClear.items, budget)).toBe(false);
    expect(budget.left).toBeLessThan(1_000_000);
    expect(budget.left).toBeGreaterThan(0);
  });

  it('finds a fit that only a fallback finds', () => {
    const strip = envOf([], rect(0, 0, 364, 100));
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    expect(firstFit(strip, choosePlan(strip, items), items, { left: 100_000 })).toBe(true);
  });

  it('packs each variant once: a region variant pack would re-pack costs only its first packing', () => {
    // Between the doors of the example room, fixed 12-frame mix: the first variant ends off the line, so pack re-packs it.
    const run = exampleRuns(exampleItems(EXAMPLE_MIXES[12][0]!)).find((r) => r.id === 'between-doors')!;
    const items = canonicalOrder(run.items);
    const first = makeVariants(run.env, run.plan, items, 1)[0]!;
    const once = packOnce(run.env, run.plan, first, 1e9);
    expect(once.unplaced).toEqual([]);
    expect(pack(run.env, run.plan, first, 1e9).evaluations).toBeGreaterThan(once.evaluations);
    const budget = { left: 1e9 };
    expect(firstFit(run.env, run.plan, items, budget)).toBe(true);
    expect(1e9 - budget.left).toBe(once.evaluations);
  });

  it('is false with no budget, or too little to finish a variant', () => {
    expect(firstFit(env, plan, salonClear.items, { left: 0 })).toBe(false);
    const budget = { left: 50 };
    expect(firstFit(env, plan, salonClear.items, budget)).toBe(false);
    expect(budget.left).toBeLessThanOrEqual(0);
  });
});
