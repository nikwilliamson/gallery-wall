import { rect } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { symmetricClear, symmetricDoorLeft, symmetricSwitchSide, symmetricTv, type LayoutFixture, type LayoutItem } from '../src';
import { makeEnv } from '../src/salon/plan';
import { axisCandidates, axisLattice, mirrorX, mod, snapAxis, type Lattice } from '../src/symmetric/axis';
import { pairUp } from '../src/symmetric/pairing';
import { MAX_REGION_BLOCKS } from '../src/symmetric/tuning';
import { IN, item, obstacle, voidArea } from './salon.helpers';
import { symmetricOpts } from './symmetric.helpers';

const latticeOf = (items: readonly LayoutItem[], q = 2, gap = 32): Lattice | null => axisLattice(pairUp(items), q, gap);
const pair = (id: string, w: number): LayoutItem[] => [item(`${id}l`, w, 100), item(`${id}r`, w, 100)];

describe('mod', () => {
  it('is never negative', () => {
    expect([mod(5, 4), mod(-1, 4), mod(-8, 4), mod(0, 4)]).toEqual([1, 3, 0, 0]);
  });
});

describe('axisLattice', () => {
  it('with a single, the axis is where that single centers on the grid', () => {
    // 24" wide on the 1/8" grid: twice the axis is a multiple of 4.
    expect(latticeOf([item('a', 384, 576), ...pair('p', 256)])).toEqual({ step: 4, residues: [0] });
    // 8 1/8" wide: the axis sits on an odd eighth.
    expect(latticeOf([item('a', 130, 100)])).toEqual({ step: 4, residues: [2] });
  });

  it('with pairs only, takes the axis that puts the innermost columns exactly the gap apart', () => {
    expect(latticeOf(pair('p', 256))).toEqual({ step: 4, residues: [0] });
    // A 2 1/8" gap (34): half of (A + gap) is on the grid when A is 2 more than a multiple of 4.
    expect(latticeOf(pair('p', 256), 2, 34)).toEqual({ step: 4, residues: [2] });
  });

  it('with pairs only and a gap that is off the grid, any axis that mirrors the pairs will do', () => {
    expect(latticeOf(pair('p', 256), 2, 33)).toEqual({ step: 4, residues: [0, 2] });
    // Odd widths on the 1/8" grid: the axis is on a sixteenth.
    expect(latticeOf(pair('p', 255), 2, 32)).toEqual({ step: 4, residues: [1, 3] });
  });

  it('is null when the widths disagree', () => {
    // An even and an odd pair on the 1/8" grid.
    expect(latticeOf([...pair('p', 256), ...pair('o', 187)])).toBeNull();
    // Two singles whose centers are an eighth apart.
    expect(latticeOf([item('a', 384, 576), item('b', 130, 100)])).toBeNull();
    // An odd pair and a single of even width.
    expect(latticeOf([item('a', 384, 576), ...pair('o', 187)])).toBeNull();
  });

  it('on a grid of single sixteenths every width fits', () => {
    expect(latticeOf([item('a', 385, 576), ...pair('p', 256), ...pair('o', 187)], 1)).toEqual({ step: 2, residues: [1] });
  });
});

describe('snapAxis', () => {
  const lattice: Lattice = { step: 4, residues: [2] };

  it('takes the nearest lattice value, the lower one on a tie', () => {
    expect(snapAxis(2304, { step: 4, residues: [0] })).toBe(2304);
    expect(snapAxis(2305, lattice)).toBe(2306);
    expect(snapAxis(2303.5, lattice)).toBe(2302);
    expect(snapAxis(2304, lattice)).toBe(2302); // 2302 and 2306 are equally near
    expect(snapAxis(-3, lattice)).toBe(-2);
    expect(snapAxis(-0.5, { step: 4, residues: [0] })).toBe(0);
    expect(Object.is(snapAxis(-0.5, { step: 4, residues: [0] }), 0)).toBe(true);
  });

  it('chooses among several remainders', () => {
    const two: Lattice = { step: 4, residues: [1, 3] };
    expect(snapAxis(8, two)).toBe(7); // 7 and 9 are equally near
    expect(snapAxis(8.6, two)).toBe(9);
    expect(snapAxis(6.2, two)).toBe(7);
  });
});

describe('the lattice puts every mirrored position on the grid', () => {
  const widths = fc.array(fc.integer({ min: 0, max: 600 }), { maxLength: 4 });
  it('for any widths, quantum, gap and wished-for axis', () => {
    let lattices = 0;
    fc.assert(
      fc.property(
        widths,
        widths,
        fc.constantFrom(1, 2, 4, 8),
        fc.integer({ min: 0, max: 100 }),
        fc.double({ min: -5000, max: 5000, noNaN: true }),
        fc.integer({ min: -400, max: 400 }),
        (pairWidths, singleWidths, q, gap, wish, column) => {
          const items = [
            ...pairWidths.flatMap((w, i) => [item(`l${i}`, w, 100 + i), item(`r${i}`, w, 100 + i)]),
            ...singleWidths.map((w, i) => item(`s${i}`, w, 900 + i)),
          ];
          const pairing = pairUp(items);
          const lattice = axisLattice(pairing, q, gap);
          if (lattice === null) return;
          lattices++;
          const a2 = snapAxis(wish, lattice);
          expect(Number.isInteger(a2)).toBe(true);
          // Nearest: no lattice value is closer than a full step away on the other side.
          expect(Math.abs(a2 - wish)).toBeLessThanOrEqual(lattice.step / 2);
          // A pair's right member anywhere on the grid: its mirror image is on the grid too, and mirrors back.
          const x = column * q;
          for (const p of pairing.pairs) {
            const left = mirrorX(a2, x, p.w);
            expect(mod(left, q)).toBe(0);
            expect(mirrorX(a2, left, p.w)).toBe(x);
            expect(2 * a2).toBe(2 * x + p.w + (2 * left + p.w)); // the axis is midway between their centers
          }
          // A single centered on the axis is on the grid.
          for (const s of pairing.singles) expect(mod((a2 - s.w) / 2, q)).toBe(0);
          // With no singles the innermost right piece sits exactly half a gap from the axis whenever that is on the grid.
          if (pairing.singles.length === 0 && pairing.pairs.every((p) => mod(p.w + gap, q) === 0)) {
            expect(mod((a2 + gap) / 2, q)).toBe(0);
          }
        },
      ),
      { numRuns: 2000, seed: 20261201 },
    );
    expect(lattices).toBeGreaterThan(200);
  });
});

