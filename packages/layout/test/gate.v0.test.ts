/**
 * v0 gate (docs/PLAN.md, M0.6): 12 items placed around 3 fixtures with zero overlaps.
 *
 * The wall is 12' x 8' with a door, a light switch and a supply vent. Each case
 * runs the real engine entry point and checks the result with the independent
 * validator, which is the definition of "no overlaps": every item inside the
 * zone, at least `gap` from every other item and at least each fixture's
 * clearance away from it.
 */
import { inches, overlaps, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  distribute,
  gateWallEqual,
  gateWallMixed,
  gateWallMixedMedium,
  gateWallSmall,
  validatePlacements,
  type LayoutFixture,
  type LayoutOptions,
} from '../src';

const gap = inches(2);
const base = { gap, anchorY: inches(57), seed: 1 } as const;

const cases: ReadonlyArray<readonly [string, LayoutFixture, LayoutOptions]> = [
  ['Grid, 12 equal frames', gateWallEqual, { ...base, mode: 'grid' }],
  ['Grid, 12 mixed frames', gateWallMixedMedium, { ...base, mode: 'grid' }],
  ['Row, 12 small frames', gateWallSmall, { ...base, mode: 'row' }],
];

describe('v0 gate: 12 items around 3 fixtures', () => {
  it.each(cases)('%s: all placed, zero overlaps', (_name, fx, opts) => {
    expect(fx.items).toHaveLength(12);
    expect(fx.obstacles).toHaveLength(3);

    const result = distribute(fx.items, fx.obstacles, fx.zone, opts);
    if (!result.ok) throw new Error(`expected a layout, got ${JSON.stringify(result)}`);

    expect(result.placements).toHaveLength(12);
    expect(validatePlacements(fx.items, result.placements, fx.obstacles, fx.zone, gap)).toEqual([]);

    // Belt and braces, without the validator: no placed rect touches a fixture or another item.
    const size = new Map(fx.items.map((i) => [i.id, i]));
    const rects = result.placements.map((p) => {
      const item = size.get(p.id);
      if (item === undefined) throw new Error(`unknown id ${p.id}`);
      return { x: p.x, y: p.y, w: item.w, h: item.h };
    });
    for (const [i, r] of rects.entries()) {
      for (const o of fx.obstacles) expect(overlaps(r, o.rect)).toBe(false);
      for (const other of rects.slice(i + 1)) expect(overlaps(r, other)).toBe(false);
    }
  });

  it.each(cases)('%s: deterministic', (_name, fx, opts) => {
    expect(distribute(fx.items, fx.obstacles, fx.zone, opts)).toEqual(
      distribute(fx.items, fx.obstacles, fx.zone, opts),
    );
  });

  it('refuses, and places nothing, when the frames cannot fit around the fixtures', () => {
    // 16x20" cells: the zone holds 15, the switch and vent block 4, leaving 11 for 12 frames.
    const result = distribute(gateWallMixed.items, gateWallMixed.obstacles, gateWallMixed.zone, {
      ...base,
      mode: 'grid',
    });
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('placements');
  });

  it('a hand-made overlap is caught by the validator', () => {
    const fx = gateWallEqual;
    const stacked = fx.items.map((i) => ({ id: i.id, x: sx(fx.zone.x), y: sx(fx.zone.y) }));
    expect(validatePlacements(fx.items, stacked, fx.obstacles, fx.zone, gap).length).toBeGreaterThan(0);
  });
});
