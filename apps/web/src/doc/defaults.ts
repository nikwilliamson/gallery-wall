import { DEFAULT_CONSTRAINTS, inches, inchesRounded, SX_PER_INCH, sx } from '@salon/geometry';
import { newDocId, newItemId } from './ids';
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
}

/** A bare 12' x 8' wall with no trim, fixtures or items. */
export function createEmptyDoc(opts: EmptyDocOptions = {}): WallDoc {
  const now = opts.now ?? new Date().toISOString();
  const height = opts.height ?? DEFAULT_WALL_HEIGHT;
  return {
    schemaVersion: 1,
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
    groups: {},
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

const DEFAULT_TV_BEZEL: Sx = inches(0.5);

/** The screen diagonal implied by a TV's outer rect and bezel, in inches to one decimal. */
function tvDiagonalInches(rect: Rect, bezel: Sx): number {
  const w = Math.max(0, rect.w - 2 * bezel);
  const h = Math.max(0, rect.h - 2 * bezel);
  return Math.round((Math.hypot(w, h) / SX_PER_INCH) * 10) / 10;
}

export function createTv(rect: Rect, overrides: ItemOverrides<TvItem> = {}): TvItem {
  const bezel = overrides.bezel ?? DEFAULT_TV_BEZEL;
  return {
    ...itemBase(rect, inches(2)),
    type: 'tv',
    diagonalInches: tvDiagonalInches(rect, bezel),
    bezel,
    mount: 'flat',
    utility: null,
    ...overrides,
  };
}

export function createShelf(rect: Rect, overrides: ItemOverrides<ShelfItem> = {}): ShelfItem {
  return {
    ...itemBase(rect, inches(6)),
    type: 'shelf',
    childIds: [],
    childGap: inches(2),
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
    ...overrides,
  };
}

/** A tenth of the shorter side, capped at 1". */
function defaultCornerRadius(rect: Rect): Sx {
  const tenth = inchesRounded(Math.min(rect.w, rect.h) / SX_PER_INCH / 10);
  return sx(Math.min(tenth, inches(1)));
}

/** What each piece of trim starts as when it is switched on. Trim is keep-out by default (WALL-3). */
export const DEFAULT_TRIM = {
  baseboard: { height: inches(4), keepOut: true },
  crown: { depth: inches(3), keepOut: true },
  chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true },
} as const satisfies { [K in keyof WallDoc['wall']['trim']]: NonNullable<WallDoc['wall']['trim'][K]> };
