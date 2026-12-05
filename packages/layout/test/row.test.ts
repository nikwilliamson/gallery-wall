import { rect, sx, type Rect } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { gateWallSmall } from '../src/fixtures';
import { createRng } from '../src/rng';
import { layoutRow } from '../src/row';
import type { LayoutItem, LayoutOptions, LayoutResult, LayoutSuccess, Obstacle, Placement } from '../src/types';
import { validatePlacements } from '../src/validate';

const item = (id: string, w: number, h: number): LayoutItem => ({ id, w: sx(w), h: sx(h) });
/** seed picks from the pool (seed 0 is today's layout). */
const options = (gap: number, extra: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'row',
  gap: sx(gap),
  seed: 0,
  ...extra,
});

function expectOk(result: LayoutResult): LayoutSuccess {
  if (!result.ok) throw new Error(`Expected a placement, got overflow ${result.overflowW} x ${result.overflowH}`);
  return result;
}

function expectFailure(result: LayoutResult) {
  if (result.ok) throw new Error('Expected a fit failure');
  return result;
}

/** Placements joined with their item sizes, in input order. */
function placedRects(items: readonly LayoutItem[], placements: readonly Placement[]): Rect[] {
  return items.map((it) => {
    const p = placements.find((pl) => pl.id === it.id);
    if (p === undefined) throw new Error(`No placement for ${it.id}`);
    return rect(p.x, p.y, it.w, it.h);
  });
}

function neighbourGaps(rects: readonly Rect[]): number[] {
  const gaps: number[] = [];
  rects.forEach((r, i) => {
    const prev = rects[i - 1];
    if (prev !== undefined) gaps.push(r.x - (prev.x + prev.w));
  });
  return gaps;
}

// Widths sum to 800; with four gaps of 32 the row is 928 wide. Tallest is 320.
const five: LayoutItem[] = [
  item('a', 160, 224),
  item('b', 128, 160),
  item('c', 256, 320),
  item('d', 80, 112),
  item('e', 176, 176),
];
const clearZone = rect(100, 200, 1600, 800); // x 100..1700, y 200..1000, center y 600
const gap = sx(32);

describe('layoutRow in a clear zone', () => {
  it('returns an empty success for zero items', () => {
    expect(layoutRow([], [], clearZone, options(32))).toEqual({ ok: true, placements: [], warnings: [] });
  });

  it('centers the row horizontally with gaps of exactly `gap`, in input order', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32)));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    expect(result.placements.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(result.warnings).toEqual([]);

    const rects = placedRects(five, result.placements);
    expect(neighbourGaps(rects)).toEqual([32, 32, 32, 32]);
    const first = rects[0]!;
    const last = rects[4]!;
    const leftMargin = first.x - clearZone.x;
    const rightMargin = clearZone.x + clearZone.w - (last.x + last.w);
    expect(Math.abs(leftMargin - rightMargin)).toBeLessThanOrEqual(2);
    expect(first.x).toBe(436); // 100 + (1600 - 928) / 2
  });

  it('aligns centers by default', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32)));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    for (const r of placedRects(five, result.placements)) expect(2 * r.y + r.h).toBe(1200);
  });

  it('aligns top edges', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32, { rowAlign: 'top' })));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    // Band of height 320 centered on 600: 440..760.
    for (const r of placedRects(five, result.placements)) expect(r.y + r.h).toBe(760);
  });

  it('aligns bottom edges', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32, { rowAlign: 'bottom' })));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    for (const r of placedRects(five, result.placements)) expect(r.y).toBe(440);
  });

  it('places a single item in the middle of the zone', () => {
    const one = [item('solo', 200, 100)];
    const result = expectOk(layoutRow(one, [], clearZone, options(32)));
    expect(result.placements).toEqual([{ id: 'solo', x: 800, y: 550 }]);
  });
});

