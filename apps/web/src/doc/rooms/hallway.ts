/**
 * Hallway: 20' long with three doors along it, two passage doors and a folding closet door,
 * and a long clear stretch of wall between the first two. Its look is a row.
 */
import { inches, rect } from '@salon/geometry';
import type { EmptyDocOptions } from '../defaults';
import { createCustomFixture, createDoor, createFixtureFromPreset } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createHallway(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 240" (20') wide and 96" (8') floor to ceiling.
    width: inches(240),
    height: inches(96),
    // A 4" baseboard, which counts as a keep-out.
    trim: { baseboard: { height: inches(4), keepOut: true }, crown: null, chairRail: null },
    fixtures: [
      // Two 36" × 80" passage doors with 3 1/2" casing; the openings start 24" and 148" along.
      createDoor(inches(24), { label: 'Door left', width: inches(36), height: inches(80), casingWidth: inches(3.5) }),
      createDoor(inches(148), { label: 'Door right', width: inches(36), height: inches(80), casingWidth: inches(3.5) }),
      // A 30" × 80" folding closet door with 2 1/4" casing, its opening 204" along.
      createDoor(inches(204), { label: 'Closet door', width: inches(30), height: inches(80), casingWidth: inches(2.25), style: 'folding' }),
      // A 12" × 16" fuse box in the left end, its left edge 4" along and bottom edge 48" up.
      createCustomFixture('rect', rect(inches(4), inches(48), inches(12), inches(16)), 'Fuse box'),
      // An outlet centred 14" up and 68" along, past the first door.
      createFixtureFromPreset('outlet', { x: inches(68), y: inches(14) }),
      // A doorbell chime, 8" × 5 1/2", centred 80" up and 104" along.
      createFixtureFromPreset('doorbell-chime', { x: inches(104), y: inches(80) }),
      // A smoke detector, 5 1/2" across, its top 6" under the ceiling, 120" along.
      createFixtureFromPreset('smoke-detector', { x: inches(120), y: inches(87.25) }),
      // A one-gang switch between the second door and the closet, centred 48" up and 193 1/2" along.
      createFixtureFromPreset('switch-single', { x: inches(193.5), y: inches(48) }),
    ],
    items: [],
    areas: [
      // The wall between the two doors: 72" long and 36" tall, from 36" up.
      { kind: 'layout', name: 'Between the doors', rect: rect(inches(68), inches(36), inches(72), inches(36)) },
    ],
    look: roomLook('minimal', 'row', 'smaller', 'packed'),
  });
}
