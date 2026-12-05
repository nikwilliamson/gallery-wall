import { describe, expect, it } from 'vitest';
import { fixtureRect, keepOuts } from '../src/keepout';
import { rect } from '../src/rect';
import { stairsObstacles } from '../src/stairs';
import { inches } from '../src/units';
import { DEFAULT_CONSTRAINTS, doorStyle, wallBounds, type DoorFixture, type DoorStyle, type Fixture, type Wall } from '../src/wall';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));

function makeWall(trim: Partial<Wall['trim']> = {}): Wall {
  return {
    width: inches(144),
    heightLeft: inches(96),
    heightRight: inches(96),
    color: '#ffffff',
    trim: { baseboard: null, crown: null, chairRail: null, ...trim },
  };
}

const door: Fixture = {
  type: 'door',
  id: 'door-1',
  label: 'Door',
  x: inches(8),
  width: inches(36),
  height: inches(80),
  casingWidth: inches(3),
};

const windowFixture: Fixture = {
  type: 'window',
  id: 'window-1',
  label: 'Window',
  x: inches(60),
  sillHeight: inches(36),
  width: inches(30),
  height: inches(40),
  casingWidth: inches(2),
};

const switchPlate: Fixture = {
  type: 'fixture',
  id: 'switch-1',
  label: 'Switch',
  preset: 'switch',
  shape: 'rect',
  rect: r(50, 46, 3, 5),
};

describe('DEFAULT_CONSTRAINTS', () => {
  it('is 2", 3", 12", 3", 58"', () => {
    expect(DEFAULT_CONSTRAINTS).toEqual({
      minGap: 32,
      edgeMargin: 48,
      ceilingMargin: 192,
      fixtureClearance: 48,
      centerlineHeight: 928,
    });
  });
});

describe('wallBounds', () => {
  it('is the wall as a rect from the floor', () => {
    expect(wallBounds(makeWall())).toEqual(r(0, 0, 144, 96));
  });

  it('uses the lower ceiling height', () => {
    expect(wallBounds({ ...makeWall(), heightRight: inches(84) })).toEqual(r(0, 0, 144, 84));
    expect(wallBounds({ ...makeWall(), heightLeft: inches(90) })).toEqual(r(0, 0, 144, 90));
  });
});

describe('fixtureRect', () => {
  it('includes the door casing on the left, right and top, and sits on the floor', () => {
    // 36" door at x = 8" with 3" casing: 5" to 47", and 83" tall.
    expect(fixtureRect(door)).toEqual(r(5, 0, 42, 83));
  });

  it('is the bare door when there is no casing', () => {
    expect(fixtureRect({ ...door, casingWidth: inches(0) })).toEqual(r(8, 0, 36, 80));
  });

  it('includes the window casing on all four sides', () => {
    // 30"x40" at x = 60", sill 36", 2" casing: x 58"..92", y 34"..78".
    expect(fixtureRect(windowFixture)).toEqual(r(58, 34, 34, 44));
  });

  it('is the rect of a small fixture', () => {
    expect(fixtureRect(switchPlate)).toEqual(r(50, 46, 3, 5));
  });

  it('uses the bounding box of a circular fixture', () => {
    const vent: Fixture = { ...switchPlate, id: 'vent-1', preset: 'custom', shape: 'circle', rect: r(100, 80, 6, 6) };
    expect(fixtureRect(vent)).toEqual(r(100, 80, 6, 6));
  });
});

