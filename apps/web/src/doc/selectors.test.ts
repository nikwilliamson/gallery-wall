import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { createDoor, createFixtureFromPreset } from './presets';
import { selectArrangeArea, selectKeepOuts, selectLayoutArea, trimBands, trimIsKeepOut } from './selectors';
import type { Fixture, FixtureId, Wall, WallDoc } from './types';

const bare = createEmptyDoc().wall; // 144" x 96"
const withTrim = (trim: Partial<Wall['trim']>): Wall => ({ ...bare, trim: { ...bare.trim, ...trim } });

describe('trimBands', () => {
  it('is empty for a wall with no trim', () => {
    expect(trimBands(bare)).toEqual([]);
  });

  it('places the baseboard on the floor and the crown at the ceiling', () => {
    const bands = trimBands(
      withTrim({
        baseboard: { height: inches(4), keepOut: true },
        crown: { depth: inches(3), keepOut: false },
      }),
    );
    expect(bands).toEqual([
      { kind: 'baseboard', rect: rect(0, 0, inches(144), inches(4)) },
      { kind: 'crown', rect: rect(0, inches(93), inches(144), inches(3)) },
    ]);
  });

  it('draws a chair rail as a band whose top is at its height', () => {
    const bands = trimBands(
      withTrim({ chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true } }),
    );
    expect(bands).toEqual([{ kind: 'chairRail', rect: rect(0, inches(33), inches(144), inches(3)) }]);
  });

  it('draws wainscot from the floor up, behind the baseboard', () => {
    const bands = trimBands(
      withTrim({
        baseboard: { height: inches(4), keepOut: true },
        chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true },
      }),
    );
    expect(bands.map((b) => b.kind)).toEqual(['wainscot', 'baseboard']);
    expect(bands[0]?.rect).toEqual(rect(0, 0, inches(144), inches(36)));
  });

  it('ignores the keepOut toggle: trim is drawn either way', () => {
    expect(trimBands(withTrim({ baseboard: { height: inches(4), keepOut: false } }))).toHaveLength(1);
  });

  it('clips trim to the wall and drops bands with no height', () => {
    const bands = trimBands(
      withTrim({
        baseboard: { height: inches(0), keepOut: true },
        crown: { depth: inches(200), keepOut: true },
        chairRail: { height: inches(2), thickness: inches(3), mode: 'rail', keepOut: true },
      }),
    );
    expect(bands).toEqual([
      { kind: 'chairRail', rect: rect(0, 0, inches(144), inches(2)) },
      { kind: 'crown', rect: rect(0, 0, inches(144), inches(96)) },
    ]);
  });

  it('uses the lower ceiling height when the two sides differ', () => {
    const sloped: Wall = { ...withTrim({ crown: { depth: inches(3), keepOut: true } }), heightRight: inches(90) };
    expect(trimBands(sloped)[0]?.rect).toEqual(rect(0, inches(87), inches(144), inches(3)));
  });
});

describe('trimIsKeepOut', () => {
  it('reads each band from the trim it is drawn for', () => {
    const wall = withTrim({
      baseboard: { height: inches(4), keepOut: true },
      crown: { depth: inches(3), keepOut: false },
      chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true },
    });
    expect(trimIsKeepOut(wall, 'baseboard')).toBe(true);
    expect(trimIsKeepOut(wall, 'crown')).toBe(false);
    expect(trimIsKeepOut(wall, 'wainscot')).toBe(true);
    expect(trimIsKeepOut(wall, 'chairRail')).toBe(true);
    expect(trimIsKeepOut(bare, 'baseboard')).toBe(false);
  });
});

/** The geometry tests' wall: 144" x 96", 5" baseboard, a 36" x 80" door with 3" casing at 8", and a switch. */
function doorWall(): WallDoc {
  const doc = createEmptyDoc();
  doc.wall = withTrim({ baseboard: { height: inches(5), keepOut: true } });
  const fixtures: Fixture[] = [
    createDoor(inches(8), { id: 'door', casingWidth: inches(3) }),
    createFixtureFromPreset('switch-single', { x: inches(55.5), y: inches(48.5) }),
  ];
  for (const f of fixtures) doc.fixtures[f.id as FixtureId] = f;
  return doc;
}

describe('selectKeepOuts', () => {
  it('has one obstacle per fixture, then the keep-out trim', () => {
    const doc = doorWall();
    expect(selectKeepOuts(doc).map((o) => [o.id.startsWith('trim') ? o.id : o.kind, o.kind])).toEqual([
      ['opening', 'opening'],
      ['fixture', 'fixture'],
      ['trim:baseboard', 'trim'],
    ]);
    expect(selectKeepOuts(doc)[0]?.rect).toEqual(rect(inches(5), 0, inches(42), inches(83)));
  });

  it('returns the same array until the wall, fixtures or constraints change', () => {
    const doc = doorWall();
    const first = selectKeepOuts(doc);
    expect(selectKeepOuts({ ...doc, name: 'Renamed' })).toBe(first);
    expect(selectKeepOuts({ ...doc, constraints: { ...doc.constraints, fixtureClearance: inches(4) } })).not.toBe(first);
  });
});

