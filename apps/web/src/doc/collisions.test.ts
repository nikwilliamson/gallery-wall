import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  collisionsForItem,
  collisionsWith,
  describeCollision,
  selectCollisions,
  severityByItem,
  type Collision,
} from './collisions';
import { createCanvas, createEmptyDoc, createFrame } from './defaults';
import { newItemId } from './ids';
import { createDoor, createFixtureFromPreset } from './presets';
import type { FixtureId, GalleryItem, ItemId, Rect, WallDoc } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);
const frame = (raw: string, r: Rect, label = ''): GalleryItem => createFrame(r, { id: id(raw), label });

/** 144" x 96" with a 4" baseboard and a switch whose body is 70 5/8"..73 3/8" x 45 3/4"..50 1/4". */
function wall(items: GalleryItem[]): WallDoc {
  const doc = createEmptyDoc();
  doc.wall = { ...doc.wall, trim: { ...doc.wall.trim, baseboard: { height: inches(4), keepOut: true } } };
  const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(48) }, { id: 'plate' as FixtureId });
  doc.fixtures['plate' as FixtureId] = plate;
  for (const item of items) {
    doc.items[item.id] = item;
    doc.itemOrder.push(item.id);
  }
  return doc;
}
const kinds = (cs: readonly Collision[]): string[] => cs.map((c) => `${c.itemId}:${c.kind}:${c.otherId ?? ''}`);

describe('selectCollisions', () => {
  it('is empty for a piece clear of everything', () => {
    expect(selectCollisions(wall([frame('a', rect(inches(20), inches(40), inches(16), inches(20)))]))).toEqual([]);
  });

  it('flags a piece on the switch red, and one inside its clearance amber', () => {
    const on = wall([frame('a', rect(inches(64), inches(40), inches(16), inches(20)))]);
    expect(selectCollisions(on)).toMatchObject([{ itemId: 'a', severity: 'red', kind: 'fixture-overlap', otherId: 'plate' }]);

    // Left edge 2" right of the plate: inside the 3" clearance, not touching.
    const near = wall([frame('a', rect(inches(75.375), inches(40), inches(16), inches(20)))]);
    expect(selectCollisions(near)).toMatchObject([
      { itemId: 'a', severity: 'amber', kind: 'fixture-clearance', otherId: 'plate', separation: inches(2) },
    ]);
    const clear = wall([frame('a', rect(inches(76.375), inches(40), inches(16), inches(20)))]);
    expect(selectCollisions(clear)).toEqual([]);
  });

  it('flags pieces against each other, trim, the margin and the wall edge', () => {
    const doc = wall([
      frame('a', rect(inches(10), inches(60), inches(10), inches(10))),
      frame('b', rect(inches(15), inches(62), inches(10), inches(10))),
      frame('c', rect(inches(26), inches(62), inches(10), inches(10))),
      frame('d', rect(inches(100), inches(2), inches(10), inches(10))),
      frame('e', rect(inches(140), inches(60), inches(10), inches(10))),
      frame('f', rect(inches(120), inches(84), inches(10), inches(10))),
    ]);
    expect(kinds(selectCollisions(doc))).toEqual([
      'a:item-overlap:b',
      'b:item-gap:c',
      'b:item-overlap:a',
      'c:item-gap:b',
      'd:trim-overlap:trim:baseboard',
      'e:outside-wall:',
      'f:edge-margin:',
    ]);
  });

  it('uses the keep-outs: a door counts with its casing', () => {
    const doc = wall([frame('a', rect(inches(48), inches(60), inches(10), inches(10)))]);
    doc.fixtures = { ...doc.fixtures, ['door' as FixtureId]: createDoor(inches(8), { id: 'door', casingWidth: inches(3) }) };
    // Casing ends at 47": the frame is 1" from it.
    expect(selectCollisions(doc)).toMatchObject([{ kind: 'fixture-clearance', otherId: 'door', separation: inches(1) }]);
  });

  it('is memoized on the parts of the doc it reads', () => {
    const doc = wall([frame('a', rect(inches(64), inches(40), inches(16), inches(20)))]);
    const first = selectCollisions(doc);
    expect(selectCollisions({ ...doc, name: 'Renamed', zone: { ...doc.zone } })).toBe(first);
    expect(selectCollisions({ ...doc, items: { ...doc.items } })).not.toBe(first);
    expect(selectCollisions({ ...doc, constraints: { ...doc.constraints } })).toEqual(first);
  });
});

