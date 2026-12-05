import { fixtureRect, inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { formatShapeSize, formatDocLength } from './display';
import { newFixtureId } from './ids';
import {
  cornerForCenter,
  createCustomFixture,
  createDoor,
  createFixtureFromPreset,
  createStairs,
  createWindow,
  DOOR_DEFAULTS,
  DOOR_STYLE_DEFAULTS,
  DOOR_STYLE_NAMES,
  DOUBLE_FOLDING_DOOR_DEFAULTS,
  FIXTURE_PRESETS,
  FOLDING_DOOR_DEFAULTS,
  fixturePreset,
  isFixturePresetId,
  WALL_FEATURES,
  WINDOW_DEFAULTS,
  type FixturePresetId,
} from './presets';
import type { Sx } from './types';

const inch = (v: Sx): string => formatDocLength(v, 'imperial');

describe('fixture presets', () => {
  it('has the documented real-world sizes and mounting heights', () => {
    const table = FIXTURE_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      size: formatShapeSize(p.shape, p.width, p.height, 'imperial'),
      mount:
        p.mount === null
          ? 'no conventional height'
          : p.mount.from === 'floor'
            ? `center ${inch(p.mount.center)} above the floor`
            : `top ${inch(p.mount.top)} below the ceiling`,
      sixteenths: [p.width, p.height],
    }));
    expect(table).toMatchSnapshot();
  });

  it('keeps every size a positive whole number of sixteenths', () => {
    for (const p of FIXTURE_PRESETS) {
      expect(Number.isInteger(p.width) && p.width > 0, p.id).toBe(true);
      expect(Number.isInteger(p.height) && p.height > 0, p.id).toBe(true);
      if (p.shape === 'circle') expect(p.width, p.id).toBe(p.height);
    }
  });

  it('has unique ids', () => {
    const ids = FIXTURE_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(isFixturePresetId('outlet')).toBe(true);
    expect(isFixturePresetId('custom')).toBe(false);
  });

  it('looks a preset up by id and refuses an unknown one', () => {
    expect(fixturePreset('sconce').name).toBe('Sconce');
    expect(() => fixturePreset('toaster' as FixturePresetId)).toThrow(/Unknown fixture preset/);
  });

  it('has the standard door and window defaults', () => {
    expect({ door: DOOR_DEFAULTS, window: WINDOW_DEFAULTS }).toMatchSnapshot();
    expect(DOOR_DEFAULTS.casingWidth).toBe(56); // 3 1/2"
  });

  it('has the common bifold sizes for the folding door defaults', () => {
    expect({ folding: FOLDING_DOOR_DEFAULTS, doubleFolding: DOUBLE_FOLDING_DOOR_DEFAULTS }).toMatchSnapshot();
    // 30" x 80" and 60" x 80", both with 2 1/4" casing.
    expect(FOLDING_DOOR_DEFAULTS).toMatchObject({ width: 480, height: 1280, casingWidth: 36 });
    expect(DOUBLE_FOLDING_DOOR_DEFAULTS).toMatchObject({ width: 960, height: 1280, casingWidth: 36 });
    for (const d of Object.values(DOOR_STYLE_DEFAULTS)) {
      for (const size of [d.width, d.height, d.casingWidth]) expect(Number.isInteger(size) && size > 0, d.label).toBe(true);
    }
    expect(DOOR_STYLE_DEFAULTS.hinged).toBe(DOOR_DEFAULTS);
    expect(Object.values(DOOR_STYLE_NAMES).map((n) => n.kind)).toEqual(['Door', 'Folding door', 'Folding doors']);
  });

  it('lists the folding doors by name and size straight after the door', () => {
    expect(
      WALL_FEATURES.slice(0, 3).map((f) => `${f.name}: ${formatShapeSize(f.shape, f.width, f.height, 'imperial')}`),
    ).toEqual(['Door: 36" × 80"', 'Single folding door: 30" × 80"', 'Double folding doors: 60" × 80"']);
  });

  it('offers the three doors, window, every preset and the two custom shapes, in that order', () => {
    expect(WALL_FEATURES.map((f) => f.id)).toEqual([
      'door',
      'folding-door',
      'double-folding-door',
      'window',
      'stairs',
      ...FIXTURE_PRESETS.map((p) => p.id),
      'custom-rect',
      'custom-circle',
    ]);
  });

  it('gives the Stairs entry the width of the default flight, first riser to last', () => {
    const stairs = WALL_FEATURES.find((f) => f.id === 'stairs');
    expect(stairs?.width).toBe(fixtureRect(createStairs(inches(0))).w);
    expect(stairs?.width).toBe(inches(120));
  });
});