describe('selectLayoutArea', () => {
  it('is the wall inset by the edge margin on a bare wall', () => {
    expect(selectLayoutArea(createEmptyDoc())).toEqual(rect(inches(3), inches(3), inches(138), inches(90)));
  });

  it('does not cut doors, windows or switches out: pieces go around them', () => {
    const doc = doorWall();
    // Only the 5" baseboard shapes it: the bottom is its top plus the 3" margin.
    expect(selectLayoutArea(doc)).toEqual(rect(inches(3), inches(8), inches(138), inches(85)));
    const door = selectKeepOuts(doc)[0];
    expect(door !== undefined && door.rect.x > inches(3) && door.rect.x + door.rect.w < inches(141)).toBe(true);
  });

  it('starts above a wainscot and stops below a crown, each with the margin', () => {
    const doc = createEmptyDoc();
    doc.wall = withTrim({
      baseboard: { height: inches(4), keepOut: true },
      chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true },
      crown: { depth: inches(5), keepOut: true },
    });
    expect(selectLayoutArea(doc)).toEqual(rect(inches(3), inches(39), inches(138), inches(49)));
  });

  it('treats a chair rail band as an obstacle, not a floor', () => {
    const doc = createEmptyDoc();
    doc.wall = withTrim({ chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true } });
    expect(selectLayoutArea(doc)).toEqual(rect(inches(3), inches(3), inches(138), inches(90)));
  });

  it('ignores trim that does not count as a keep-out', () => {
    const doc = createEmptyDoc();
    doc.wall = withTrim({ baseboard: { height: inches(10), keepOut: true }, crown: { depth: inches(4), keepOut: false } });
    expect(selectLayoutArea(doc)).toEqual(rect(inches(3), inches(13), inches(138), inches(80)));
    doc.wall = withTrim({ baseboard: { height: inches(10), keepOut: false } });
    expect(selectLayoutArea(doc)?.y).toBe(inches(3));
  });

  it('follows the edge margin, and ignores the stored zone', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, edgeMargin: inches(6) };
    doc.zone = { ...doc.zone, source: 'manual', rect: rect(inches(60), inches(30), inches(40), inches(40)) };
    expect(selectLayoutArea(doc)).toEqual(rect(inches(6), inches(6), inches(132), inches(84)));
  });

  it('is not affected by the ceiling margin, which binds auto-arrange only (selectArrangeArea)', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, ceilingMargin: inches(30) };
    expect(selectLayoutArea(doc)).toEqual(rect(inches(3), inches(3), inches(138), inches(90)));
  });

  it('is null when the margins leave nothing', () => {
    expect(selectLayoutArea(createEmptyDoc({ width: inches(5), height: inches(5) }))).toBeNull();
    const low = createEmptyDoc({ height: inches(12) });
    low.wall = { ...low.wall, trim: { ...low.wall.trim, baseboard: { height: inches(8), keepOut: true } } };
    expect(selectLayoutArea(low)).toBeNull();
  });

  it('is memoized on the parts it reads', () => {
    const doc = doorWall();
    const first = selectLayoutArea(doc);
    expect(selectLayoutArea({ ...doc, name: 'Renamed' })).toBe(first);
    const moved = { ...doc, fixtures: { ...doc.fixtures } };
    expect(selectLayoutArea(moved)).toEqual(first);
    expect(selectLayoutArea(moved)).not.toBe(first);
  });
});

describe('selectArrangeArea', () => {
  it('is the layout area with its top held the ceiling margin below the ceiling', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, ceilingMargin: inches(12) };
    // 96" less 12": 84", so 81" tall from the 3" bottom.
    expect(selectArrangeArea(doc)).toEqual(rect(inches(3), inches(3), inches(138), inches(81)));
    doc.constraints = { ...doc.constraints, ceilingMargin: inches(20) };
    expect(selectArrangeArea(doc)).toEqual(rect(inches(3), inches(3), inches(138), inches(73)));
  });

  it('does not narrow the sides or lift the bottom', () => {
    const doc = doorWall();
    doc.constraints = { ...doc.constraints, ceilingMargin: inches(30) };
    const arrange = selectArrangeArea(doc);
    const layout = selectLayoutArea(doc);
    expect(arrange).toEqual(rect(layout?.x ?? 0, layout?.y ?? 0, layout?.w ?? 0, inches(66) - (layout?.y ?? 0)));
  });

  it('is the layout area itself when the ceiling margin is no more than the edge margin', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, ceilingMargin: inches(3) };
    expect(selectArrangeArea(doc)).toEqual(selectLayoutArea(doc));
    doc.constraints = { ...doc.constraints, edgeMargin: inches(6), ceilingMargin: inches(2) };
    expect(selectArrangeArea(doc)).toEqual(rect(inches(6), inches(6), inches(132), inches(84)));
  });

  it('never rises above a crown keep-out that already holds the layout area lower', () => {
    const doc = createEmptyDoc();
    doc.wall = withTrim({ crown: { depth: inches(20), keepOut: true } });
    // The crown's underside is 76", less the 3" clearance: 73". The 12" ceiling margin would allow 84".
    expect(selectArrangeArea(doc)).toEqual(selectLayoutArea(doc));
    expect(selectArrangeArea(doc)).toEqual(rect(inches(3), inches(3), inches(138), inches(70)));
  });

  it('is null when the margin leaves nothing, or the layout area is null already', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, ceilingMargin: inches(95) };
    expect(selectArrangeArea(doc)).toBeNull();
    expect(selectArrangeArea(createEmptyDoc({ width: inches(5), height: inches(5) }))).toBeNull();
  });

  it('is memoized on the parts it reads', () => {
    const doc = doorWall();
    const first = selectArrangeArea(doc);
    expect(selectArrangeArea({ ...doc, name: 'Renamed' })).toBe(first);
    const margin = { ...doc, constraints: { ...doc.constraints, ceilingMargin: inches(20) } };
    expect(selectArrangeArea(margin)).not.toBe(first);
  });
});
