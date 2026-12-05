import { DEFAULT_CONSTRAINTS, findCollisions, fixtureRect, inches, rect, sx, wallBounds } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import {
  clearanceHalo,
  createWallFeature,
  defaultCustomRect,
  defaultOpeningX,
  defaultPresetCenter,
  doorPanels,
  fixtureBody,
  fixtureCenter,
  fixtureList,
  fixtureMovedBy,
  fixtureOrigin,
  panelsOfDoor,
  resizedAboutCenter,
  snapToQuantum,
  uniqueFixtureLabel,
  withOrigin,
} from './fixtures';
import { createCustomFixture, createDoor, createStairs, createFixtureFromPreset, createWindow, DOOR_DEFAULTS } from './presets';
import { selectKeepOuts } from './selectors';
import type { Fixture, FixtureId, WallDoc } from './types';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));

/** A 144" x 96" wall holding the given fixtures. */
function wallWith(...fixtures: Fixture[]): WallDoc {
  const doc = createEmptyDoc();
  for (const f of fixtures) doc.fixtures[f.id as FixtureId] = f;
  return doc;
}

const door = createDoor(inches(8), { id: 'door' });
const win = createWindow(inches(60), { id: 'win' });
const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(48) });

describe('fixture geometry', () => {
  it('gives the body without casing', () => {
    expect(fixtureBody(door)).toEqual(r(8, 0, 36, 80));
    expect(fixtureBody(win)).toEqual(r(60, 36, 36, 48));
    expect(fixtureBody(plate)).toBe(plate.rect);
    expect(fixtureOrigin(win)).toEqual({ x: inches(60), y: inches(36) });
  });

  it('moves a fixture by its body corner; a door stays on the floor', () => {
    const to = { x: inches(20), y: inches(30) };
    expect(withOrigin(door, to)).toEqual({ ...door, x: inches(20) });
    expect(withOrigin(win, to)).toEqual({ ...win, x: inches(20), sillHeight: inches(30) });
    expect(withOrigin(plate, to)).toEqual({ ...plate, rect: { ...plate.rect, x: inches(20), y: inches(30) } });
  });

  it('reads a center that the factories invert', () => {
    expect(fixtureCenter(plate)).toEqual({ x: inches(72), y: inches(48) });
    const odd = createFixtureFromPreset('switch-double', { x: inches(72), y: inches(48) });
    expect(fixtureCenter(odd)).toEqual({ x: inches(72), y: inches(48) });
  });

  it('resizes about the center', () => {
    expect(resizedAboutCenter(plate, inches(6), inches(6))).toEqual(r(69, 45, 6, 6));
  });

  it('lists fixtures in the order they were added', () => {
    expect(fixtureList(wallWith(win, door, plate)).map((f) => f.id)).toEqual(['win', 'door', plate.id]);
  });

  it('snaps to the eighth', () => {
    expect([snapToQuantum(0), snapToQuantum(1), snapToQuantum(2.9), snapToQuantum(-3)]).toEqual([0, 2, 2, -2]);
  });
});

describe('clearanceHalo', () => {
  const wall = wallBounds(createEmptyDoc().wall);

  it('is the fixture grown by the clearance', () => {
    expect(clearanceHalo(win, inches(3), wall)).toEqual(r(53.5, 29.5, 49, 61));
  });

  it('includes the casing and is cut off at the floor', () => {
    // Door body with casing 4.5"..47.5" x 0"..83.5"; 3" more, but not below the floor.
    expect(clearanceHalo(door, inches(3), wall)).toEqual(r(1.5, 0, 49, 86.5));
  });

  it('is null for a fixture wholly off the wall', () => {
    const off = createCustomFixture('rect', r(200, 10, 6, 6), 'Off');
    expect(clearanceHalo(off, inches(3), wall)).toBeNull();
  });
});

