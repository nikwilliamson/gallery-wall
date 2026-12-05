/**
 * The living room, the first of the prebuilt rooms: a real 23' 4" wall with two doors, a switch, a
 * thermostat, a return vent and a mounted TV, so the wall looks like a wall, with things on
 * it to plan around. Every value is written out here, in
 * sixteenths of an inch; nothing is loaded at run time. Each call makes a new document with
 * ids and timestamps of its own.
 *
 * `createEmptyDoc` (`defaults.ts`) is the blank 12' × 8' wall a brand-new wall starts as, for
 * "Create your room" and for tests.
 *
 * The room ships with its suggested layout areas (`suggestAreas`) as real areas: "Between
 * the doors" and "Right of the door", the two stretches of wall that are good for a
 * cluster of frames. The TV does not split the second one; the arrangement goes round it.
 */
import { DEFAULT_CONSTRAINTS, rect, sx } from '@salon/geometry';
import { createEmptyDoc, createTv, DEFAULT_WALL_COLOR, type EmptyDocOptions } from '../defaults';
import { createArea, withArea } from '../areas';
import { newFixtureId } from '../ids';
import { suggestAreas } from '../suggestAreas';
import type { Fixture, Sx, WallDoc } from '../types';
import { roomLook } from './shared';

/** 280" (23' 4") wide. */
export const DEFAULT_ROOM_WIDTH: Sx = sx(4480);
/** 99" (8' 3") floor to ceiling. */
export const DEFAULT_ROOM_HEIGHT: Sx = sx(1584);
/** A 6" baseboard, which counts as a keep-out. */
export const DEFAULT_ROOM_BASEBOARD: Sx = sx(96);

/** The room's wall features, left out their ids: each call of `createLivingRoom` gives them new ones. */
function roomFixtures(): Fixture[] {
  return [
    // A 32" × 80" passage door with 2" casing; the opening's left edge is 145 1/2" along.
    { type: 'door', id: newFixtureId(), label: 'Door', x: sx(2328), width: sx(512), height: sx(1280), casingWidth: sx(32) },
    // A one-gang switch plate, 2 3/4" × 4 1/2": left edge 115 1/2", bottom edge 48 1/8" up.
    { type: 'fixture', id: newFixtureId(), label: 'Single switch', preset: 'switch-single', shape: 'rect', rect: rect(1848, 770, 44, 72) },
    // A 3 3/8" square thermostat: left edge 135 1/8", bottom edge 56" up.
    { type: 'fixture', id: newFixtureId(), label: 'Thermostat', preset: 'thermostat', shape: 'rect', rect: rect(2162, 896, 54, 54) },
    // Double folding closet doors, 48" × 80" with 2" casing; the opening's left edge is 20 3/4" along.
    { type: 'door', id: newFixtureId(), label: 'Folding doors', x: sx(332), width: sx(768), height: sx(1280), casingWidth: sx(32), style: 'double-folding' },
    // A 20" × 20" return vent: left edge 98", bottom edge 6 1/4" up, just over the baseboard.
    { type: 'fixture', id: newFixtureId(), label: 'Return vent', preset: 'vent-return', shape: 'rect', rect: rect(1568, 100, 320, 320) },
  ];
}

/**
 * A new wall document holding the default room: the wall, its trim and spacing, the five
 * wall features, and the TV as the only gallery piece, locked where it hangs. No frames.
 * Its two suggested layout areas are in `areas`.
 * `opts` gives the id, name, timestamp, display unit and `setup` (`pending` unless said), as
 * for `createEmptyDoc`; the size is the room's own.
 */
export function createLivingRoom(opts: Omit<EmptyDocOptions, 'width' | 'height'> = {}): WallDoc {
  const doc = createEmptyDoc({ ...opts, width: DEFAULT_ROOM_WIDTH, height: DEFAULT_ROOM_HEIGHT });
  // A 54.7" TV, 48 5/8" × 27 7/8" with a 1/2" bezel, flat on the wall: left edge 183 1/2", bottom edge 28 7/8" up.
  const tv = createTv(rect(2936, 462, 778, 446), { label: 'TV 1', diagonalInches: 54.7, bezel: sx(8), mount: 'flat', depth: sx(32), locked: true });
  const fixtures = roomFixtures();
  const room: WallDoc = {
    ...doc,
    wall: {
      ...doc.wall,
      color: DEFAULT_WALL_COLOR,
      trim: { baseboard: { height: DEFAULT_ROOM_BASEBOARD, keepOut: true }, crown: null, chairRail: null },
    },
    constraints: { ...DEFAULT_CONSTRAINTS },
    fixtures: Object.fromEntries(fixtures.map((f) => [f.id, f])),
    items: { [tv.id]: tv },
    itemOrder: [tv.id],
    // A salon-style hang, middling pieces, a 4" gap.
    look: roomLook('eclectic-salon', 'organic', 'medium', 'balanced'),
  };
  // The suggestions are worked out from the room as it now stands: its openings and margins.
  return suggestAreas(room).reduce((next, { rect: area, name }) => withArea(next, createArea(next, 'layout', area, name)), room);
}

