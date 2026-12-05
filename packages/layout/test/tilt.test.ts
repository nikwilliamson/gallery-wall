import { inches, rect, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyTilt, liftAt, maxLiftOver, validatePlacements, type LayoutItem, type Obstacle, type Placement, type TiltSpec } from '../src';

const q = sx(2);
const gap = sx(8);
const slope = (s: number, to = 1000) => [[0, 0], [to, s * to]] as const;

describe('liftAt', () => {
  it('interpolates along the profile and runs flat beyond both ends', () => {
    const profile = [[0, 0], [100, 75]] as const;
    expect(liftAt(profile, 40)).toBe(30);
    expect(liftAt(profile, -20)).toBe(0);
    expect(liftAt(profile, 160)).toBe(75);
  });

  it('maxLiftOver takes the highest lift across a footprint, vertices inside included', () => {
    expect(maxLiftOver([[0, 0], [100, 75]], 20, 40)).toBe(30);
    expect(maxLiftOver([[0, 75], [100, 0]], 20, 40)).toBe(60);
    expect(maxLiftOver([[0, 0], [50, 30], [100, 0]], 40, 60)).toBe(30);
  });
});

describe('applyTilt', () => {
  it('lifts side-by-side pieces by the highest lift under their footprints', () => {
    const items: LayoutItem[] = [
      { id: 'a', w: sx(20), h: sx(20) },
      { id: 'b', w: sx(20), h: sx(20) },
    ];
    const flat: Placement[] = [
      { id: 'a', x: sx(20), y: sx(50) },
      { id: 'b', x: sx(60), y: sx(50) },
    ];
    const tilt: TiltSpec = { profile: slope(0.75), obstacles: [], zone: rect(0, 0, 400, 400), gap, quantum: q };
    const out = applyTilt(items, flat, tilt);
    // The lift at each right edge: 0.75 x 40 = 30 and 0.75 x 80 = 60.
    expect(out).toEqual([
      { id: 'a', x: 20, y: 80 },
      { id: 'b', x: 60, y: 110 },
    ]);
    expect(validatePlacements(items, out!, [], tilt.zone, gap)).toEqual([]);
  });

  it('a wide piece over a sloped stepped band clears it, where a centre lift would sink its downhill corner', () => {
    // One rect per 10" column, top = 0.75 x its right edge. Flattened pointwise this is a band 7.5" tall.
    const columns: Obstacle[] = Array.from({ length: 10 }, (_, i) => ({
      id: `stairs:s:${i}`,
      rect: rect(i * inches(10), 0, inches(10), 0.75 * (i + 1) * inches(10)),
      clearance: inches(1),
    }));
    const items: LayoutItem[] = [{ id: 'wide', w: inches(24), h: inches(10) }];
    const flat: Placement[] = [{ id: 'wide', x: inches(25), y: sx(inches(7.5) + inches(1)) }];
    const zone = rect(0, 0, inches(100), inches(150));
    const out = applyTilt(items, flat, { profile: slope(0.75, inches(100)), obstacles: columns, zone, gap, quantum: q });
    expect(out).not.toBeNull();
    expect(validatePlacements(items, out!, columns, zone, gap)).toEqual([]);
  });

  // A 40-wide piece below and right, a 10-wide piece above and left that lifts less, so the lift closes
  // their gap: lower lifts 37.5 (to 88, top 108), upper lifts 7.5 (to 98).
  const stacked: LayoutItem[] = [
    { id: 'lower', w: sx(40), h: sx(20) },
    { id: 'upper', w: sx(10), h: sx(10) },
  ];
  const stackedFlat: Placement[] = [
    { id: 'lower', x: sx(10), y: sx(50) },
    { id: 'upper', x: sx(0), y: sx(90) },
  ];
  // A staying piece just above the upper one (and clear of the lower one): it allows the upper piece
  // at 98 (top 108) but not raised.
  const staying: Obstacle = { id: 'stay', rect: rect(0, 112, 6, 20), clearance: sx(2), role: 'piece' };

  it('restores exactly the gap by raising the upper piece, never moving x', () => {
    const tilt: TiltSpec = { profile: slope(0.75), obstacles: [], zone: rect(0, 0, 400, 400), gap, quantum: q };
    expect(applyTilt(stacked, stackedFlat, tilt)).toEqual([
      { id: 'lower', x: 10, y: 88 },
      { id: 'upper', x: 0, y: 108 + 8 },
    ]);
  });

  it('lowers the lower piece when an obstacle blocks the raise, and fails at the zone bottom', () => {
    const tilt: TiltSpec = { profile: slope(0.75), obstacles: [staying], zone: rect(0, 0, 400, 400), gap, quantum: q };
    const out = applyTilt(stacked, stackedFlat, tilt);
    expect(out).toEqual([
      { id: 'lower', x: 10, y: 88 - 18 },
      { id: 'upper', x: 0, y: 98 },
    ]);
    expect(out!.some((p) => p.id === 'stay')).toBe(false);

    expect(applyTilt(stacked, stackedFlat, { ...tilt, zone: rect(0, 72, 400, 328) })).toBeNull();
  });

  it('pushes a lifted piece clear of an obstacle it now crowds, or fails when it cannot', () => {
    const items: LayoutItem[] = [{ id: 'a', w: sx(40), h: sx(40) }];
    const flat: Placement[] = [{ id: 'a', x: sx(0), y: sx(80) }];
    // Lifted by 0.5 x 40 = 20 to 100 (top 140), into a window whose centre is above the piece's: down to 120 - 8 - 40.
    const window: Obstacle = { id: 'window', rect: rect(0, 120, 60, 60), clearance: sx(8) };
    const tilt: TiltSpec = { profile: slope(0.5), obstacles: [window], zone: rect(0, 0, 400, 400), gap, quantum: q };
    const out = applyTilt(items, flat, tilt);
    expect(out).toEqual([{ id: 'a', x: 0, y: 72 }]);
    expect(validatePlacements(items, out!, [window], tilt.zone, gap)).toEqual([]);

    expect(applyTilt(items, flat, { ...tilt, zone: rect(0, 80, 400, 320) })).toBeNull();
  });

  it('pushes a piece past every band column it crowds on that side, not just the first', () => {
    // Two stepped columns, clearance 8. At 44 the piece crowds the lower column (4 above its top); 48
    // clears that, but its right edge is 4 from the taller column, so it needs 50 + 8.
    const columns: Obstacle[] = [
      { id: 'stairs:s:0', rect: rect(0, 0, 20, 40), clearance: sx(8) },
      { id: 'stairs:s:1', rect: rect(20, 0, 20, 50), clearance: sx(8) },
    ];
    const items: LayoutItem[] = [{ id: 'a', w: sx(16), h: sx(10) }];
    const flat: Placement[] = [{ id: 'a', x: sx(0), y: sx(44) }];
    const tilt: TiltSpec = { profile: [], obstacles: columns, zone: rect(0, 0, 100, 200), gap, quantum: q };
    expect(applyTilt(items, flat, tilt)).toEqual([{ id: 'a', x: 0, y: 58 }]);
  });

  // A stack of three under a low ceiling: the top piece is 2 from the middle one and only 2 from the
  // ceiling, and the middle one sits exactly a gap above the bottom one.
  const tower: LayoutItem[] = ['a', 'b', 'c'].map((id) => ({ id, w: sx(20), h: sx(20) }));
  const towerFlat: Placement[] = [
    { id: 'a', x: sx(0), y: sx(10) },
    { id: 'b', x: sx(0), y: sx(38) },
    { id: 'c', x: sx(0), y: sx(60) },
  ];

  it('when neither a raise nor a lone lower fits, raises to the ceiling and lowers the stack beneath for the rest', () => {
    const tilt: TiltSpec = { profile: [], obstacles: [], zone: rect(0, 0, 100, 82), gap, quantum: q };
    // c rises 2 to the ceiling; b drops the other 4, and a drops 4 to keep its gap.
    expect(applyTilt(tower, towerFlat, tilt)).toEqual([
      { id: 'a', x: 0, y: 6 },
      { id: 'b', x: 0, y: 34 },
      { id: 'c', x: 0, y: 62 },
    ]);
    // With the floor of the zone at 8 the bottom piece can't drop, so the stack can't make room.
    expect(applyTilt(tower, towerFlat, { ...tilt, zone: rect(0, 8, 100, 74) })).toBeNull();
  });

  it('every result it returns passes the validator against the real obstacles and zone', () => {
    const pieceArb = fc.record({
      x: fc.integer({ min: 0, max: 170 }),
      y: fc.integer({ min: 0, max: 140 }),
      w: fc.integer({ min: 2, max: 40 }),
      h: fc.integer({ min: 2, max: 30 }),
    });
    const obstacleArb = fc.option(
      fc.record({ x: fc.integer({ min: 0, max: 180 }), y: fc.integer({ min: 0, max: 280 }), w: fc.integer({ min: 1, max: 60 }), h: fc.integer({ min: 1, max: 60 }) }),
      { nil: undefined },
    );
    const zone = rect(0, 0, 360, 560);
    let placed = 0;
    fc.assert(
      fc.property(fc.array(pieceArb, { minLength: 1, maxLength: 10 }), fc.double({ min: 0, max: 0.9, noNaN: true }), obstacleArb, (raw, s, ob) => {
        // A valid flat layout: random pieces on the quantum, each kept only if it clears those already kept.
        const items: LayoutItem[] = [];
        const flat: Placement[] = [];
        raw.forEach((r, i) => {
          const item = { id: `p${i}`, w: sx(r.w * 2), h: sx(r.h * 2) };
          const p = { id: item.id, x: sx(Math.min(r.x * 2, 360 - item.w)), y: sx(r.y * 2) };
          if (validatePlacements([...items, item], [...flat, p], [], zone, gap).length === 0) {
            items.push(item);
            flat.push(p);
          }
        });
        const obstacles: Obstacle[] = ob === undefined ? [] : [{ id: 'o', rect: rect(ob.x * 2, ob.y * 2, ob.w, ob.h), clearance: sx(4) }];
        const tilt: TiltSpec = { profile: slope(s, 360), obstacles, zone, gap, quantum: q };
        const out = applyTilt(items, flat, tilt);
        if (out === null) return;
        placed++;
        expect(validatePlacements(items, out, obstacles, zone, gap)).toEqual([]);
        expect(out.map((p) => [p.id, p.x])).toEqual(flat.map((p) => [p.id, p.x]));
      }),
      { numRuns: 1000 },
    );
    // Not vacuous: most random layouts survive the lift.
    expect(placed).toBeGreaterThan(500);
  });
});
