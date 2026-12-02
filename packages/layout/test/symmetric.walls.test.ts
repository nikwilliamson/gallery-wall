/**
 * Symmetric on the seven fixture walls (M1.13). For every wall and every seed: the engine
 * contract. For the six that can be mirrored: exact mirror symmetry, the unmatched pieces on the
 * axis, and the innermost gap. Then what each wall is there to show.
 */
import { describe, expect, it } from 'vitest';
import {
  distribute,
  symmetricCenterColumn,
  symmetricClear,
  symmetricDoorLeft,
  symmetricNoAnchor,
  symmetricSwitchSide,
  symmetricTv,
  symmetricUnmatched,
  symmetricWalls,
  validatePlacements,
  type LayoutFixture,
  type LayoutSuccess,
} from '../src';
import { right, separation, top } from '../src/salon/box';
import { GAP, IN, salonOpts, type Frame } from './salon.helpers';
import { mirrorAxis2, placedFrames, sides, symmetricOpts } from './symmetric.helpers';

const SEEDS = Array.from({ length: 10 }, (_, i) => i);

function run(fixture: LayoutFixture, seed = 0): LayoutSuccess {
  const result = distribute(fixture.items, fixture.obstacles, fixture.zone, symmetricOpts(seed));
  if (!result.ok || result.variants === undefined) throw new Error(`${fixture.name}, seed ${seed}: expected a layout`);
  return result;
}
const frames = (fixture: LayoutFixture, seed = 0): Frame[] => placedFrames(fixture.items, run(fixture, seed).placements);
const sizeOf = (f: Frame): string => `${f.w / IN}x${f.h / IN}`;

