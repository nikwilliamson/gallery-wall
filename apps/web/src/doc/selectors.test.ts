import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { createDoor, createFixtureFromPreset } from './presets';
import { selectKeepOuts, selectZone, trimBands, trimIsKeepOut } from './selectors';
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

describe('selectZone', () => {
  it('is the default zone right of the door, symmetric about 57", with the switch left inside it', () => {
    const doc = doorWall();
    const zone = selectZone(doc);
    expect(zone).toEqual(rect(inches(50), inches(21), inches(91), inches(72)));
    // The switch sits inside the zone: small fixtures are obstacles, not blockers (A-6).
    const plate = Object.values(doc.fixtures).find((f) => f.type === 'fixture');
    expect(plate?.type === 'fixture' && plate.rect.x > (zone?.x ?? 0)).toBe(true);
  });

  it('is the margin-inset wall, cut symmetric, on a bare wall', () => {
    expect(selectZone(createEmptyDoc())).toEqual(rect(inches(3), inches(21), inches(138), inches(72)));
  });

  it('follows the constraints', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, edgeMargin: inches(6), centerlineHeight: inches(48) };
    expect(selectZone(doc)).toEqual(rect(inches(6), inches(6), inches(132), inches(84)));
  });

  it('ignores trim that does not count as a keep-out', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, centerlineHeight: inches(30) };
    doc.wall = withTrim({ baseboard: { height: inches(10), keepOut: true } });
    expect(selectZone(doc)?.y).toBe(inches(13));
    doc.wall = withTrim({ baseboard: { height: inches(10), keepOut: false } });
    expect(selectZone(doc)?.y).toBe(inches(3));
  });

  it('is the stored rect when the zone is manual', () => {
    const doc = doorWall();
    const manual = rect(inches(60), inches(30), inches(40), inches(40));
    doc.zone = { ...doc.zone, source: 'manual', rect: manual };
    expect(selectZone(doc)).toBe(manual);
  });

  it('is null when nothing is clear', () => {
    const doc = createEmptyDoc({ width: inches(5), height: inches(5) });
    expect(selectZone(doc)).toBeNull();
  });

  it('is memoized on the parts it reads', () => {
    const doc = doorWall();
    const first = selectZone(doc);
    expect(selectZone({ ...doc, name: 'Renamed' })).toBe(first);
    const moved = { ...doc, fixtures: { ...doc.fixtures } };
    expect(selectZone(moved)).toEqual(first);
    expect(selectZone(moved)).not.toBe(first);
  });
});
