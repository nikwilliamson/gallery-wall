/**
 * Entry: a 14' wall by the front door, with a console under a clear stretch, a closet door,
 * and room kept clear where the front door opens.
 */
import { inches, rect } from '@salon/geometry';
import type { EmptyDocOptions } from '../defaults';
import { createCustomFixture, createDoor, createFixtureFromPreset } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createEntry(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 168" (14') wide and 96" (8') floor to ceiling.
    width: inches(168),
    height: inches(96),
    // A 5" baseboard, which counts as a keep-out.
    trim: { baseboard: { height: inches(5), keepOut: true }, crown: null, chairRail: null },
    fixtures: [
      // A 36" × 80" front door with 3 1/2" casing, its opening 8" along.
      createDoor(inches(8), { label: 'Front door', width: inches(36), height: inches(80), casingWidth: inches(3.5) }),
      // A 30" × 80" folding closet door with 2 1/4" casing, its opening 128" along.
      createDoor(inches(128), { label: 'Closet door', width: inches(30), height: inches(80), casingWidth: inches(2.25), style: 'folding' }),
      // A one-gang switch by the front door, centred 48" up and 71 1/2" along.
      createFixtureFromPreset('switch-single', { x: inches(71.5), y: inches(48) }),
      // A 4" round intercom, its left edge 162" along and bottom edge 54" up.
      createCustomFixture('circle', rect(inches(162), inches(54), inches(4), inches(4)), 'Intercom'),
    ],
    items: [],
    areas: [
      // Where the front door opens against the wall: 20" wide and 84" tall, next to its casing.
      { kind: 'clear', name: 'Door swing', rect: rect(inches(48), inches(0), inches(20), inches(84)) },
      // A console, 40" wide and 32" tall, between the door and the closet.
      { kind: 'clear', name: 'Console', rect: rect(inches(76), inches(0), inches(40), inches(32)) },
      // The stretch over the console: its width, 40" tall from 40" up.
      { kind: 'layout', name: 'Above the console', rect: rect(inches(76), inches(40), inches(40), inches(40)) },
    ],
    look: roomLook('traditional-grandmillennial', 'symmetric', 'medium', 'balanced'),
  });
}