describe.each(symmetricWalls.map((f) => [f.name, f] as const))('%s: contract, every seed', (_name, fixture) => {
  const { items, obstacles, zone } = fixture;

  it('succeeds, passes the validator and sits on the 1/8" grid', () => {
    for (const seed of SEEDS) {
      const result = run(fixture, seed);
      expect(result.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
      expect(validatePlacements(items, result.placements, obstacles, zone, GAP)).toEqual([]);
      for (const p of result.placements) expect([p.x % 2, p.y % 2]).toEqual([0, 0]);
    }
  });

  it('is deterministic: a second run of every seed is deep-equal to the first', () => {
    for (const seed of SEEDS) expect(run(fixture, seed)).toEqual(run(fixture, seed));
  });

  it('counts its layouts, and seeds step through them and wrap', () => {
    const { count } = run(fixture).variants!;
    expect(count).toBeGreaterThanOrEqual(1);
    const seen = new Set<string>();
    for (let seed = 0; seed < count; seed++) {
      const result = run(fixture, seed);
      expect(result.variants).toEqual({ index: seed, count });
      seen.add(JSON.stringify(result.placements));
    }
    expect(seen.size).toBe(count);
    expect(run(fixture, count)).toEqual(run(fixture, 0));
    expect(run(fixture, -1)).toEqual(run(fixture, count - 1));
  });
});

const mirrored = symmetricWalls.filter((f) => f !== symmetricUnmatched);

describe.each(mirrored.map((f) => [f.name, f] as const))('%s: a mirror, every seed', (_name, fixture) => {
  it('carries no warning and is exactly mirror-symmetric', () => {
    const { count } = run(fixture).variants!;
    for (let seed = 0; seed < count; seed++) {
      expect(run(fixture, seed).warnings).toEqual([]);
      const placed = frames(fixture, seed);
      const a2 = mirrorAxis2(placed);
      expect(a2, `seed ${seed}`).not.toBeNull();
      // Every piece is on the axis or has a partner of its own size at the mirrored x and the same y.
      const { center, left, right: rightSide } = sides(placed, a2!);
      expect(left).toHaveLength(rightSide.length);
      for (const f of rightSide) {
        expect(left.some((m) => m.w === f.w && m.h === f.h && m.y === f.y && m.x === a2! - f.x - f.w)).toBe(true);
      }
      expect(center.length + 2 * rightSide.length).toBe(placed.length);
    }
  });

  it('keeps the same pieces on the axis for every seed: exactly the ones with no partner', () => {
    const counts = new Map<string, number>();
    for (const it of fixture.items) counts.set(`${it.w}x${it.h}`, (counts.get(`${it.w}x${it.h}`) ?? 0) + 1);
    const unmatched = fixture.items.filter((it) => counts.get(`${it.w}x${it.h}`)! % 2 === 1).map((it) => it.id);
    const { count } = run(fixture).variants!;
    for (let seed = 0; seed < count; seed++) {
      const placed = frames(fixture, seed);
      const { center } = sides(placed, mirrorAxis2(placed)!);
      expect(center.map((f) => f.id).sort()).toEqual([...unmatched].sort());
    }
  });
});

describe('Symmetric: clear wall', () => {
  const placed = frames(symmetricClear);
  const a2 = mirrorAxis2(placed)!;
  const { center, right: rightSide } = sides(placed, a2);

  it('centers the 24x36 anchor on the wall and on the anchor height', () => {
    expect(a2).toBe(2 * 72 * IN);
    expect(center.map(sizeOf)).toEqual(['24x36']);
    expect(center[0]).toMatchObject({ x: 60 * IN, y: 39 * IN });
  });

  it('puts the innermost column exactly the gap from the anchor', () => {
    expect(Math.min(...rightSide.map((f) => f.x)) - right(center[0]!)).toBe(GAP);
  });

  it('seed 0 is the 16x20 over the 11x14, level with the anchor top and bottom, and the 8x10 outside', () => {
    const at = Object.fromEntries(rightSide.map((f) => [sizeOf(f), [f.x / IN, f.y / IN]]));
    expect(at).toEqual({ '16x20': [86, 55], '11x14': [88.5, 39], '8x10': [104, 52] });
    expect(Math.max(...rightSide.map(top))).toBe(top(center[0]!));
    expect(Math.min(...rightSide.map((f) => f.y))).toBe(center[0]!.y);
  });

  it('offers three layouts: level columns, tall columns, one row', () => {
    expect(run(symmetricClear).variants).toEqual({ index: 0, count: 3 });
    const widths = [0, 1, 2].map((seed) => {
      const fs = frames(symmetricClear, seed);
      return (Math.max(...fs.map(right)) - Math.min(...fs.map((f) => f.x))) / IN;
    });
    expect(widths).toEqual([80, 60, 106]);
  });
});

describe('Symmetric: four pairs, no anchor', () => {
  const placed = frames(symmetricNoAnchor);
  const a2 = mirrorAxis2(placed)!;
  const { center, left, right: rightSide } = sides(placed, a2);

  it('has nothing on the axis, which runs through the gap between the two innermost columns', () => {
    expect(a2).toBe(2 * 72 * IN);
    expect(center).toEqual([]);
    expect(Math.min(...rightSide.map((f) => f.x)) - Math.max(...left.map(right))).toBe(GAP);
  });

  it('seed 0 is two columns a side, the larger pieces inside', () => {
    const columns = [...new Set(rightSide.map((f) => f.x + f.w / 2))].sort((a, b) => a - b);
    expect(columns).toHaveLength(2);
    expect(rightSide.filter((f) => f.x + f.w / 2 === columns[0]).map(sizeOf).sort()).toEqual(['11x14', '16x20']);
    expect(rightSide.filter((f) => f.x + f.w / 2 === columns[1]).map(sizeOf).sort()).toEqual(['12x12', '8x10']);
  });
});

describe('Symmetric: TV at center', () => {
  const tv = symmetricTv.obstacles[0]!;
  const placed = frames(symmetricTv);
  const a2 = mirrorAxis2(placed)!;
  const { center, left, right: rightSide } = sides(placed, a2);

  it('mirrors about the TV’s center line with the unmatched piece above the TV, the TV’s clearance away', () => {
    expect(a2).toBe(2 * tv.rect.x + tv.rect.w);
    expect(center.map(sizeOf)).toEqual(['24x12']);
    // 2 1/16": the TV's top is on an odd sixteenth, and the piece goes to the next eighth up.
    expect(center[0]!.y - top(tv.rect)).toBe(tv.clearance + 1);
  });

  it('puts three pieces either side of the TV, the nearest exactly its clearance from it', () => {
    expect(rightSide).toHaveLength(3);
    expect(Math.min(...rightSide.map((f) => f.x)) - right(tv.rect)).toBe(tv.clearance);
    expect(tv.rect.x - Math.max(...left.map(right))).toBe(tv.clearance);
    for (const f of [...left, ...rightSide]) expect(f.y < top(tv.rect) && top(f) > tv.rect.y).toBe(true);
  });

  it('seed 0 stacks the 16x20 and the 8x10 beside the TV, level with it to within an eighth', () => {
    const inner = Math.min(...rightSide.map((f) => f.x + f.w / 2));
    const column = rightSide.filter((f) => f.x + f.w / 2 === inner);
    expect(column.map(sizeOf).sort()).toEqual(['16x20', '8x10']);
    const height = Math.max(...column.map(top)) - Math.min(...column.map((f) => f.y));
    expect(Math.abs(height - tv.rect.h)).toBeLessThanOrEqual(2);
  });

  it('never offers a layout under or over the TV', () => {
    const { count } = run(symmetricTv).variants!;
    for (let seed = 0; seed < count; seed++) {
      const fs = frames(symmetricTv, seed);
      expect(sides(fs, mirrorAxis2(fs)!).center[0]!.y).toBeGreaterThan(top(tv.rect));
    }
  });
});

describe('Symmetric: door at left', () => {
  const door = symmetricDoorLeft.obstacles.find((o) => o.id === 'door')!;
  const placed = frames(symmetricDoorLeft);
  const a2 = mirrorAxis2(placed)!;

  it('moves the axis into the clear stretch right of the door', () => {
    const clearFrom = right(door.rect) + door.clearance;
    expect(a2 / 2).toBeGreaterThan(clearFrom + 30 * IN);
    for (const f of placed) expect(f.x).toBeGreaterThanOrEqual(clearFrom);
    // The stretch right of the door and of the switch beside it: 57.75" to 141", middle 99.375".
    expect(a2).toBe(2 * 99.375 * IN);
  });

  it('keeps the shape it has on the clear wall, anchor in the middle', () => {
    const { center, right: rightSide } = sides(placed, a2);
    expect(center.map(sizeOf)).toEqual(['24x36']);
    expect(Math.min(...rightSide.map((f) => f.x)) - right(center[0]!)).toBe(GAP);
    const shape = (fs: Frame[], axis2: number): string[] => fs.map((f) => `${sizeOf(f)}@${(2 * f.x + f.w - axis2) / 2},${f.y}`).sort();
    const onClear = frames(symmetricClear);
    expect(shape(placed, a2)).toEqual(shape(onClear, mirrorAxis2(onClear)!));
  });
});

describe('Symmetric: switch on one side', () => {
  const sw = symmetricSwitchSide.obstacles[0]!;

  it('the switch is in the way of the mirror on the middle of the wall', () => {
    // The clear wall's layout, which is centered on 72", put on this wall: the switch breaks it.
    const onClear = run(symmetricClear).placements.map((p, i) => ({ ...p, id: symmetricSwitchSide.items[i]!.id }));
    const violations = validatePlacements(symmetricSwitchSide.items, onClear, symmetricSwitchSide.obstacles, symmetricSwitchSide.zone, GAP);
    expect(violations.map((v) => v.kind)).toContain('obstacle-clearance');
  });

  it('finds a valid axis in the stretch right of the switch, with no warning', () => {
    const result = run(symmetricSwitchSide);
    expect(result.warnings).toEqual([]);
    const placed = frames(symmetricSwitchSide);
    const a2 = mirrorAxis2(placed)!;
    // From the switch's keep-out (55.75") to the zone's right edge (141"): middle 98.375".
    expect(a2).toBe(2 * 98.375 * IN);
    for (const f of placed) expect(separation(f, sw.rect)).toBeGreaterThanOrEqual(sw.clearance);
    const { center, right: rightSide } = sides(placed, a2);
    expect(center.map(sizeOf)).toEqual(['24x36']);
    expect(Math.min(...rightSide.map((f) => f.x)) - right(center[0]!)).toBe(GAP);
  });
});

describe('Symmetric: three singles and two pairs', () => {
  const placed = frames(symmetricCenterColumn);
  const a2 = mirrorAxis2(placed)!;
  const { center, right: rightSide } = sides(placed, a2);

  it('stacks the three unmatched pieces on the axis at the gap, the largest in the middle', () => {
    expect(a2).toBe(2 * 72 * IN);
    const column = [...center].sort((a, b) => b.y - a.y);
    expect(column.map(sizeOf)).toEqual(['12x12', '16x20', '10x8']);
    expect(column[0]!.y - top(column[1]!)).toBe(GAP);
    expect(column[1]!.y - top(column[2]!)).toBe(GAP);
    // 44" tall, centered on the anchor height (57").
    expect([column[2]!.y / IN, top(column[0]!) / IN]).toEqual([35, 79]);
  });

  it('starts the side columns the gap from the widest of the three', () => {
    expect(Math.min(...rightSide.map((f) => f.x)) - Math.max(...center.map(right))).toBe(GAP);
  });
});

describe('Symmetric: five unmatched pieces', () => {
  const { items, obstacles, zone } = symmetricUnmatched;

  it('falls back to Salon and says why', () => {
    const result = run(symmetricUnmatched);
    expect(result.warnings).toEqual([{ code: 'symmetric-fallback', detail: '5 pieces have no matching partner.' }]);
  });

  it('is Salon’s own layout for the same seed, pool and all', () => {
    for (const seed of [0, 1, 5]) {
      const salon = distribute(items, obstacles, zone, salonOpts(seed));
      const { warnings, ...layout } = run(symmetricUnmatched, seed);
      expect(warnings).toHaveLength(1);
      expect(layout).toEqual({ ok: true, placements: salon.ok ? salon.placements : [], variants: salon.ok ? salon.variants : undefined });
    }
    expect(run(symmetricUnmatched).variants!.count).toBeGreaterThan(1);
  });
});
