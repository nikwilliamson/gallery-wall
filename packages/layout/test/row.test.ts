import { rect, sx, type Rect } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { gateWallSmall } from '../src/fixtures';
import { createRng } from '../src/rng';
import { layoutRow } from '../src/row';
import type { LayoutItem, LayoutOptions, LayoutResult, LayoutSuccess, Obstacle, Placement } from '../src/types';
import { validatePlacements } from '../src/validate';

const item = (id: string, w: number, h: number): LayoutItem => ({ id, w: sx(w), h: sx(h) });
const options = (gap: number, extra: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'row',
  gap: sx(gap),
  seed: 1,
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