describe('layoutRow anchorY', () => {
  it('centers the band on anchorY', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32, { anchorY: sx(500) })));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    expect(result.warnings).toEqual([]);
    for (const r of placedRects(five, result.placements)) expect(2 * r.y + r.h).toBe(1000);
  });

  it('clamps at the bottom of the zone and warns', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32, { anchorY: sx(250) })));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    expect(result.warnings.map((w) => w.code)).toEqual(['off-centerline']);
    // Band 200..520, so centers sit on 360.
    for (const r of placedRects(five, result.placements)) expect(2 * r.y + r.h).toBe(720);
  });

  it('clamps at the top of the zone and warns', () => {
    const result = expectOk(layoutRow(five, [], clearZone, options(32, { anchorY: sx(5000), rowAlign: 'top' })));
    expect(validatePlacements(five, result.placements, [], clearZone, gap)).toEqual([]);
    expect(result.warnings.map((w) => w.code)).toEqual(['off-centerline']);
    for (const r of placedRects(five, result.placements)) expect(r.y + r.h).toBe(1000);
  });
});

describe('layoutRow obstacles', () => {
  // 3 1/2" x 4 1/2" thermostat in the middle of the row's band (440..760).
  const thermostat: Obstacle = { id: 'thermostat', rect: rect(880, 560, 56, 72), clearance: sx(48) };

  it('skips an obstacle in the band with full clearance and keeps the order', () => {
    const result = expectOk(layoutRow(five, [thermostat], clearZone, options(32)));
    expect(validatePlacements(five, result.placements, [thermostat], clearZone, gap)).toEqual([]);
    expect(result.placements.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);

    const rects = placedRects(five, result.placements);
    const gaps = neighbourGaps(rects);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(32);
    // The 928-wide row fits on neither side of the keep-out (832..984), so exactly one gap straddles it.
    const wide = gaps.filter((g) => g > 32);
    expect(wide).toHaveLength(1);
    const jump = gaps.findIndex((g) => g > 32);
    const before = rects[jump]!;
    const after = rects[jump + 1]!;
    expect(before.x + before.w).toBeLessThanOrEqual(880 - 48);
    expect(after.x).toBeGreaterThanOrEqual(936 + 48);
  });

  it('ignores an obstacle that is a full clearance above the band', () => {
    const above: Obstacle = { id: 'vent', rect: rect(880, 808, 56, 72), clearance: sx(48) }; // band top 760 + 48
    const withObstacle = expectOk(layoutRow(five, [above], clearZone, options(32)));
    expect(validatePlacements(five, withObstacle.placements, [above], clearZone, gap)).toEqual([]);
    expect(withObstacle).toEqual(layoutRow(five, [], clearZone, options(32)));
  });

  it('lets shorter items pass under an obstacle that only the tallest item is close to', () => {
    // Top-aligned at 760: only items taller than 320 - 47 reach within clearance of an obstacle at the band's foot.
    const low: Obstacle = { id: 'outlet', rect: rect(400, 300, 100, 100), clearance: sx(48) };
    const result = expectOk(layoutRow(five, [low], clearZone, options(32, { rowAlign: 'top' })));
    expect(validatePlacements(five, result.placements, [low], clearZone, gap)).toEqual([]);
  });
});

