/**
 * Bedroom: a 12' wall with a bed against it and a narrow window either side. The headboard
 * is a keep-clear area; the layout area sits over the bed between the windows.
 */
import { inches, rect } from '@salon/geometry';
import type { EmptyDocOptions } from '../defaults';
import { createFixtureFromPreset, createWindow } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createBedroom(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 144" (12') wide and 96" (8') floor to ceiling.
    width: inches(144),
    height: inches(96),
    // A 5" baseboard, which counts as a keep-out.
    trim: { baseboard: { height: inches(5), keepOut: true }, crown: null, chairRail: null },
    fixtures: [
      // Two 24" × 48" windows with 3 1/2" casing and the sill 36" up; the left one's opening starts 8" along, the right one's 112".
      createWindow(inches(8), { label: 'Window left', width: inches(24), height: inches(48), sillHeight: inches(36), casingWidth: inches(3.5) }),
      createWindow(inches(112), { label: 'Window right', width: inches(24), height: inches(48), sillHeight: inches(36), casingWidth: inches(3.5) }),
      // A 12" × 6" supply vent under the left window, 6" up, 10" along.
      { ...createFixtureFromPreset('vent-supply', { x: inches(16), y: inches(9) }), label: 'Supply vent' },
      // Bedside outlets, centred 14" up: one 37 1/2" along, one 106 1/2".
      createFixtureFromPreset('outlet', { x: inches(37.5), y: inches(14) }, { label: 'Outlet left' }),
      createFixtureFromPreset('outlet', { x: inches(106.5), y: inches(14) }, { label: 'Outlet right' }),
    ],
    items: [],
    areas: [
      // A queen bed's headboard, 64" wide and 54" to its top, centred on the wall.
      { kind: 'clear', name: 'Headboard', rect: rect(inches(40), inches(0), inches(64), inches(54)) },
      // The stretch over the bed: 72" wide, from 6" over the headboard up to 12" under the ceiling.
      { kind: 'layout', name: 'Above the bed', rect: rect(inches(36), inches(60), inches(72), inches(24)) },
    ],
    look: roomLook('japandi', 'grid', 'medium', 'airy'),
  });
}
