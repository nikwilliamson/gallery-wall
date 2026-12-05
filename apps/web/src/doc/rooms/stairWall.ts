/**
 * Stair wall: the tall wall beside a staircase, with the flight drawn on it. The stairs are the
 * real stairs fixture, so the keep-out above the flight and a climbing arrangement both work.
 */
import { inches } from '@salon/geometry';
import type { EmptyDocOptions } from '../defaults';
import { createFixtureFromPreset, createStairs } from '../presets';
import type { WallDoc } from '../types';
import { assembleRoom, roomLook } from './shared';

export function createStairWall(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  return assembleRoom(opts, {
    // 168" (14') wide and 156" (13') floor to ceiling: a stairwell, high enough for the flight and a band above it.
    width: inches(168),
    height: inches(156),
    // A 5" baseboard, which counts as a keep-out.
    trim: { baseboard: { height: inches(5), keepOut: true }, crown: null, chairRail: null },
    fixtures: [
      // 13 risers of 7 1/2" and treads of 10" (a 120" run, 97 1/2" up), rising to the right, the first riser 24" along.
      // The skirt stands 9 1/4" over the nosing line and the 34" rail is kept clear.
      createStairs(inches(24), {
        label: 'Stairs',
        rises: 'right',
        baseHeight: inches(0),
        riserHeight: inches(7.5),
        treadDepth: inches(10),
        nosing: inches(1),
        steps: 13,
        landings: [],
        skirt: { height: inches(9.25) },
        rail: { height: inches(34) },
      }),
      // A one-gang switch at the foot of the stairs, centred 48" up and 10" along.
      createFixtureFromPreset('switch-single', { x: inches(10), y: inches(48) }),
      // A smoke detector, 5 1/2" across, its top 6" under the ceiling, 84" along.
      createFixtureFromPreset('smoke-detector', { x: inches(84), y: inches(147.25) }),
    ],
    items: [],
    areas: [],
    look: roomLook('eclectic-salon', 'organic', 'medium', 'balanced'),
  });
}
