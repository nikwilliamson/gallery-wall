import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fixtureRect } from '../src/keepout';
import { rect } from '../src/rect';
import {
  heightOn,
  pitchLine,
  stairProfile,
  stairsBandAbove,
  stairsObstacles,
  stairsSpan,
  stairsTopHeight,
} from '../src/stairs';
import { inches } from '../src/units';
import type { StairsFixture } from '../src/wall';

const W = inches(200);

/** 13 × 7½"/10" rising right from x 40", 1" nosing, 9¼" skirt, no rail. */
const f13: StairsFixture = {
  type: 'stairs',
  id: 'stairs-1',
  label: 'Stairs',
  rises: 'right',
  x: inches(40),
  baseHeight: inches(0),
  riserHeight: inches(7.5),
  treadDepth: inches(10),
  nosing: inches(1),
  steps: 13,
  landings: [],
  skirt: { height: inches(9.25) },
  rail: null,
};

describe('pitchLine', () => {
  it('runs from the lower floor through each nosing to the upper floor at 7½/10', () => {
    const line = pitchLine(f13, W);
    expect(line[0]).toEqual({ x: 0, y: 0 });
    expect(line).toContainEqual({ x: inches(40), y: inches(7.5) });
    expect(line.at(-1)).toEqual({ x: inches(200), y: inches(97.5) });

    // The tread vertices are the nosings, at the first through last riser (40" .. 160").
    const treads = line.filter((p) => p.x >= inches(40) && p.x <= inches(160));
    expect(treads).toHaveLength(13);
    for (let i = 1; i < treads.length; i++) {
      const a = treads[i - 1]!;
      const b = treads[i]!;
      expect((b.y - a.y) / (b.x - a.x)).toBe(7.5 / 10);
    }
  });

  it('has a landing as flat floor riser to riser, with the nosing line flat until one tread before the next riser', () => {
    const f = { ...f13, landings: [{ afterStep: 6, depth: inches(36) }] };
    // Riser 6 is at 40" + 5 × 10" = 90"; the landing floor runs 90" .. 126" at 6 × 7½" = 45".
    const profile = stairProfile(f, W);
    const at = profile.findIndex((p) => p.x === inches(90) && p.y === inches(45));
    expect(profile[at + 1]).toEqual({ x: inches(126), y: inches(45) });
    const line = pitchLine(f, W);
    for (let x = 90; x <= 126 - 10; x++) expect(heightOn(line, inches(x)), `${x}"`).toBe(inches(45));
    // Riser 7 stands at the landing's far end.
    expect(heightOn(line, inches(126))).toBe(inches(52.5));
  });

  it("mirrors about the wall's centre for stairs rising left", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: 1, max: 20 }),
        fc.option(fc.record({ afterStep: fc.integer({ min: 1, max: 19 }), depth: fc.integer({ min: 10, max: 48 }) })),
        fc.integer({ min: 0, max: 200 }),
        (startX, steps, landing, x) => {
          const landings =
            landing !== null && landing.afterStep < steps ? [{ afterStep: landing.afterStep, depth: inches(landing.depth) }] : [];
          const right: StairsFixture = { ...f13, x: inches(startX), steps, landings };
          const left: StairsFixture = { ...right, rises: 'left', x: inches(200 - startX) };
          expect(heightOn(pitchLine(left, W), W - inches(x))).toBe(heightOn(pitchLine(right, W), inches(x)));
        },
      ),
    );
  });
});

