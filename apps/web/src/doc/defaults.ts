import { DEFAULT_CONSTRAINTS, inches, sx } from '@salon/geometry';
import { DEFAULT_LOOK } from './look';
import { newDocId, newItemId } from './ids';
import { defaultCornerRadius } from './objects';
import { defaultBrackets } from './shelves';
import { DEFAULT_TV_BEZEL, diagonalFromOuter } from './tv';
import type {
  CanvasItem,
  DocId,
  FrameItem,
  HangGuideSettings,
  ItemBase,
  LayoutZone,
  MirrorItem,
  ObjectItem,
  Rect,
  ShelfItem,
  Sx,
  TvItem,
  UnitSystem,
  WallDoc,
} from './types';

export const DEFAULT_WALL_WIDTH: Sx = inches(144);
export const DEFAULT_WALL_HEIGHT: Sx = inches(96);
export const DEFAULT_WALL_COLOR = '#f4f1ea';
export const DEFAULT_DOC_NAME = 'Untitled wall';

export const DEFAULT_ZONE: LayoutZone = {
  source: 'auto',
  rect: null,
  lastMode: null,
  seed: 1,
  gridGap: null,
};

export const DEFAULT_HANG_GUIDE: HangGuideSettings = {
  reference: 'auto',
  overrides: {},
  precision: 8,
};

export interface EmptyDocOptions {
  id?: DocId;
  name?: string;
  /** ISO timestamp used for both `createdAt` and `updatedAt`. Defaults to the current time. */
  now?: string;
  width?: Sx;
  height?: Sx;
  displayUnit?: UnitSystem;
  /** Whether the wall is still to be set up (`WallDoc.setup`). Defaults to `pending`: a new wall opens in onboarding. */
  setup?: WallDoc['setup'];
}

/** A bare 12' x 8' wall with no trim, fixtures or items. */
export function createEmptyDoc(opts: EmptyDocOptions = {}): WallDoc {
  const now = opts.now ?? new Date().toISOString();
  const height = opts.height ?? DEFAULT_WALL_HEIGHT;
  return {
    schemaVersion: 10,
    setup: opts.setup ?? 'pending',
    look: { ...DEFAULT_LOOK },
    id: opts.id ?? newDocId(),
    name: opts.name ?? DEFAULT_DOC_NAME,
    createdAt: now,
    updatedAt: now,
    displayUnit: opts.displayUnit ?? 'imperial',
    wall: {
      width: opts.width ?? DEFAULT_WALL_WIDTH,
      heightLeft: height,
      heightRight: height,
      color: DEFAULT_WALL_COLOR,
      trim: { baseboard: null, crown: null, chairRail: null },
    },
    constraints: { ...DEFAULT_CONSTRAINTS },
    fixtures: {},
    items: {},
    itemOrder: [],
    unplaced: {},
    unplacedOrder: [],
    groups: {},
    areas: {},
    areaOrder: [],
    zone: { ...DEFAULT_ZONE },
    hangGuide: { ...DEFAULT_HANG_GUIDE, overrides: {} },
  };
}

/** Everything a factory caller may override: any field of the item except `type` and `rect`. */
export type ItemOverrides<T extends ItemBase> = Partial<Omit<T, 'type' | 'rect'>>;

function itemBase(rect: Rect, depth: Sx | null): ItemBase {
  return {
    id: newItemId(),
    rect: { ...rect },
    rotation: 0,
    locked: false,
    mountFixed: false,
    groupId: null,
    parentId: null,
    label: '',
    depth,
    hangPoints: [],
  };
}

export function createFrame(rect: Rect, overrides: ItemOverrides<FrameItem> = {}): FrameItem {
  return {
    ...itemBase(rect, inches(1)),
    type: 'frame',
    frameWidth: inches(1),
    frameColor: 'black',
    mat: null,
    sizePreset: null,
    ...overrides,
  };
}

export function createCanvas(rect: Rect, overrides: ItemOverrides<CanvasItem> = {}): CanvasItem {
  return {
    ...itemBase(rect, inches(1.5)),
    type: 'canvas',
    floater: null,
    ...overrides,
  };
}

export function createMirror(rect: Rect, overrides: ItemOverrides<MirrorItem> = {}): MirrorItem {
  return {
    ...itemBase(rect, inches(1)),
    type: 'mirror',
    shape: 'rect',
    frameWidth: inches(1),
    frameColor: 'black',
    ...overrides,
  };
}

/** A TV with this outline; its diagonal is read off the screen the bezel leaves, unless given. */
export function createTv(rect: Rect, overrides: ItemOverrides<TvItem> = {}): TvItem {
  const bezel = overrides.bezel ?? DEFAULT_TV_BEZEL;
  return {
    ...itemBase(rect, inches(2)),
    type: 'tv',
    diagonalInches: diagonalFromOuter(rect.w, rect.h, bezel),
    bezel,
    mount: 'flat',
    utility: null,
    ...overrides,
  };
}

/** How far a new shelf stands out from the wall: 5 1/2". */
export const DEFAULT_SHELF_DEPTH: Sx = sx(88);
/** A new shelf's board: 3/4" thick. The rect's height is the thickness. */
export const DEFAULT_SHELF_THICKNESS: Sx = sx(12);
/** The gap a new shelf keeps between the pieces on it: 2". */
export const DEFAULT_SHELF_GAP: Sx = inches(2);

/**
 * A shelf: `rect.w` is its length and `rect.h` its thickness. It starts empty, with its
 * brackets where `defaultBrackets` puts them. Those are stored in `hangPoints`, the one
 * use of that field in v1 (`doc/shelves.ts`).
 */
export function createShelf(rect: Rect, overrides: ItemOverrides<ShelfItem> = {}): ShelfItem {
  return {
    ...itemBase(rect, DEFAULT_SHELF_DEPTH),
    type: 'shelf',
    childIds: [],
    childGap: DEFAULT_SHELF_GAP,
    hangPoints: defaultBrackets(rect.w, rect.h),
    ...overrides,
  };
}

export function createObject(rect: Rect, overrides: ItemOverrides<ObjectItem> = {}): ObjectItem {
  const shape = overrides.shape ?? 'rect';
  return {
    ...itemBase(rect, null),
    type: 'object',
    shape,
    cornerRadius: shape === 'roundedRect' ? defaultCornerRadius(rect) : null,
    points: null,
    catalogRef: null,
    colorFamily: null,
    ...overrides,
  };
}

/** What each piece of trim starts as when it is switched on. Trim is keep-out by default (WALL-3). */
export const DEFAULT_TRIM = {
  baseboard: { height: inches(4), keepOut: true },
  crown: { depth: inches(3), keepOut: true },
  chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true },
} as const satisfies { [K in keyof WallDoc['wall']['trim']]: NonNullable<WallDoc['wall']['trim'][K]> };