describe('default placement', () => {
  it('puts the first door 4" in from the left corner, casing included', () => {
    const x = defaultOpeningX(wallWith(), DOOR_DEFAULTS.width, DOOR_DEFAULTS.casingWidth);
    expect(x).toBe(inches(7.5));
  });

  it('puts the next opening 4" past the casing of the one before', () => {
    // First door: casing 4"..47"; next casing starts at 51", so the opening at 54.5".
    const first = createDoor(inches(7.5), { id: 'a' });
    expect(defaultOpeningX(wallWith(first), inches(36), inches(3.5))).toBe(inches(54.5));
  });

  it('uses a gap before an existing opening when one is wide enough', () => {
    const far = createWindow(inches(100), { id: 'far' });
    expect(defaultOpeningX(wallWith(far), inches(36), inches(3.5))).toBe(inches(7.5));
    // Too tight before a window at 40": skip past it. Its casing ends at 79.5".
    const near = createWindow(inches(40), { id: 'near' });
    expect(defaultOpeningX(wallWith(near), inches(36), inches(3.5))).toBe(inches(87));
  });

  it('ignores small fixtures when placing an opening', () => {
    const low = createFixtureFromPreset('outlet', { x: inches(20), y: inches(14) });
    expect(defaultOpeningX(wallWith(low), inches(36), inches(3.5))).toBe(inches(7.5));
  });

  it('falls back to the right end of the wall when there is no gap left', () => {
    const doc = wallWith(
      createDoor(inches(7.5), { id: 'a' }),
      createDoor(inches(54.5), { id: 'b' }),
      createDoor(inches(101.5), { id: 'c' }),
    );
    // 144" wall, 43" outer width: the casing's right edge lands on the corner.
    expect(defaultOpeningX(doc, inches(36), inches(3.5))).toBe(inches(104.5));
  });

  it('puts a preset at its conventional height on the wall centerline', () => {
    expect(defaultPresetCenter(wallWith(), 'switch-single')).toEqual({ x: inches(72), y: inches(48) });
    expect(defaultPresetCenter(wallWith(), 'outlet')).toEqual({ x: inches(72), y: inches(14) });
    // Top edge 6" below a 96" ceiling, 5 1/2" across.
    expect(defaultPresetCenter(wallWith(), 'smoke-detector')).toEqual({ x: inches(72), y: inches(87.25) });
  });

  it('starts a vent just above the baseboard, or the floor without one', () => {
    expect(defaultPresetCenter(wallWith(), 'vent-supply')).toEqual({ x: inches(72), y: inches(5) });
    const doc = wallWith();
    doc.wall = { ...doc.wall, trim: { ...doc.wall.trim, baseboard: { height: inches(5), keepOut: true } } };
    expect(defaultPresetCenter(doc, 'vent-supply')).toEqual({ x: inches(72), y: inches(10) });
  });

  it('nudges right when the spot is taken, keeping 2" clear', () => {
    // A switch already at the center: its right edge is at 73 3/8"; the next starts 2" on.
    const second = defaultPresetCenter(wallWith(plate), 'switch-single');
    expect(second.y).toBe(inches(48));
    expect(second.x - 22).toBe(plate.rect.x + plate.rect.w + inches(2));
    // And again past both.
    const next = createFixtureFromPreset('switch-single', second);
    const third = defaultPresetCenter(wallWith(plate, next), 'switch-single');
    expect(third.x - 22).toBe(next.rect.x + next.rect.w + inches(2));
  });

  it('does not nudge for a fixture at another height', () => {
    expect(defaultPresetCenter(wallWith(plate), 'outlet').x).toBe(inches(72));
  });

  it('clears a door that covers the center', () => {
    const wide = createDoor(inches(54), { id: 'mid' });
    // Casing right edge at 93.5", plus 2".
    const c = defaultPresetCenter(wallWith(wide), 'switch-single');
    expect(c.x - 22).toBe(inches(95.5));
  });

  it('uses the starting spot after all when nudging would leave the wall', () => {
    const blocker = createCustomFixture('rect', r(60, 40, 84, 20), 'Panel');
    expect(defaultPresetCenter(wallWith(blocker), 'switch-single')).toEqual({ x: inches(72), y: inches(48) });
  });

  it('puts a custom fixture on the centerline', () => {
    expect(defaultCustomRect(wallWith())).toEqual(r(69, 55, 6, 6));
  });

  it('numbers repeated labels', () => {
    const doc = wallWith(door);
    expect(uniqueFixtureLabel(doc, 'Window')).toBe('Window');
    expect(uniqueFixtureLabel(doc, 'Door')).toBe('Door 2');
    expect(uniqueFixtureLabel(wallWith(door, createDoor(inches(60), { label: 'Door 2' })), 'Door')).toBe('Door 3');
  });

  it('creates each kind of wall feature at its default position', () => {
    const doc = wallWith(door);
    expect(createWallFeature(doc, 'door')).toMatchObject({ type: 'door', label: 'Door 2', x: inches(55) });
    expect(createWallFeature(doc, 'window')).toMatchObject({ type: 'window', label: 'Window', x: inches(55) });
    expect(createWallFeature(doc, 'thermostat')).toMatchObject({ type: 'fixture', preset: 'thermostat', label: 'Thermostat' });
    expect(createWallFeature(doc, 'custom-rect')).toMatchObject({ preset: 'custom', shape: 'rect', label: 'Custom rectangle' });
    expect(createWallFeature(doc, 'custom-circle')).toMatchObject({ preset: 'custom', shape: 'circle', label: 'Custom circle' });
  });
});

