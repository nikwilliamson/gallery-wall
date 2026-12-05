/**
 * The wall-objects catalogue (mirrors, plates, baskets, lighting, textiles …) as library
 * pieces. Pure: it imports only types from `items/types.ts` and never the JSON. The list is
 * fetched as its own chunk by `loadWallObjects` (`wallObjectsData.ts`, the only importer of
 * the JSON), so it stays out of the main bundle.
 */
import { inches, rect, sx } from '@salon/geometry';
import type { ColorFamily, WallObject, WallObjectCategory, WallObjectInventory, WallObjectPlacement } from '../../../../items/types';
import type { LookId } from '../onboarding/looks';
import { loadOnce } from './catalog';
import { createObject } from './defaults';
import { nextNamedLabel } from './items';
import type { UnitPoint } from './objects';
import type { ObjectItem, Pt, Sx, WallDoc } from './types';

export interface WallObjectEntry {
  readonly id: string;
  readonly name: string;
  readonly category: WallObjectCategory;
  /** The doc shape the piece is drawn as. */
  readonly shape: ObjectItem['shape'];
  /** Polygon points (a triangle), else null. */
  readonly points: readonly UnitPoint[] | null;
  readonly w: Sx;
  readonly h: Sx;
  readonly depth: Sx | null;
  readonly coreRatio: number | null;
  readonly placement: WallObjectPlacement;
  /** Main colour first. */
  readonly families: readonly ColorFamily[];
  readonly signature: readonly LookId[];
  readonly worksWith: readonly LookId[];
  /** The row as listed (power, pair, attachesTo, notes …). */
  readonly row: WallObject;
}

export interface WallObjectCatalog {
  readonly entries: readonly WallObjectEntry[];
  readonly byId: ReadonlyMap<string, WallObjectEntry>;
  readonly categories: readonly WallObjectCategory[];
}

export const WALL_OBJECT_CATEGORY_NAMES: Readonly<Record<WallObjectCategory, string>> = {
  mirror: 'Mirrors',
  plate: 'Plates',
  basket: 'Baskets',
  'wall-sculpture': 'Wall sculpture',
  lighting: 'Lighting',
  clock: 'Clocks',
  textile: 'Textiles',
  plant: 'Plants',
  sign: 'Signs',
  'found-object': 'Found objects',
  'surface-object': 'Shelf objects',
};

/** The singular word for a piece of each category: the inspector's type tag and the catalogue line. */
export const WALL_OBJECT_CATEGORY_NOUN: Readonly<Record<WallObjectCategory, string>> = {
  mirror: 'Mirror',
  plate: 'Plate',
  basket: 'Basket',
  'wall-sculpture': 'Wall sculpture',
  lighting: 'Light',
  clock: 'Clock',
  textile: 'Textile',
  plant: 'Plant',
  sign: 'Sign',
  'found-object': 'Found object',
  'surface-object': 'Shelf object',
};

function entryOf(row: WallObject): WallObjectEntry {
  const { w, h, d } = row.sizeInches;
  let shape: ObjectItem['shape'];
  let points: readonly UnitPoint[] | null = null;
  switch (row.shape) {
    case 'circle':
      shape = w === h ? 'circle' : 'ellipse';
      break;
    case 'triangle':
      shape = 'polygon';
      points = w > h ? [[0, 1], [1, 0.5], [0, 0]] : [[0.5, 1], [1, 0], [0, 0]];
      break;
    default:
      shape = row.shape;
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    shape,
    points,
    w: inches(w),
    h: inches(h),
    depth: sx(Math.max(1, Math.round(d * 16))),
    coreRatio: row.innerDiameterInches === undefined ? null : row.innerDiameterInches / w,
    placement: row.placement,
    families: row.colorFamilies,
    signature: row.signature,
    worksWith: row.worksWith,
    row,
  };
}

/** The inventory as entries, in the file's order. */
export function buildWallObjects(inventory: WallObjectInventory): WallObjectCatalog {
  const entries = inventory.items.map(entryOf);
  return { entries, byId: new Map(entries.map((e) => [e.id, e])), categories: inventory.categories };
}

/** The catalogue, fetched as its own chunk on first use and the same object after that. */
export const loadWallObjects: () => Promise<WallObjectCatalog> = loadOnce(() => import('./wallObjectsData').then((m) => m.WALL_OBJECTS));

/** A new object item for a catalogue piece with its left/bottom corner at `corner`. */
export function wallObjectItem(doc: WallDoc, entry: WallObjectEntry, corner: Pt): ObjectItem {
  return createObject(rect(corner.x, corner.y, entry.w, entry.h), {
    label: nextNamedLabel(doc, entry.name),
    shape: entry.shape,
    points: entry.points === null ? null : entry.points.map((p): UnitPoint => [p[0], p[1]]),
    depth: entry.depth,
    catalogRef: { id: entry.id, category: entry.category, name: entry.name, coreRatio: entry.coreRatio },
    colorFamily: entry.families[0] ?? null,
  });
}

/** 0 when the piece defines the look (or no look is chosen), 1 when it suits it, 2 otherwise: the contract of `lookTier` in `fillMatch.ts`. */
export function wallObjectLookTier(entry: Pick<WallObjectEntry, 'signature' | 'worksWith'>, look: LookId | null): 0 | 1 | 2 {
  if (look === null || entry.signature.includes(look)) return 0;
  return entry.worksWith.includes(look) ? 1 : 2;
}

export interface WallObjectFilter {
  readonly category: WallObjectCategory | 'all';
  readonly query: string;
}

/** Entries in the category whose name or category name holds every word of the query; catalogue order kept. */
export function filterWallObjects(catalog: WallObjectCatalog, filter: WallObjectFilter): WallObjectEntry[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter((w) => w !== '');
  return catalog.entries.filter((entry) => {
    if (filter.category !== 'all' && entry.category !== filter.category) return false;
    const hay = `${entry.name} ${WALL_OBJECT_CATEGORY_NAMES[entry.category]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
