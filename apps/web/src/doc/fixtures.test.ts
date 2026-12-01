import { DEFAULT_CONSTRAINTS, findCollisions, inches, rect, wallBounds } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import {
  clearanceHalo,
  createWallFeature,
  defaultCustomRect,
  defaultOpeningX,
  defaultPresetCenter,
  fixtureBody,
  fixtureCenter,
  fixtureList,
  fixtureOrigin,
  resizedAboutCenter,
  snapToQuantum,
  uniqueFixtureLabel,
  withOrigin,
} from './fixtures';
import { createCustomFixture, createDoor, createFixtureFromPreset, createWindow, DOOR_DEFAULTS } from './presets';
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
    expect(defaultCustomRect(wallWith())).toEqual(r(69, 54, 6, 6));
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