describe('folding doors', () => {
  const widths = (opening: ReturnType<typeof r>, style: Parameters<typeof doorPanels>[1]): number[] =>
    doorPanels(opening, style).panels.map((p) => p.w);

  it('leaves a hinged door as one leaf with its knob 3" in from the right, 36" up', () => {
    const opening = r(8, 0, 36, 80);
    expect(doorPanels(opening, 'hinged')).toEqual({
      panels: [opening],
      folds: [],
      meeting: null,
      pulls: [{ x: inches(41), y: inches(36) }],
    });
  });

  it('splits a folding door into two equal panels with one fold and a pull on the leading panel', () => {
    const { panels, folds, meeting, pulls } = doorPanels(r(10, 0, 30, 80), 'folding');
    expect(panels).toEqual([r(10, 0, 15, 80), r(25, 0, 15, 80)]);
    expect(folds).toEqual([inches(25)]);
    expect(meeting).toBeNull();
    // On the right-hand panel, 2" past the fold.
    expect(pulls).toEqual([{ x: inches(27), y: inches(36) }]);
  });

  it('splits double folding doors into four panels: folds at 1/4 and 3/4, meeting in the middle', () => {
    const { panels, folds, meeting, pulls } = doorPanels(r(10, 0, 60, 80), 'double-folding');
    expect(panels).toEqual([r(10, 0, 15, 80), r(25, 0, 15, 80), r(40, 0, 15, 80), r(55, 0, 15, 80)]);
    expect(folds).toEqual([inches(25), inches(55)]);
    expect(meeting).toBe(inches(40));
    // One on each inner panel, 2" either side of the meeting line.
    expect(pulls).toEqual([
      { x: inches(38), y: inches(36) },
      { x: inches(42), y: inches(36) },
    ]);
  });

  it('keeps panel widths whole, giving any odd sixteenths to the last panel', () => {
    // 483 sixteenths over 4 panels: 120 each, and the last takes the 3 left over.
    const odd = rect(100, 0, 483, 1280);
    expect(widths(odd, 'double-folding')).toEqual([120, 120, 120, 123]);
    expect(widths(odd, 'folding')).toEqual([241, 242]);
    for (const style of ['hinged', 'folding', 'double-folding'] as const) {
      for (let w = 1; w <= 200; w++) {
        const { panels, folds, meeting } = doorPanels(rect(7, 0, w, 1280), style);
        expect(panels.every((p) => Number.isInteger(p.w) && Number.isInteger(p.x))).toBe(true);
        expect(panels.reduce((sum, p) => sum + p.w, 0)).toBe(w);
        // Each panel starts where the one before ends, and every line is on a panel edge.
        panels.forEach((p, i) => expect(p.x).toBe(i === 0 ? 7 : (panels[i - 1]?.x ?? 0) + (panels[i - 1]?.w ?? 0)));
        const edges = panels.slice(1).map((p) => p.x);
        for (const x of [...folds, ...(meeting === null ? [] : [meeting])]) expect(edges).toContain(x);
      }
    }
  });

  it('keeps the pull inside a short or narrow door', () => {
    const { pulls } = doorPanels(rect(0, 0, 64, 320), 'folding');
    // Half way up a 20" door; a quarter of a 2" panel in from the fold.
    expect(pulls).toEqual([{ x: 40, y: 160 }]);
  });

  it('reads the panels of a door fixture from its opening and style', () => {
    expect(panelsOfDoor(door).panels).toEqual([r(8, 0, 36, 80)]);
    expect(panelsOfDoor(createDoor(inches(8), { style: 'folding' })).panels).toHaveLength(2);
    expect(panelsOfDoor(createDoor(inches(8), { style: 'double-folding' })).panels).toHaveLength(4);
  });

  it('places a folding door 4" past the casing of a door already on the wall', () => {
    // Door at 7 1/2": casing 4"..47". The next casing starts at 51", and a folding door's is 2 1/4" wide.
    const doc = wallWith(createDoor(inches(7.5), { id: 'a' }));
    const folding = createWallFeature(doc, 'folding-door');
    expect(folding).toMatchObject({
      type: 'door',
      style: 'folding',
      label: 'Folding door',
      x: inches(53.25),
      width: inches(30),
      height: inches(80),
      casingWidth: inches(2.25),
    });
    expect(fixtureRect(folding)).toEqual(r(51, 0, 34.5, 82.25));

    // Then double doors past that: casing from 89 1/2" to 154", which a 12' wall has no room for,
    // so they go hard against the right corner instead.
    doc.fixtures[folding.id as FixtureId] = folding;
    const pair = createWallFeature(doc, 'double-folding-door');
    expect(pair).toMatchObject({ style: 'double-folding', label: 'Folding doors', width: inches(60) });
    expect(fixtureRect(pair).x + fixtureRect(pair).w).toBe(inches(144));
  });

  it('puts the first folding door 4" from the corner, numbers repeats, and keeps a hinged door style-free', () => {
    const first = createWallFeature(wallWith(), 'double-folding-door');
    expect(first).toMatchObject({ x: inches(6.25), label: 'Folding doors' });
    expect(createWallFeature(wallWith(first), 'double-folding-door').label).toBe('Folding doors 2');
    const single = createWallFeature(wallWith(), 'folding-door');
    expect(createWallFeature(wallWith(single), 'folding-door').label).toBe('Folding door 2');
    expect(createWallFeature(wallWith(), 'door')).not.toHaveProperty('style');
  });

  it('keeps gallery pieces off a folding door exactly as off a hinged one', () => {
    const hinged = createDoor(inches(8), { id: 'd' });
    const hits = (f: Fixture, item: ReturnType<typeof r>) => {
      const doc = wallWith(f);
      return findCollisions([{ id: 'item', rect: item }], selectKeepOuts(doc), DEFAULT_CONSTRAINTS, wallBounds(doc.wall)).map(
        ({ severity, kind }) => ({ severity, kind }),
      );
    };
    for (const item of [r(49.5, 40, 7, 5), r(44, 40, 7, 5), r(60, 40, 7, 5)]) {
      expect(hits({ ...hinged, style: 'folding' }, item)).toEqual(hits(hinged, item));
      expect(hits({ ...hinged, style: 'double-folding' }, item)).toEqual(hits(hinged, item));
    }
    expect(hits({ ...hinged, style: 'folding' }, r(44, 40, 7, 5))).toEqual([{ severity: 'red', kind: 'fixture-overlap' }]);
  });
});

