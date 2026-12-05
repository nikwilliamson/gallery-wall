/**
 * Dining wall: a 16' wall with a wide window at each end and a sideboard between them. The
 * sideboard is a keep-clear area; the layout area hangs over it.
 */
import { inches, rect } from '@salon/geometry';
import type { EmptyDocOptions } from '../defaults';
import { createFixtureFromPreset, createWindow } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createDining(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 192" (16') wide and 96" (8') floor to ceiling.
    width: inches(192),
    height: inches(96),
    trim: {
      // A 5" baseboard, which counts as a keep-out.
      baseboard: { height: inches(5), keepOut: true },
      crown: null,
      // A chair rail whose top is 36" up and which is 3" thick.
      chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true },
    },
    fixtures: [
      // Two wide windows, 48" × 54" with 3 1/2" casing and the sill 36" up; the openings start 12" and 132" along.
      createWindow(inches(12), { label: 'Window left', width: inches(48), height: inches(54), sillHeight: inches(36), casingWidth: inches(3.5) }),
      createWindow(inches(132), { label: 'Window right', width: inches(48), height: inches(54), sillHeight: inches(36), casingWidth: inches(3.5) }),
      // An outlet behind the sideboard, centred 14" up and 72" along.
      createFixtureFromPreset('outlet', { x: inches(72), y: inches(14) }),
      // A two-gang switch plate, 4 9/16" × 4 1/2", centred 48" up, its left edge 185" along.
      createFixtureFromPreset('switch-double', { x: inches(187.25), y: inches(48) }),
    ],
    items: [],
    areas: [
      // A sideboard, 60" wide and 32" tall, centred between the windows.
      { kind: 'clear', name: 'Sideboard', rect: rect(inches(66), inches(0), inches(60), inches(32)) },
      // The stretch over it: the sideboard's width, 40" tall from 40" up.
      { kind: 'layout', name: 'Above the sideboard', rect: rect(inches(66), inches(40), inches(60), inches(40)) },
    ],
    look: roomLook('modern-farmhouse', 'symmetric', 'medium', 'balanced'),
  });
}
