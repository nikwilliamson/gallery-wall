/**
 * Fit failure: Salon never squeezes frames in. When they do not fit it says why and what would
 * help, and nothing is ever placed on a fixture.
 */
import { rect, separation, sx } from '@salon/geometry';
import { describe, expect, it, vi } from 'vitest';
import { distribute, salonClear, salonDoorLeft, salonTv, validatePlacements, type LayoutFailure, type LayoutItem, type LayoutResult } from '../src';
import { explainFailure, grownZone } from '../src/salon/fit';
import { pack } from '../src/salon/pack';
import type * as PackModule from '../src/salon/pack';
import { makeEnv } from '../src/salon/plan';
import { GAP, IN, item, obstacle, salonOpts } from './salon.helpers';

// `pack` as it is, watched: the failure report must never call it (it re-packs; the report packs each variant once).
vi.mock('../src/salon/pack', async (importOriginal) => {
  const actual = await importOriginal<typeof PackModule>();
  return { ...actual, pack: vi.fn(actual.pack) };
});

function failed(result: LayoutResult): LayoutFailure {
  if (result.ok) throw new Error('expected a fit failure');
  return result;
}

describe('grownZone', () => {
  it('scales about the center and keeps whole, even sizes', () => {
    expect(grownZone(rect(100, 200, 400, 200), 1.5)).toEqual(rect(0, 150, 600, 300));
    expect(grownZone(rect(0, 0, 101, 51), 1.25)).toEqual(rect(-13, -6, 128, 64));
    expect(grownZone(rect(5, 5, 0, 0), 4)).toEqual(rect(5, 5, 0, 0));
  });
});

describe('too many frames for the wall', () => {
  // Wall 1's twelve frames in a 36" x 44" zone (S1b acceptance test 10).
  const zone = rect(0, 0, 36 * IN, 44 * IN);
  const result = failed(distribute(salonClear.items, [], zone, salonOpts(0)));

  it("is an 'overflow' with the frames left out and how much bigger the zone must be", () => {
    expect(result.reason).toBe('overflow');
    expect(result.unplaced.length).toBeGreaterThan(0);
    expect(result.unplaced.length).toBeLessThan(salonClear.items.length);
    for (const id of result.unplaced) expect(salonClear.items.some((it) => it.id === id)).toBe(true);
    const growth = result.suggestion.zoneGrowth;
    expect(growth).not.toBeNull();
    expect(result.overflowW).toBe(growth!.w);
    expect(result.overflowH).toBe(growth!.h);
    // Sensible: more than nothing, less than doubling the zone (the frames need about 1.3x its area).
    expect(growth!.w).toBeGreaterThan(0);
    expect(growth!.w).toBeLessThanOrEqual(36 * IN);
    expect(growth!.h).toBeGreaterThan(0);
    expect(growth!.h).toBeLessThanOrEqual(44 * IN);
  });

  it('the suggested zone growth really fits', () => {
    const { w, h } = result.suggestion.zoneGrowth!;
    const grown = rect(zone.x - w / 2, zone.y - h / 2, zone.w + w, zone.h + h);
    expect(distribute(salonClear.items, [], grown, salonOpts(0)).ok).toBe(true);
  });

  it('suggests the gap that fits, which here is none at all', () => {
    // Frame area alone is 1,479 sq in and the zone is 1,584 sq in: only edge to edge.
    expect(result.suggestion.gapThatFits).toBe(0);
    const tight = distribute(salonClear.items, [], zone, salonOpts(0, { gap: sx(0) }));
    expect(tight.ok).toBe(true);
    if (tight.ok) expect(validatePlacements(salonClear.items, tight.placements, [], zone, sx(0))).toEqual([]);
  });

  it('suggests no gap when even a zero gap does not fit', () => {
    const smaller = failed(distribute(salonClear.items, [], rect(0, 0, 30 * IN, 40 * IN), salonOpts(0)));
    expect(smaller.suggestion.gapThatFits).toBeNull();
    expect(smaller.suggestion.zoneGrowth).not.toBeNull();
  });

  it('is the same for every seed', () => {
    expect(distribute(salonClear.items, [], zone, salonOpts(7))).toEqual(result);
  });

  it('asks its questions with one packing per variant: no re-pack spends the budgets its suggestions come from', () => {
    vi.mocked(pack).mockClear();
    const env = makeEnv([], zone, salonOpts(0));
    const again = explainFailure(salonClear.items, [], zone, salonOpts(0), env, []);
    expect(pack).not.toHaveBeenCalled();
    expect(again.suggestion).toEqual(result.suggestion);
  });
});