describe('a custom circle fixture', () => {
  it('collides by its bounding box, not its outline (A-23)', () => {
    const circle = createCustomFixture('circle', r(60, 50, 10, 10), 'Porthole');
    const doc = wallWith(circle);
    // A 1" square in the bounding box's corner: outside the circle itself, inside its box.
    const inCorner = { id: 'item', rect: r(60, 50, 1, 1) };
    const hits = findCollisions([inCorner], selectKeepOuts(doc), DEFAULT_CONSTRAINTS, wallBounds(doc.wall));
    expect(hits).toContainEqual(
      expect.objectContaining({ itemId: 'item', severity: 'red', kind: 'fixture-overlap', otherId: circle.id }),
    );
  });
});

describe('stairs', () => {
  it('has a body the width of the flight, and at least a tread when it has one step', () => {
    const flight = createStairs(inches(20), { steps: 4 });
    expect(fixtureBody(flight)).toMatchObject({ x: inches(20), y: 0, w: inches(30) });
    const one = createStairs(inches(20), { steps: 1 });
    expect(fixtureBody(one).w).toBe(inches(10));
  });

  it('moves along the wall only, and is not cleared by a halo', () => {
    const flight = createStairs(inches(20));
    expect(withOrigin(flight, { x: inches(30), y: inches(5) })).toEqual({ ...flight, x: inches(30) });
    expect(fixtureMovedBy(flight, { x: inches(4), y: inches(9) })).toEqual({ ...flight, x: inches(24) });
    expect(clearanceHalo(flight, inches(3), r(0, 0, 144, 96))).toBeNull();
  });

  it('moves its first riser by the move when it rises left, though its body starts a run further left', () => {
    const flight = createStairs(inches(100), { rises: 'left' });
    expect(fixtureOrigin(flight).x).toBe(inches(100 - 120));
    expect(fixtureMovedBy(flight, { x: inches(1), y: 0 })).toEqual({ ...flight, x: inches(101) });
    expect(withOrigin(flight, { x: inches(0), y: inches(0) })).toEqual({ ...flight, x: inches(120) });
  });

  it('is called Stairs, then Stairs 2 if one is somehow already there', () => {
    expect(createWallFeature(wallWith(), 'stairs')).toMatchObject({ type: 'stairs', label: 'Stairs', x: inches(48) });
    expect(createWallFeature(wallWith(createStairs(sx(0), { id: 's' })), 'stairs').label).toBe('Stairs 2');
  });
});
