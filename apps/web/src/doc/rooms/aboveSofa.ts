/**
 * Above the sofa: a 10' wall with a sofa below and one clear stretch over it. The sofa is a
 * keep-clear area, since the doc has no furniture; the layout area sits over it.
 */
import { inches, rect } from '@salon/geometry';
import type { EmptyDocOptions } from '../defaults';
import { createFixtureFromPreset } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createAboveSofa(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 120" (10') wide and 96" (8') floor to ceiling.
    width: inches(120),
    height: inches(96),
    // A 5" baseboard, which counts as a keep-out.
    trim: { baseboard: { height: inches(5), keepOut: true }, crown: null, chairRail: null },
    fixtures: [
      // Two sconces, 5" × 12", either side of the sofa and centred 66" up: left of the left one at 6 1/2", right at 108 1/2".
      createFixtureFromPreset('sconce', { x: inches(9), y: inches(66) }, { label: 'Sconce left' }),
      createFixtureFromPreset('sconce', { x: inches(111), y: inches(66) }, { label: 'Sconce right' }),
      // An outlet beside the sofa, centred 14" up, 110" along.
      createFixtureFromPreset('outlet', { x: inches(110), y: inches(14) }),
    ],
    items: [],
    areas: [
      // A three-seater sofa, 84" wide and 34" to the top of its back, centred on the wall.
      { kind: 'clear', name: 'Sofa', rect: rect(inches(18), inches(0), inches(84), inches(34)) },
      // The stretch over it: the sofa's width, 8" above its back, 40" tall, ending 14" under the ceiling.
      { kind: 'layout', name: 'Above the sofa', rect: rect(inches(18), inches(42), inches(84), inches(40)) },
    ],
    look: roomLook('mid-century-modern', 'mixed', 'larger', 'balanced'),
  });
}
