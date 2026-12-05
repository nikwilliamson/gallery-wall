/**
 * The eight prebuilt rooms onboarding offers to start from, in the order it shows them. Each
 * is a pure function returning a fresh wall document with its wall, trim, constraints,
 * features, areas and Look, and no gallery pieces to hang. Also what tests build from.
 */
import type { EmptyDocOptions } from '../defaults';
import type { WallDoc } from '../types';
import { createAboveSofa } from './aboveSofa';
import { createBedroom } from './bedroom';
import { createDining } from './dining';
import { createEntry } from './entry';
import { createHallway } from './hallway';
import { createLivingRoom } from './livingRoom';
import { createOffice } from './office';
import { createStairWall } from './stairWall';

export { createAboveSofa, createBedroom, createDining, createEntry, createHallway, createLivingRoom, createOffice, createStairWall };

export type RoomId = 'living-room' | 'above-sofa' | 'bedroom' | 'stair-wall' | 'hallway' | 'dining' | 'office' | 'entry';

export interface PrebuiltRoom {
  readonly id: RoomId;
  /** Sentence case, as the picker shows it. */
  readonly name: string;
  /** One line saying what is on the wall. */
  readonly blurb: string;
  /**
   * A new document each call, with ids and timestamps of its own. `opts` gives the id, name,
   * timestamp, display unit and `setup` (`pending` unless said, as for `createEmptyDoc`); the
   * size is the room's own.
   */
  create(opts?: Omit<EmptyDocOptions, 'width' | 'height'>): WallDoc;
}

export const PREBUILT_ROOMS: readonly PrebuiltRoom[] = [
  { id: 'living-room', name: 'Living room', blurb: 'A long wall with two doors and a TV.', create: createLivingRoom },
  { id: 'above-sofa', name: 'Above the sofa', blurb: 'A sofa between two sconces.', create: createAboveSofa },
  { id: 'bedroom', name: 'Bedroom', blurb: 'Above the bed, between two windows.', create: createBedroom },
  { id: 'stair-wall', name: 'Stair wall', blurb: 'A flight of stairs and the wall above it.', create: createStairWall },
  { id: 'hallway', name: 'Hallway', blurb: 'Three doors along one wall.', create: createHallway },
  { id: 'dining', name: 'Dining wall', blurb: 'Two wide windows and a sideboard.', create: createDining },
  { id: 'office', name: 'Office', blurb: 'A desk, a monitor and two shelves.', create: createOffice },
  { id: 'entry', name: 'Entry', blurb: 'A console, a closet door and the front door.', create: createEntry },
];

/** The room with this id. */
export function prebuiltRoom(id: RoomId): PrebuiltRoom {
  const found = PREBUILT_ROOMS.find((room) => room.id === id);
  // Unreachable through the types; guards a stale id from outside.
  if (found === undefined) throw new RangeError(`Unknown room "${String(id)}"`);
  return found;
}