describe('keepOuts', () => {
  const c = { ...DEFAULT_CONSTRAINTS, fixtureClearance: inches(4), edgeMargin: inches(2) };

  it('is empty for a bare wall', () => {
    expect(keepOuts(makeWall(), [], c)).toEqual([]);
  });

  it('gives one obstacle per fixture, in order, with fixtureClearance', () => {
    expect(keepOuts(makeWall(), [door, switchPlate, windowFixture], c)).toEqual([
      { id: 'door-1', rect: r(5, 0, 42, 83), clearance: inches(4), kind: 'opening' },
      { id: 'switch-1', rect: r(50, 46, 3, 5), clearance: inches(4), kind: 'fixture' },
      { id: 'window-1', rect: r(58, 34, 34, 44), clearance: inches(4), kind: 'opening' },
    ]);
  });

  it('adds a full-width baseboard from the floor, with edgeMargin clearance', () => {
    const wall = makeWall({ baseboard: { height: inches(5), keepOut: true } });
    expect(keepOuts(wall, [], c)).toEqual([
      { id: 'trim:baseboard', rect: r(0, 0, 144, 5), clearance: inches(2), kind: 'trim' },
    ]);
  });

  it('adds a full-width crown at the top of the wall', () => {
    const wall = makeWall({ crown: { depth: inches(4), keepOut: true } });
    expect(keepOuts(wall, [], c)).toEqual([
      { id: 'trim:crown', rect: r(0, 92, 144, 4), clearance: inches(2), kind: 'trim' },
    ]);
  });

  it('hangs the crown from the lower ceiling height', () => {
    const wall = { ...makeWall({ crown: { depth: inches(4), keepOut: true } }), heightRight: inches(90) };
    expect(keepOuts(wall, [], c)[0]?.rect).toEqual(r(0, 86, 144, 4));
  });

  it("gives a band for a chair rail in 'rail' mode, with its top at the rail height", () => {
    const wall = makeWall({
      chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true },
    });
    expect(keepOuts(wall, [], c)).toEqual([
      { id: 'trim:chair-rail', rect: r(0, 33, 144, 3), clearance: inches(2), kind: 'trim' },
    ]);
  });

  it("gives floor-to-height for a chair rail in 'wainscot' mode", () => {
    const wall = makeWall({
      chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true },
    });
    expect(keepOuts(wall, [], c)).toEqual([
      { id: 'trim:chair-rail', rect: r(0, 0, 144, 36), clearance: inches(2), kind: 'trim' },
    ]);
  });

  it('stops a rail thicker than its height at the floor', () => {
    const wall = makeWall({
      chairRail: { height: inches(2), thickness: inches(3), mode: 'rail', keepOut: true },
    });
    expect(keepOuts(wall, [], c)[0]?.rect).toEqual(r(0, 0, 144, 2));
  });

  it('gives no obstacle for trim with keepOut off', () => {
    const wall = makeWall({
      baseboard: { height: inches(5), keepOut: false },
      crown: { depth: inches(4), keepOut: false },
      chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: false },
    });
    expect(keepOuts(wall, [], c)).toEqual([]);
  });

  it('lists fixtures first, then baseboard, chair rail and crown', () => {
    const wall = makeWall({
      baseboard: { height: inches(5), keepOut: true },
      crown: { depth: inches(4), keepOut: true },
      chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true },
    });
    expect(keepOuts(wall, [switchPlate, door], c).map((o) => o.id)).toEqual([
      'switch-1',
      'door-1',
      'trim:baseboard',
      'trim:chair-rail',
      'trim:crown',
    ]);
  });

  it('gives stairs their stepped trim keep-out, in their place, instead of an opening', () => {
    const wall = { ...makeWall(), width: inches(200), heightLeft: inches(216), heightRight: inches(216) };
    const f13: Fixture = {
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
    const stairs = stairsObstacles(f13, wall.width, c.edgeMargin);
    const out = keepOuts(wall, [switchPlate, f13, door], c);
    expect(out).toEqual([out[0], ...stairs, out.at(-1)]);
    expect(out[0]?.id).toBe('switch-1');
    expect(out.at(-1)?.id).toBe('door-1');
    expect(stairs.length).toBeGreaterThan(0);
    for (const o of stairs) expect(o).toMatchObject({ kind: 'trim', clearance: c.edgeMargin });
    expect(out.some((o) => o.id === 'stairs-1')).toBe(false);
  });
});

describe('door styles', () => {
  const hinged: DoorFixture = {
    type: 'door',
    id: 'closet',
    label: 'Closet',
    x: inches(8),
    width: inches(36),
    height: inches(80),
    casingWidth: inches(3),
  };
  const styles: DoorStyle[] = ['hinged', 'folding', 'double-folding'];

  it('reads a door with no style as hinged', () => {
    expect(doorStyle(hinged)).toBe('hinged');
    for (const style of styles) expect(doorStyle({ ...hinged, style })).toBe(style);
  });

  it('gives a folding door the same opening-plus-casing rect and keep-out as a hinged one', () => {
    const c = { ...DEFAULT_CONSTRAINTS, fixtureClearance: inches(4) };
    for (const style of styles) {
      const styled: DoorFixture = { ...hinged, style };
      expect(fixtureRect(styled), style).toEqual(r(5, 0, 42, 83));
      expect(keepOuts(makeWall(), [styled], c), style).toEqual(keepOuts(makeWall(), [hinged], c));
    }
  });
});