describe('stairsObstacles', () => {
  it('gives one clipped trim rect per column, covering the tread and the skirt above the nosing line', () => {
    const obstacles = stairsObstacles(f13, W, inches(3));
    expect(obstacles.length).toBeGreaterThan(0);
    obstacles.forEach((o, n) => {
      expect(o.id).toBe(`stairs:stairs-1:${n}`);
      expect(o.kind).toBe('trim');
      expect(o.clearance).toBe(inches(3));
      expect(o.rect.w).toBeGreaterThan(0);
      expect(o.rect.y).toBe(0);
      expect(o.rect.x).toBeGreaterThanOrEqual(0);
      expect(o.rect.x + o.rect.w).toBeLessThanOrEqual(W);
    });
    // Tread 5 runs from riser 5 (80") to riser 6 (90").
    const tread5 = obstacles.find((o) => o.rect.x <= inches(85) && o.rect.x + o.rect.w >= inches(85));
    expect(tread5!.rect.h).toBeGreaterThanOrEqual(5 * inches(7.5) + inches(9.25));
  });

  it('clips a flight that runs off either end of the wall, with no zero-width rect', () => {
    const cases: StairsFixture[] = [
      { ...f13, x: inches(190) },
      { ...f13, rises: 'left', x: inches(5) },
    ];
    for (const f of cases) {
      const obstacles = stairsObstacles(f, W, inches(3));
      for (const o of obstacles) {
        expect(o.rect.w, f.rises).toBeGreaterThan(0);
        expect(o.rect.x, f.rises).toBeGreaterThanOrEqual(0);
        expect(o.rect.x + o.rect.w, f.rises).toBeLessThanOrEqual(W);
      }
      // Beside the long lower floor, one or two columns of the flight fit on the wall.
      const flight = obstacles.filter((o) => o.rect.w <= inches(10));
      expect(flight.length, f.rises).toBeGreaterThanOrEqual(1);
      expect(flight.length, f.rises).toBeLessThanOrEqual(2);
    }
  });
});

describe('stairProfile, span, top and body', () => {
  it('steps from the lower floor at the near wall edge to the upper floor at the far one', () => {
    const f = { ...f13, steps: 2 };
    expect(stairProfile(f, W)).toEqual([
      { x: 0, y: 0 },
      { x: inches(40), y: 0 },
      { x: inches(40), y: inches(7.5) },
      { x: inches(50), y: inches(7.5) },
      { x: inches(50), y: inches(15) },
      { x: inches(200), y: inches(15) },
    ]);
    const left = stairProfile({ ...f, rises: 'left', x: inches(160) }, W);
    expect(left[0]).toEqual({ x: inches(200), y: 0 });
    expect(left.at(-1)).toEqual({ x: 0, y: inches(15) });
  });

  it('spans first to last riser, and tops out at base + steps × riser', () => {
    expect(stairsSpan(f13, W)).toEqual({ x0: inches(40), x1: inches(160) });
    expect(stairsSpan({ ...f13, rises: 'left', x: inches(160) }, W)).toEqual({ x0: inches(40), x1: inches(160) });
    expect(stairsSpan({ ...f13, x: inches(190) }, W)).toEqual({ x0: inches(190), x1: inches(200) });
    expect(stairsTopHeight({ ...f13, baseHeight: inches(6) })).toBe(inches(103.5));
    expect(stairsBandAbove(f13)).toBe(inches(9.25));
    expect(stairsBandAbove({ ...f13, rail: { height: inches(34) } })).toBe(inches(34));
    expect(stairsBandAbove({ ...f13, skirt: null })).toBe(0);
  });

  it('has the flight, first to last riser and up to the top plus the band, as its fixture rect', () => {
    const body = rect(inches(40), 0, inches(120), inches(97.5 + 9.25));
    expect(fixtureRect(f13)).toEqual(body);
    expect(fixtureRect({ ...f13, rises: 'left', x: inches(160) })).toEqual(body);
    const landed = { ...f13, landings: [{ afterStep: 6, depth: inches(36) }] };
    expect(fixtureRect(landed)).toEqual(rect(inches(40), 0, inches(146), inches(97.5 + 9.25)));
    // One step: no run, so a tread wide, on the side it rises to.
    const one = { ...f13, steps: 1 };
    expect(fixtureRect(one)).toEqual(rect(inches(40), 0, inches(10), inches(7.5 + 9.25)));
    expect(fixtureRect({ ...one, rises: 'left' })).toEqual(rect(inches(30), 0, inches(10), inches(7.5 + 9.25)));
  });
});