describe('layoutRow fit failure', () => {
  const zone = rect(0, 0, 600, 400);
  const three = [item('a', 160, 160), item('b', 160, 160), item('c', 160, 160)];

  it('reports the excess width and the largest gap that fits', () => {
    // 3 * 160 + 2 * 80 = 640, which is 40 wider than the zone. 480 + 2g <= 600 gives g = 60.
    const result = expectFailure(layoutRow(three, [], zone, options(80)));
    expect(result.reason).toBe('overflow');
    expect(result.overflowW).toBe(40);
    expect(result.overflowH).toBe(0);
    expect(result.unplaced).toEqual(['c']);
    expect(result.suggestion).toEqual({ gapThatFits: 60, zoneGrowth: { w: 40, h: 0 } });

    const atSuggestion = expectOk(layoutRow(three, [], zone, options(60)));
    expect(validatePlacements(three, atSuggestion.placements, [], zone, sx(60))).toEqual([]);
    expect(layoutRow(three, [], zone, options(62)).ok).toBe(false);
  });

  it('has no gap suggestion when the widths alone are too much', () => {
    const four = [...three, item('d', 160, 160)];
    const result = expectFailure(layoutRow(four, [], zone, options(32)));
    expect(result.overflowW).toBe(136); // 640 + 96 - 600
    expect(result.unplaced).toEqual(['d']);
    expect(result.suggestion.gapThatFits).toBeNull();
  });

  it('has no gap suggestion when the gap is already zero', () => {
    const four = [...three, item('d', 160, 160)];
    const result = expectFailure(layoutRow(four, [], zone, options(0)));
    expect(result.overflowW).toBe(40);
    expect(result.suggestion.gapThatFits).toBeNull();
  });

  it('fails rather than placing an item on an obstacle', () => {
    // Would fit without the obstacle (480 + 80 = 560). Items sit at y 120..280, so the obstacle is in the band.
    // It blocks a 160-wide item's left edge in (390, 590): `c` wants 400, jumps to 590 and ends at 750.
    const post: Obstacle = { id: 'post', rect: rect(560, 190, 20, 20), clearance: sx(10) };
    // A zone 320 tall: the 140 above and below the post's keep-out (180..220) cannot hold a 160-tall row either.
    const zone = rect(0, 40, 600, 320);
    const result = expectFailure(layoutRow(three, [post], zone, options(40)));
    // Only the obstacle is in the way: 'blocked', with nothing to add to the zone.
    expect(result.reason).toBe('blocked');
    expect(result.overflowW).toBe(0);
    expect(result.overflowH).toBe(0);
    expect(result.unplaced).toEqual(['c']);
    expect(result.suggestion.zoneGrowth).toEqual({ w: 0, h: 0 });
    // 320 + 2g <= 390 gives g = 34 on the 1/8" grid.
    expect(result.suggestion.gapThatFits).toBe(34);

    const atSuggestion = expectOk(layoutRow(three, [post], zone, options(34)));
    expect(validatePlacements(three, atSuggestion.placements, [post], zone, sx(34))).toEqual([]);
    expect(layoutRow(three, [post], zone, options(36)).ok).toBe(false);
    // The clear space left of the post's keep-out is 550 x 320; the packed row is 560 x 160.
    expect(result.largestClear).toEqual({ w: 550, h: 320 });
    expect(result.needed).toEqual({ w: 560, h: 160 });
  });

  it('moves the row above the obstacle when the zone has room there', () => {
    // The same post in the full 400-tall zone: the 180 above its keep-out holds the 160-tall row.
    const post: Obstacle = { id: 'post', rect: rect(560, 190, 20, 20), clearance: sx(10) };
    const result = expectOk(layoutRow(three, [post], zone, options(40)));
    expect(validatePlacements(three, result.placements, [post], zone, sx(40))).toEqual([]);
    expect(result.placements).toEqual([
      { id: 'a', x: 20, y: 220 },
      { id: 'b', x: 220, y: 220 },
      { id: 'c', x: 420, y: 220 },
    ]);
    expect(result.warnings).toEqual([
      { code: 'off-centerline', detail: expect.stringContaining('6 1/4" above') as string, distance: 100 },
    ]);
  });

  it('stays an overflow when the row is too wide for the zone, obstacle or not', () => {
    // 480 + 2 * 80 = 640 > 600: too wide for an empty zone as well, so the post is not the only reason.
    const post: Obstacle = { id: 'post', rect: rect(560, 190, 20, 20), clearance: sx(10) };
    const result = expectFailure(layoutRow(three, [post], zone, options(80)));
    expect(result.reason).toBe('overflow');
    expect(result.overflowW).toBe(40);
    expect(result.overflowH).toBe(0);
  });

  it('is blocked, not an overflow, when an obstacle off to one side still leaves too little room', () => {
    // 3 * 160 + 2 * 40 = 560 fits 600 empty; a wide obstacle across the band's left third does not leave it.
    const wide: Obstacle = { id: 'cabinet', rect: rect(0, 150, 200, 100), clearance: sx(10) };
    const result = expectFailure(layoutRow(three, [wide], zone, options(40)));
    expect(result).toMatchObject({ reason: 'blocked', overflowW: 0, overflowH: 0 });
    expect(result.unplaced.length).toBeGreaterThan(0);
    // No gap makes three 160s fit in the 390 left over.
    expect(result.suggestion.gapThatFits).toBeNull();
  });

  it('fails with overflowH when an item is taller than the zone', () => {
    const tall = [item('a', 100, 100), item('b', 100, 500)];
    const result = expectFailure(layoutRow(tall, [], zone, options(32)));
    expect(result.overflowH).toBe(100);
    expect(result.overflowW).toBe(0);
    expect(result.unplaced).toEqual(['b']);
    expect(result.suggestion).toEqual({ gapThatFits: null, zoneGrowth: { w: 0, h: 100 } });
  });

  it('fails when no grid line keeps an item inside an off-grid zone', () => {
    // Zone y 1..101 and a 100-tall item: y would have to be 1, which is not on the 1/8" grid.
    const result = expectFailure(layoutRow([item('a', 50, 100)], [], rect(0, 1, 400, 100), options(32)));
    expect(result.overflowH).toBe(1);
    // Zone x 1..51 and a 50-wide item: same problem sideways.
    const sideways = expectFailure(layoutRow([item('a', 50, 50)], [], rect(1, 0, 50, 400), options(32)));
    expect(sideways.overflowW).toBe(1);
    expect(sideways.unplaced).toEqual(['a']);
  });

  it('reports the whole shortfall when sizes are off the 1/8" grid (m1)', () => {
    // Three pieces 10 1/16" wide at a 2" gap: 547 in plain sixteenths, in a zone 546 wide. On the
    // 1/8" grid each piece after the first starts 1/16" later, so the row ends at 549: 3 short, not 1.
    const items = [item('a', 161, 100), item('b', 161, 100), item('c', 161, 100)];
    const zone = rect(0, 0, 546, 400);
    const result = expectFailure(layoutRow(items, [], zone, options(32)));
    expect(result).toMatchObject({ reason: 'overflow', overflowW: 3, overflowH: 0 });
    expect(result.suggestion.zoneGrowth).toEqual({ w: 3, h: 0 });
    expect(layoutRow(items, [], rect(0, 0, 546 + 2, 400), options(32)).ok).toBe(false);
    expectOk(layoutRow(items, [], rect(0, 0, 546 + 3, 400), options(32)));
  });

  it('growing a clear zone by the reported zoneGrowth makes the same request fit (m1)', () => {
    const scenario = fc.record({
      items: fc
        .array(fc.record({ w: fc.integer({ min: 1, max: 400 }), h: fc.integer({ min: 1, max: 400 }) }), { minLength: 1, maxLength: 8 })
        .map((list) => list.map((it, i) => item(`i${i}`, it.w, it.h))),
      zone: fc.record({ x: fc.integer({ min: -50, max: 50 }), y: fc.integer({ min: -50, max: 50 }), w: fc.integer({ min: 1, max: 1500 }), h: fc.integer({ min: 1, max: 500 }) }),
      gap: fc.integer({ min: 0, max: 96 }),
      quantum: fc.constantFrom(1, 2, 4),
      rowAlign: fc.constantFrom('center' as const, 'top' as const, 'bottom' as const),
      anchorY: fc.option(fc.integer({ min: -100, max: 600 }).map(sx), { nil: undefined }),
    });
    let failures = 0;
    fc.assert(
      fc.property(scenario, ({ items, zone, gap, quantum, rowAlign, anchorY }) => {
        const opts = options(gap, { quantum: sx(quantum), rowAlign, ...(anchorY === undefined ? {} : { anchorY }) });
        const result = layoutRow(items, [], rect(zone.x, zone.y, zone.w, zone.h), opts);
        if (result.ok) return;
        failures++;
        expect(result.reason).toBe('overflow');
        const growth = result.suggestion.zoneGrowth;
        if (growth === null) throw new Error('Row always says how much bigger the zone has to be');
        const { w, h } = growth;
        expect(w + h).toBeGreaterThan(0);
        const grown = rect(zone.x, zone.y, zone.w + w, zone.h + h);
        const again = expectOk(layoutRow(items, [], grown, opts));
        expect(validatePlacements(items, again.placements, [], grown, opts.gap)).toEqual([]);
      }),
      { numRuns: 1000, seed: 20261202 },
    );
    expect(failures).toBeGreaterThan(100);
  });
});