describe('collisionsWith', () => {
  it('works out a drag preview without touching the doc', () => {
    const a = frame('a', rect(inches(20), inches(40), inches(16), inches(20)));
    const doc = wall([a]);
    const dragged = { ...a, rect: rect(inches(64), inches(40), inches(16), inches(20)) };
    expect(collisionsWith(doc, { items: [dragged] })).toMatchObject([{ severity: 'red', kind: 'fixture-overlap' }]);
    expect(selectCollisions(doc)).toEqual([]);
  });

  it('follows a fixture being dragged onto a piece', () => {
    const doc = wall([frame('a', rect(inches(20), inches(40), inches(16), inches(20)))]);
    const moved = createFixtureFromPreset('switch-single', { x: inches(28), y: inches(50) }, { id: 'plate' as FixtureId });
    expect(collisionsWith(doc, { fixtures: [moved] })).toMatchObject([{ itemId: 'a', kind: 'fixture-overlap', otherId: 'plate' }]);
  });
});

describe('severityByItem and collisionsForItem', () => {
  const list: Collision[] = [
    { itemId: 'a', severity: 'amber', kind: 'edge-margin' },
    { itemId: 'a', severity: 'red', kind: 'item-overlap', otherId: 'b' },
    { itemId: 'a', severity: 'amber', kind: 'item-gap', otherId: 'c' },
    { itemId: 'b', severity: 'red', kind: 'item-overlap', otherId: 'a' },
    { itemId: 'c', severity: 'amber', kind: 'item-gap', otherId: 'a' },
  ];

  it('gives each item its worst colour', () => {
    expect([...severityByItem(list)]).toEqual([
      ['a', 'red'],
      ['b', 'red'],
      ['c', 'amber'],
    ]);
    expect(severityByItem([]).size).toBe(0);
  });

  it("lists one item's collisions red first", () => {
    expect(collisionsForItem(list, 'a').map((c) => c.kind)).toEqual(['item-overlap', 'edge-margin', 'item-gap']);
    expect(collisionsForItem(list, 'z')).toEqual([]);
  });
});

describe('describeCollision', () => {
  const doc = wall([
    frame('a', rect(0, 0, 16, 16), 'Frame 3'),
    { ...createCanvas(rect(0, 0, 16, 16), { id: id('b') }) },
  ]);
  const say = (c: Omit<Collision, 'itemId' | 'severity'>, d: WallDoc = doc): string =>
    describeCollision(d, { itemId: 'x', severity: 'amber', ...c });

  it('says what a piece overlaps', () => {
    expect(say({ kind: 'fixture-overlap', otherId: 'plate' })).toBe('Overlaps Single switch');
    expect(say({ kind: 'item-overlap', otherId: 'a' })).toBe('Overlaps Frame 3');
    expect(say({ kind: 'item-overlap', otherId: 'b' })).toBe('Overlaps Canvas');
    expect(say({ kind: 'trim-overlap', otherId: 'trim:baseboard' })).toBe('Overlaps the baseboard');
    expect(say({ kind: 'trim-overlap', otherId: 'trim:crown' })).toBe('Overlaps the crown');
  });

  it("says what it is too close to, with the doc's own distance", () => {
    expect(say({ kind: 'item-gap', otherId: 'a' })).toBe('Closer than 2" to Frame 3');
    expect(say({ kind: 'fixture-clearance', otherId: 'plate' })).toBe('Closer than 3" to Single switch');
    expect(say({ kind: 'edge-margin' })).toBe('Closer than 3" to the edge of the wall');
    expect(say({ kind: 'edge-margin', otherId: 'trim:baseboard' })).toBe('Closer than 3" to the baseboard');
    expect(say({ kind: 'outside-wall' })).toBe('Hangs past the edge of the wall');
  });

  it('follows the constraints and the display unit', () => {
    const wide = { ...doc, constraints: { ...doc.constraints, minGap: inches(2.5) } };
    expect(say({ kind: 'item-gap', otherId: 'a' }, wide)).toBe('Closer than 2 1/2" to Frame 3');
    expect(say({ kind: 'item-gap', otherId: 'a' }, { ...doc, displayUnit: 'metric' })).toBe('Closer than 51 mm to Frame 3');
    expect(describeCollision(doc, { itemId: 'x', severity: 'amber', kind: 'item-gap', otherId: 'a' }, 'metric')).toBe(
      'Closer than 51 mm to Frame 3',
    );
  });

  it('tells a chair rail from a wainscot, and copes with something it cannot name', () => {
    const rail = { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true } as const;
    const railed = { ...doc, wall: { ...doc.wall, trim: { ...doc.wall.trim, chairRail: rail } } };
    const panelled = { ...doc, wall: { ...doc.wall, trim: { ...doc.wall.trim, chairRail: { ...rail, mode: 'wainscot' as const } } } };
    expect(say({ kind: 'trim-overlap', otherId: 'trim:chair-rail' }, railed)).toBe('Overlaps the chair rail');
    expect(say({ kind: 'trim-overlap', otherId: 'trim:chair-rail' }, panelled)).toBe('Overlaps the wainscot');
    expect(say({ kind: 'fixture-overlap', otherId: 'gone' })).toBe('Overlaps a fixture');
    expect(say({ kind: 'item-overlap' })).toBe('Overlaps the wall');
  });
});
