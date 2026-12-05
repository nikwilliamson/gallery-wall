/**
 * Office: a 12' wall with a desk under a monitor and a shelf each side. The monitor and
 * shelves are placed and locked; the desk is a keep-clear area.
 */
import { inches, rect } from '@salon/geometry';
import { createShelf, createTv, type EmptyDocOptions } from '../defaults';
import { createFixtureFromPreset } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createOffice(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 144" (12') wide and 96" (8') floor to ceiling.
    width: inches(144),
    height: inches(96),
    // A 5" baseboard, which counts as a keep-out.
    trim: { baseboard: { height: inches(5), keepOut: true }, crown: null, chairRail: null },
    fixtures: [
      // Two outlets beside the desk, centred 14" up: one 20" along, one 124".
      createFixtureFromPreset('outlet', { x: inches(20), y: inches(14) }, { label: 'Outlet left' }),
      createFixtureFromPreset('outlet', { x: inches(124), y: inches(14) }, { label: 'Outlet right' }),
      // A one-gang switch by the right shelf, centred 48" up and 138" along.
      createFixtureFromPreset('switch-single', { x: inches(138), y: inches(48) }),
    ],
    items: [
      // A monitor, 24" × 14" with a 1/2" bezel, flat on the wall: left edge 60", bottom edge 38" up.
      createTv(rect(inches(60), inches(38), inches(24), inches(14)), { label: 'Monitor', bezel: inches(0.5), mount: 'flat', locked: true }),
      // Two floating shelves, 36" long and 3/4" thick, 60" up: the left one's left edge 12" along, the right one's 96".
      createShelf(rect(inches(12), inches(60), inches(36), inches(0.75)), { label: 'Shelf left', locked: true }),
      createShelf(rect(inches(96), inches(60), inches(36), inches(0.75)), { label: 'Shelf right', locked: true }),
    ],
    areas: [
      // A desk, 72" wide and 30" tall, centred on the wall.
      { kind: 'clear', name: 'Desk', rect: rect(inches(36), inches(0), inches(72), inches(30)) },
      // The stretch over the monitor, between the shelves: 40" wide, 24" tall from 58" up.
      { kind: 'layout', name: 'Above the monitor', rect: rect(inches(52), inches(58), inches(40), inches(24)) },
    ],
    look: roomLook('minimal', 'grid', 'medium', 'balanced'),
  });
}