describe('axisCandidates', () => {
  const candidates = (f: LayoutFixture, items: readonly LayoutItem[] = f.items) => {
    const env = makeEnv(f.obstacles, f.zone, symmetricOpts());
    return axisCandidates(env, items, axisLattice(pairUp(items), env.q, env.gap)!);
  };

  it('a clear wall has one candidate: the middle of the zone', () => {
    expect(candidates(symmetricClear)).toEqual([{ a2: 2 * 72 * IN, region: symmetricClear.zone, center: null }]);
  });

  it('a TV on the wall’s center is the centerpiece, and its center line the first axis', () => {
    const [first, ...rest] = candidates(symmetricTv);
    expect(first).toMatchObject({ a2: 2 * 72 * IN, center: { id: 'tv' } });
    // The strips beside the TV span the anchor height; those above and below it do not and are left out.
    expect(rest.every((c) => c.center === null)).toBe(true);
    expect(rest.map((c) => c.region.h)).toEqual(expect.arrayContaining([symmetricTv.zone.h]));
    expect(rest.filter((c) => c.region.h < symmetricTv.zone.h && c.region.w === symmetricTv.zone.w)).toEqual([]);
  });

  it('a door at the left moves the first axis to the middle of the clear stretch, and the switch moves the second further', () => {
    const [first, second] = candidates(symmetricDoorLeft);
    // Right of the door's keep-out (50.5") to the zone's right edge (141"): 95.75".
    expect(first!.a2).toBe(2 * 95.75 * IN);
    // Right of the switch's keep-out (57.75"), under the vent's: 99.375".
    expect(second!.a2).toBe(2 * 99.375 * IN);
    expect(second!.region).toEqual({ x: 57.75 * IN, y: 5 * IN, w: 83.25 * IN, h: 76 * IN });
  });

  it('a void on the wall’s center is never the centerpiece, but still cuts the clear stretches', () => {
    const tv = symmetricTv.obstacles.find((o) => o.id === 'tv')!;
    const asVoid: LayoutFixture = { ...symmetricTv, obstacles: [{ ...tv, role: 'void' }] };
    const list = candidates(asVoid);
    expect(list.every((c) => c.center === null)).toBe(true);
    // The first axis is the middle of the clear stretch beside the keep-clear area, not its center line.
    expect(list[0]!.region.w).toBeLessThan(asVoid.zone.w);
    expect(candidates(symmetricTv)[0]!.center).not.toBeNull();
    expect(voidArea('v', tv.rect, tv.clearance).role).toBe('void');
  });

  it('a switch on one side: the middle first, then the middle of the stretch beside the switch', () => {
    const list = candidates(symmetricSwitchSide);
    expect(list.map((c) => c.a2 / 2 / IN)).toEqual([72, 98.375, 25]);
    // The middle of the zone is also the last candidate, and is not listed twice.
    expect(list.filter((c) => c.a2 === 2 * 72 * IN)).toHaveLength(1);
  });

  it('snaps every candidate to the lattice', () => {
    // A single 8 1/8" wide: twice the axis must be 2 more than a multiple of 4.
    const list = candidates(symmetricSwitchSide, [item('odd', 130, 160)]);
    expect(list.length).toBeGreaterThan(1);
    for (const c of list) expect(mod(c.a2, 4)).toBe(2);
  });

  it('past MAX_REGION_BLOCKS obstacles only the large ones shape the clear stretches', () => {
    const zone = rect(0, 0, 200 * IN, 100 * IN);
    const items = [item('a', 160, 160)];
    // A column of switch plates down the wall at x = 150": together they would split the wall.
    const plates = (n: number) => Array.from({ length: n }, (_, i) => obstacle(`s${i}`, rect(150 * IN, i * 40, 44, 40), 0));
    const axes = (n: number): number[] => {
      const env = makeEnv(plates(n), zone, symmetricOpts(0, { anchorY: undefined }));
      return axisCandidates(env, items, axisLattice(pairUp(items), env.q, env.gap)!).map((c) => c.a2 / 2 / IN);
    };
    expect(axes(MAX_REGION_BLOCKS)).toContain(75); // the stretch left of the plates
    expect(axes(MAX_REGION_BLOCKS + 1)).toEqual([100]); // too many to weigh: the plates are ignored here
  });
});