describe('a gap that would fit', () => {
  // Four 10" squares in a 23" square: a 2 x 2 grid needs 20" plus one gap.
  const items = [item('a', 160, 160), item('b', 160, 160), item('c', 160, 160), item('d', 160, 160)];
  const zone = rect(0, 0, 23 * IN, 23 * IN);

  it('is reported, is below the requested gap and fits when used', () => {
    const result = failed(distribute(items, [], zone, salonOpts(0, { gap: sx(4 * IN) })));
    expect(result.reason).toBe('overflow');
    expect(result.suggestion.gapThatFits).toBe(3 * IN);
    const again = distribute(items, [], zone, salonOpts(0, { gap: result.suggestion.gapThatFits! }));
    expect(again.ok).toBe(true);
  });

  it('is on the quantum grid', () => {
    const result = failed(distribute(items, [], rect(0, 0, 357, 357), salonOpts(0, { gap: sx(64), quantum: sx(4) })));
    expect(result.suggestion.gapThatFits).toBe(36); // 357 - 320 = 37, down to the grid
  });

  it('is null when the gap is already zero', () => {
    const result = failed(distribute(items, [], rect(0, 0, 300, 300), salonOpts(0, { gap: sx(0) })));
    expect(result.suggestion.gapThatFits).toBeNull();
  });
});

describe('a frame larger than the zone', () => {
  const items = [item('small', 160, 160), item('wide', 1000, 100), item('tall', 100, 900)];
  const result = failed(distribute(items, [], rect(0, 0, 800, 600), salonOpts(0)));

  it("is an 'overflow' by how much the frames exceed the zone, and names them", () => {
    expect(result.reason).toBe('overflow');
    expect(result.overflowW).toBe(200);
    expect(result.overflowH).toBe(300);
    expect(result.unplaced).toEqual(['wide', 'tall']);
    expect(result.suggestion.gapThatFits).toBeNull();
    expect(result.suggestion.zoneGrowth).not.toBeNull();
  });
});

describe('frames that fit the wall but not around its fixtures', () => {
  // Wall 3 with the door and a window covering most of the rest.
  const obstacles = [...salonDoorLeft.obstacles, obstacle('window', rect(60 * IN, 20 * IN, 70 * IN, 60 * IN), 48)];
  const result = failed(distribute(salonDoorLeft.items, obstacles, salonDoorLeft.zone, salonOpts(0)));

  it("is 'blocked', with no overflow", () => {
    expect(distribute(salonDoorLeft.items, [], salonDoorLeft.zone, salonOpts(0)).ok).toBe(true);
    expect(result.reason).toBe('blocked');
    expect(result.overflowW).toBe(0);
    expect(result.overflowH).toBe(0);
    expect(result.unplaced.length).toBeGreaterThan(0);
  });

  it('is not blocked when the frames would not fit the empty zone either', () => {
    const small = rect(0, 0, 36 * IN, 44 * IN);
    const r = failed(distribute(salonClear.items, [obstacle('vent', rect(100, 100, 192, 96), 48)], small, salonOpts(0)));
    expect(r.reason).toBe('overflow');
  });
});

describe('nothing is ever placed on a fixture', () => {
  it('keeps every frame at least the clearance from every obstacle on tight walls', () => {
    // The TV wall, shrinking: Salon either fits everything clear of the TV or fails.
    const tv = salonTv.obstacles[0]!;
    let fits = 0;
    let fails = 0;
    for (const [inset, cut] of [[0, 0], [12, 0], [24, 10], [30, 20], [36, 0], [36, 30], [24, 30]] as const) {
      const z = salonTv.zone;
      const zone = rect(z.x + inset * IN, z.y + cut * IN, z.w - 2 * inset * IN, z.h - 2 * cut * IN);
      for (const seed of [0, 3]) {
        const result = distribute(salonTv.items, salonTv.obstacles, zone, salonOpts(seed));
        if (!result.ok) {
          fails++;
          expect(result.unplaced.length).toBeGreaterThan(0);
          continue;
        }
        fits++;
        expect(validatePlacements(salonTv.items, result.placements, salonTv.obstacles, zone, GAP)).toEqual([]);
        const size = new Map<string, LayoutItem>(salonTv.items.map((it) => [it.id, it]));
        for (const p of result.placements) {
          const frame = { x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h };
          expect(separation(frame, tv.rect)).toBeGreaterThanOrEqual(tv.clearance);
        }
      }
    }
    expect(fits).toBeGreaterThan(0);
    expect(fails).toBeGreaterThan(0);
  });
});

describe('explainFailure', () => {
  it('reports no zone growth when even four times the zone cannot hold the frames', () => {
    const items = [item('a', 1000, 1000), item('b', 1000, 1000)];
    const zone = rect(0, 0, 100, 100);
    const opts = salonOpts(0);
    const result = explainFailure(items, [], zone, opts, makeEnv([], zone, opts), items);
    expect(result.suggestion.zoneGrowth).toBeNull();
    expect(result.unplaced).toEqual(['a', 'b']);
    expect([result.overflowW, result.overflowH]).toEqual([900, 900]);
  });

  it('names the frames the closest variant left out when every frame is smaller than the zone', () => {
    const items = [item('a', 100, 100), item('b', 100, 100), item('c', 100, 100)];
    const zone = rect(0, 0, 300, 100);
    const opts = salonOpts(0);
    const result = explainFailure(items, [], zone, opts, makeEnv([], zone, opts), [items[2]!]);
    expect(result.unplaced).toEqual(['c']);
    expect(result.suggestion.gapThatFits).toBe(0);
    expect(result.reason).toBe('overflow');
  });
});