describe('layoutRow quantum', () => {
  const oddZone = rect(101, 203, 1601, 803);
  const oddItems = [item('a', 161, 223), item('b', 127, 160), item('c', 255, 321), item('d', 81, 113)];

  it.each([undefined, 1, 4, 8])('puts every placement on the grid (quantum %s)', (quantum) => {
    for (const rowAlign of ['center', 'top', 'bottom'] as const) {
      const opts = options(33, { rowAlign, ...(quantum === undefined ? {} : { quantum: sx(quantum) }) });
      const result = expectOk(layoutRow(oddItems, [], oddZone, opts));
      expect(validatePlacements(oddItems, result.placements, [], oddZone, sx(33))).toEqual([]);
      const q = quantum ?? 2;
      for (const p of result.placements) {
        expect(Math.abs(p.x % q)).toBe(0);
        expect(Math.abs(p.y % q)).toBe(0);
      }
      const gaps = neighbourGaps(placedRects(oddItems, result.placements));
      for (const g of gaps) {
        expect(g).toBeGreaterThanOrEqual(33);
        expect(g).toBeLessThan(33 + q);
      }
    }
  });

  it('stays on the grid at negative coordinates', () => {
    const zone = rect(-1601, -803, 1601, 803);
    const result = expectOk(layoutRow(oddItems, [], zone, options(33)));
    expect(validatePlacements(oddItems, result.placements, [], zone, sx(33))).toEqual([]);
    for (const p of result.placements) {
      expect(Math.abs(p.x % 2)).toBe(0);
      expect(Math.abs(p.y % 2)).toBe(0);
    }
  });
});

