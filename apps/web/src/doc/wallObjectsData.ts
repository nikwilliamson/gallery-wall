/**
 * The wall-objects inventory, built into a catalogue. The only module that imports the JSON;
 * nothing imports this statically (bar its own test), `loadWallObjects` fetches it on first
 * use so the list stays out of the main bundle.
 */
import json from '../../../../items/wall-objects.json';
import type { WallObjectInventory } from '../../../../items/types';
import { buildWallObjects, type WallObjectCatalog } from './wallObjects';

export const WALL_OBJECTS: WallObjectCatalog = buildWallObjects(json as unknown as WallObjectInventory);