describe('fixture factories', () => {
  it('makes a door on the floor at x with the defaults', () => {
    const door = createDoor(inches(8));
    expect(door).toMatchObject({ type: 'door', label: 'Door', x: inches(8), width: inches(36), height: inches(80) });
    expect(door.id).not.toBe(createDoor(inches(8)).id);
    expect(createDoor(inches(8), { width: inches(30), label: 'Closet' })).toMatchObject({
      width: inches(30),
      label: 'Closet',
    });
  });

  it('makes a hinged door with no style field, and a folding door from its own defaults', () => {
    expect(createDoor(inches(8))).not.toHaveProperty('style');
    expect(createDoor(inches(8), { style: 'folding' })).toMatchObject({
      type: 'door',
      style: 'folding',
      label: 'Folding door',
      x: inches(8),
      width: inches(30),
      height: inches(80),
      casingWidth: inches(2.25),
    });
    expect(createDoor(inches(8), { style: 'double-folding', label: 'Hall closet' })).toMatchObject({
      style: 'double-folding',
      label: 'Hall closet',
      width: inches(60),
      casingWidth: inches(2.25),
    });
  });

  it('makes a window with a sill height', () => {
    expect(createWindow(inches(50))).toMatchObject({
      type: 'window',
      x: inches(50),
      sillHeight: inches(36),
      width: inches(36),
      height: inches(48),
      casingWidth: inches(3.5),
    });
  });

  it('centers a preset on the given point', () => {
    const outlet = createFixtureFromPreset('outlet', { x: inches(72), y: inches(14) });
    // 2 3/4" x 4 1/2" about (72", 14").
    expect(outlet).toMatchObject({ type: 'fixture', label: 'Outlet', preset: 'outlet', shape: 'rect' });
    expect(outlet.rect).toEqual(rect(inches(72) - 22, inches(14) - 36, 44, 72));
  });

  it('puts an odd-width preset one thirty-second left of true center', () => {
    const plate = createFixtureFromPreset('switch-double', { x: inches(72), y: inches(48) });
    expect(plate.rect.w).toBe(73);
    expect(plate.rect.x).toBe(inches(72) - 36);
    expect(cornerForCenter({ x: inches(10), y: inches(10) }, plate.rect.w, plate.rect.h)).toEqual({
      x: inches(10) - 36,
      y: inches(10) - 36,
    });
  });

  it('takes an id and a label', () => {
    const id = newFixtureId(() => 'f1');
    expect(createFixtureFromPreset('thermostat', { x: inches(0), y: inches(0) }, { id, label: 'Hall stat' })).toMatchObject({
      id: 'f1',
      label: 'Hall stat',
    });
  });

  it('makes a named custom rectangle, and a circle from the enclosing square', () => {
    const id = newFixtureId(() => 'c1');
    expect(createCustomFixture('rect', rect(10, 20, 30, 40), 'Intercom', id)).toEqual({
      type: 'fixture',
      id: 'c1',
      label: 'Intercom',
      preset: 'custom',
      shape: 'rect',
      rect: rect(10, 20, 30, 40),
    });
    const circle = createCustomFixture('circle', rect(10, 20, 30, 40), 'Porthole');
    expect(circle.shape).toBe('circle');
    expect(circle.rect).toEqual(rect(10, 20, 40, 40));
  });
});