describe('layoutRow determinism', () => {
  it('gives deep-equal results for equal input', () => {
    const thermostat: Obstacle = { id: 'thermostat', rect: rect(880, 560, 56, 72), clearance: sx(48) };
    const a = layoutRow(five, [thermostat], clearZone, options(32, { seed: 1 }));
    const b = layoutRow([...five], [{ ...thermostat }], { ...clearZone }, options(32, { seed: 99 }));
    expect(a).toEqual(b);
  });
});

describe('layoutRow on the gate wall', () => {
  it('lays out 12 small frames at 57" with a 2" gap', () => {
    const { items, obstacles, zone } = gateWallSmall;
    const result = expectOk(layoutRow(items, obstacles, zone, options(32, { anchorY: sx(912) })));
    expect(validatePlacements(items, result.placements, obstacles, zone, sx(32))).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.placements).toHaveLength(12);
  });
});

describe('layoutRow randomized sweep', () => {
  it('always returns a valid placement or a failure', () => {
    const rng = createRng(20261201);
    const quanta = [1, 2, 4, 8];
    const aligns = ['center', 'top', 'bottom'] as const;
    let okCount = 0;
    let failCount = 0;

    for (let n = 0; n < 400; n++) {
      const zone = rect(rng.int(200) - 50, rng.int(200) - 50, 300 + rng.int(1500), 150 + rng.int(700));
      const items = Array.from({ length: 1 + rng.int(8) }, (_, i) => item(`i${i}`, 20 + rng.int(260), 20 + rng.int(300)));
      const obstacles: Obstacle[] = Array.from({ length: rng.int(4) }, (_, i) => ({
        id: `o${i}`,
        rect: rect(
          zone.x - 100 + rng.int(zone.w + 200),
          zone.y - 100 + rng.int(zone.h + 200),
          10 + rng.int(150),
          10 + rng.int(150),
        ),
        clearance: sx(rng.int(60)),
      }));
      const g = rng.int(70);
      const quantum = quanta[rng.int(quanta.length)] ?? 2;
      const opts = options(g, {
        quantum: sx(quantum),
        rowAlign: aligns[rng.int(aligns.length)] ?? 'center',
        ...(rng.int(2) === 0 ? {} : { anchorY: sx(zone.y + rng.int(zone.h)) }),
      });

      const result = layoutRow(items, obstacles, zone, opts);
      if (result.ok) {
        okCount++;
        expect(validatePlacements(items, result.placements, obstacles, zone, sx(g))).toEqual([]);
        expect(result.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
        for (const p of result.placements) {
          expect(Math.abs(p.x % quantum)).toBe(0);
          expect(Math.abs(p.y % quantum)).toBe(0);
        }
        const xs = result.placements.map((p) => p.x);
        expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      } else {
        failCount++;
        // Blocked by obstacles alone: nothing to add to the zone. Otherwise there is an excess to report.
        if (result.reason === 'blocked') expect(result.overflowW + result.overflowH).toBe(0);
        else expect(result.overflowW + result.overflowH).toBeGreaterThan(0);
        expect(result.unplaced.length).toBeGreaterThan(0);
        const fit = result.suggestion.gapThatFits;
        if (fit !== null) {
          expect(fit).toBeLessThan(g);
          expect(fit % quantum).toBe(0);
          const retry = expectOk(layoutRow(items, obstacles, zone, { ...opts, gap: fit }));
          expect(validatePlacements(items, retry.placements, obstacles, zone, fit)).toEqual([]);
          if (fit + quantum < g) {
            expect(layoutRow(items, obstacles, zone, { ...opts, gap: sx(fit + quantum) }).ok).toBe(false);
          }
        }
      }
    }
    expect(okCount).toBeGreaterThan(50);
    expect(failCount).toBeGreaterThan(50);
  });
});

describe('layoutRow clear-region fallback', () => {
  // x 0..1600, y 0..800: the centerline is 400 and a 100-tall row's band is 350..450.
  const zone = rect(0, 0, 1600, 800);
  const squares = (n: number): LayoutItem[] => Array.from({ length: n }, (_, i) => item(`s${i + 1}`, 100, 100));
  const xsOf = (result: LayoutSuccess): number[] => result.placements.map((p) => p.x);
  const ysOf = (result: LayoutSuccess): number[] => [...new Set(result.placements.map((p) => p.y))];
  // 80 wide in the middle of the band: left edges are blocked in (660, 840).
  const pillar: Obstacle = { id: 'pillar', rect: rect(760, 380, 80, 40), clearance: sx(0) };

  it('keeps a split into two runs of two or more pieces that are close together', () => {
    const four = squares(4);
    const result = expectOk(layoutRow(four, [pillar], zone, options(20)));
    expect(validatePlacements(four, result.placements, [pillar], zone, sx(20))).toEqual([]);
    expect(xsOf(result)).toEqual([540, 660, 840, 960]);
    expect(ysOf(result)).toEqual([350]);
    expect(result.warnings).toEqual([]);
  });

  it('does not leave one piece alone across an obstacle: the row goes unbroken beside it, on the centerline', () => {
    const three = squares(3);
    const result = expectOk(layoutRow(three, [pillar], zone, options(20)));
    expect(validatePlacements(three, result.placements, [pillar], zone, sx(20))).toEqual([]);
    // Both sides are 760 wide: the left one wins the tie, and the 340-wide row is centered in it.
    expect(xsOf(result)).toEqual([210, 330, 450]);
    expect(ysOf(result)).toEqual([350]);
    expect(result.warnings).toEqual([]);
  });

  it('does not leave two runs more than a third of the zone apart', () => {
    // 600 wide (over a third of 1600) in the band: two pieces would sit on each side of it.
    const wide: Obstacle = { id: 'tv', rect: rect(500, 380, 600, 40), clearance: sx(0) };
    const four = squares(4);
    const result = expectOk(layoutRow(four, [wide], zone, options(20)));
    expect(validatePlacements(four, result.placements, [wide], zone, sx(20))).toEqual([]);
    // 460 of row centered in the 500 left of it.
    expect(xsOf(result)).toEqual([20, 140, 260, 380]);
    expect(ysOf(result)).toEqual([350]);
    expect(result.warnings).toEqual([]);
  });

  it('moves a row that would break into three runs off the centerline, above the obstacles on a tie', () => {
    // Two posts in the band leave 500, 460 and 560 along the centerline: nine pieces need all three.
    const posts: Obstacle[] = [
      { id: 'p1', rect: rect(500, 380, 40, 40), clearance: sx(0) },
      { id: 'p2', rect: rect(1000, 380, 40, 40), clearance: sx(0) },
    ];
    const nine = squares(9);
    const result = expectOk(layoutRow(nine, posts, zone, options(20)));
    expect(validatePlacements(nine, result.placements, posts, zone, sx(20))).toEqual([]);
    // Above the posts (420..520) and below them (280..380) are equally far from 400: above wins.
    expect(ysOf(result)).toEqual([420]);
    // 1060 of row centered in the 1600-wide zone, gaps of exactly 20.
    expect(xsOf(result)).toEqual([270, 390, 510, 630, 750, 870, 990, 1110, 1230]);
    expect(result.warnings).toEqual([
      {
        code: 'off-centerline',
        detail: 'The row is 4 3/8" above the requested centerline, in the nearest clear space that holds it unbroken.',
        distance: 70,
      },
    ]);
  });

  it('prefers the nearer clear space, below the centerline when that is closer', () => {
    // The posts reach higher: below them the row is 70 from the centerline, above them 170.
    const posts: Obstacle[] = [
      { id: 'p1', rect: rect(500, 380, 40, 140), clearance: sx(0) },
      { id: 'p2', rect: rect(1000, 380, 40, 140), clearance: sx(0) },
    ];
    const nine = squares(9);
    const result = expectOk(layoutRow(nine, posts, zone, options(20)));
    expect(validatePlacements(nine, result.placements, posts, zone, sx(20))).toEqual([]);
    expect(ysOf(result)).toEqual([280]);
    expect(result.warnings).toMatchObject([{ code: 'off-centerline', distance: -70 }]);
    expect(result.warnings[0]?.detail).toContain('4 3/8" below');
  });

  it('keeps a poor split when no clear space holds the whole row', () => {
    // A zone only as tall as the row: left of the post holds six pieces, right of it one.
    const shallow = rect(0, 0, 1000, 100);
    const post: Obstacle = { id: 'post', rect: rect(720, 30, 80, 40), clearance: sx(0) };
    const seven = squares(7);
    const result = expectOk(layoutRow(seven, [post], shallow, options(20)));
    expect(validatePlacements(seven, result.placements, [post], shallow, sx(20))).toEqual([]);
    expect(xsOf(result)).toEqual([20, 140, 260, 380, 500, 620, 800]);
    expect(result.warnings).toEqual([]);
  });

  it('keeps the zone-clamp warning, with its distance, when the row moves sideways only', () => {
    // anchorY 10 puts the band at the zone's floor (0..100, center 50); the pillar there splits 1 + 2.
    const low: Obstacle = { id: 'pillar', rect: rect(760, 0, 80, 100), clearance: sx(0) };
    const three = squares(3);
    const result = expectOk(layoutRow(three, [low], zone, options(20, { anchorY: sx(10) })));
    expect(validatePlacements(three, result.placements, [low], zone, sx(20))).toEqual([]);
    expect(xsOf(result)).toEqual([210, 330, 450]);
    expect(ysOf(result)).toEqual([0]);
    expect(result.warnings).toEqual([
      {
        code: 'off-centerline',
        detail: 'The row was moved off the requested centerline to stay inside the zone.',
        distance: 40,
      },
    ]);
  });

  it('honours rowAlign inside the clear space it moves to', () => {
    const posts: Obstacle[] = [
      { id: 'p1', rect: rect(500, 380, 40, 40), clearance: sx(0) },
      { id: 'p2', rect: rect(1000, 380, 40, 40), clearance: sx(0) },
    ];
    const mixed = [...squares(8), item('tall', 100, 160)];
    const top = expectOk(layoutRow(mixed, posts, zone, options(20, { rowAlign: 'top' })));
    expect(validatePlacements(mixed, top.placements, posts, zone, sx(20))).toEqual([]);
    // The band is 160 tall, 420..580 above the posts; the squares hang from its top edge.
    expect(top.placements.map((p) => p.y)).toEqual([480, 480, 480, 480, 480, 480, 480, 480, 420]);
  });

  it('suggests a gap that fits a clear space, not only one that fits along the centerline', () => {
    // 3 * 160 + 2 * 80 = 640 is too wide for the 600 zone. Along the centerline the post leaves
    // room only up to a gap of 34; above the post the full 600 holds the row at a gap of 60.
    const z = rect(0, 0, 600, 400);
    const three = [item('a', 160, 160), item('b', 160, 160), item('c', 160, 160)];
    const post: Obstacle = { id: 'post', rect: rect(560, 190, 20, 20), clearance: sx(10) };
    const result = expectFailure(layoutRow(three, [post], z, options(80)));
    expect(result.reason).toBe('overflow');
    expect(result.suggestion.gapThatFits).toBe(60);
    expect(result.largestClear).toEqual({ w: 550, h: 400 });
    expect(result.needed).toEqual({ w: 640, h: 160 });
    const retry = expectOk(layoutRow(three, [post], z, options(60)));
    expect(validatePlacements(three, retry.placements, [post], z, sx(60))).toEqual([]);
    expect(retry.placements.map((p) => [p.x, p.y])).toEqual([[0, 220], [220, 220], [440, 220]]);
  });

  it('reports the largest clear space and the row needed when a piece is taller than the zone', () => {
    const z = rect(0, 0, 600, 100);
    const result = expectFailure(layoutRow([item('a', 50, 120), item('b', 50, 60)], [], z, options(10)));
    expect(result.reason).toBe('overflow');
    expect(result.largestClear).toEqual({ w: 600, h: 100 });
    expect(result.needed).toEqual({ w: 110, h: 120 });
  });

  it('reports no clear space at all when the keep-outs cover the zone', () => {
    const z = rect(0, 0, 200, 100);
    const all: Obstacle = { id: 'all', rect: rect(0, 0, 200, 100), clearance: sx(5) };
    const result = expectFailure(layoutRow([item('a', 50, 50)], [all], z, options(10)));
    expect(result.reason).toBe('blocked');
    expect(result.largestClear).toEqual({ w: 0, h: 0 });
    expect(result.needed).toEqual({ w: 50, h: 50 });
  });
});
