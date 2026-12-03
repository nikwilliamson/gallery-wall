/**
 * The Salon document model (docs/PLAN.md section 2.2).
 *
 * Every length is an integer number of sixteenths of an inch (`Sx`). Rects are the
 * left/bottom corner plus size, with +y pointing up (A-1).
 */
import type { Constraints, Fixture, Rect, Sx, UnitSystem, Wall } from '@salon/geometry';

export type { Constraints, Fixture, Pt, Rect, Sx, UnitSystem, Wall } from '@salon/geometry';
export type {
  BaseboardTrim,
  ChairRailTrim,
  CrownTrim,
  DoorFixture,
  SmallFixture,
  WindowFixture,
} from '@salon/geometry';
export { DEFAULT_CONSTRAINTS } from '@salon/geometry';

/** A string id tagged with the kind of thing it names, so ids can't be mixed up. */
export type Id<K extends string> = string & { readonly __id: K };
export type DocId = Id<'doc'>;
export type ItemId = Id<'item'>;
export type FixtureId = Id<'fixture'>;
export type GroupId = Id<'group'>;
export type AreaId = Id<'area'>;

export type LayoutMode = 'grid' | 'row' | 'salon' | 'symmetric';

/**
 * Where an item bears on its wall hardware (A-3). Carried by the v1 schema so v1 walls
 * open unchanged in v1.1; in v1 every item's `hangPoints` is `[]`.
 */
export type HangPoint =
  | {
      kind: 'wire' | 'sawtooth' | 'dring' | 'keyhole' | 'bracket';
      /** From the item's left edge. */
      x: Sx;
      /** From the item's top edge down to the bearing point. */
      drop: Sx;
      /** Nail hole above the bearing point (0 for a bare nail or screw). */
      nailRise: Sx;
    }
  | {
      kind: 'cleat';
      /** Cleat center, from the item's left edge. */
      x: Sx;
      /** From the item's top edge down to the wall cleat's top edge. */
      drop: Sx;
      length: Sx;
    }
  | {
      kind: 'mount';
      x: Sx;
      /** From the item's top edge down to the plate's top edge. */
      drop: Sx;
      plateW: Sx;
      plateH: Sx;
    };

export interface ItemBase {
  id: ItemId;
  /** As-hung bounding box. Rotation never changes how this is read (A-2). */
  rect: Rect;
  rotation: 0 | 90;
  locked: boolean;
  /** "Already on the wall" (A-25). Turning it on also sets `locked`. */
  mountFixed: boolean;
  groupId: GroupId | null;
  /** The shelf this item sits on (A-12). */
  parentId: ItemId | null;
  label: string;
  depth: Sx | null;
  /** Always `[]` in v1. */
  hangPoints: HangPoint[];
  /**
   * "I already have this": the piece is not on the shopping list (`doc/shopping.ts`).
   * Optional and additive, so walls saved before it existed load as they are; absent is
   * false, a piece still to buy. Marking a piece "Already on the wall" sets it.
   */
  owned?: boolean;
}

export interface MatSpec {
  color: string;
  top: Sx;
  side: Sx;
  bottom: Sx;
}

/**
 * The retailer product a frame came from, as it was listed when the frame was added. A
 * snapshot, not a lookup: the shopping list and the inspector read it without the
 * catalogue, and it stays true when the list changes. `id` is the catalogue id
 * (`catalogId` in `doc/catalog.ts`); the other text is as listed, not tidied.
 */
export interface ProductRef {
  id: string;
  retailer: string;
  product: string;
  finish: string;
  sizeLabel: string;
  /** Whole cents, or null when the list has no price. */
  priceCents: number | null;
  /** Always an https:// link. */
  url: string;
  /** Present only when true: the price and link are those of a listing that offers other finishes first, so the price may differ for this one. */
  sharedListing?: true;
}

export type FrameHolds = 'photo' | 'art';

export interface FrameItem extends ItemBase {
  type: 'frame';
  frameWidth: Sx;
  frameColor: string;
  mat: MatSpec | null;
  sizePreset: string | null;
  /**
   * The product this frame is. Absent on a generic frame, and dropped when a hand edit makes
   * it something else: its size, moulding, colour or mat (`detachesProduct`, `doc/product.ts`).
   */
  productRef?: ProductRef;
  /**
   * What the frame is for: a photograph or a piece of art. Set by Fill the wall on the frames
   * it adds (the wizard's "Photographs or artwork"); absent on every other frame, and on walls
   * saved before it existed.
   */
  holds?: FrameHolds;
  /**
   * The print the product takes (through its mat when it has one), short side first. Set with
   * `holds` when the catalogue says; it goes when the frame stops being that product. Without
   * it the print is read off the frame's own opening (`framePrint`, `doc/framing.ts`).
   */
  printSize?: { w: Sx; h: Sx };
  /**
   * A photo of what is in the frame, as a JPEG or PNG data URL, drawn in the opening.
   * Optional and additive: walls saved before it existed load as they are. It lives in the
   * document, so it is saved, exported, duplicated and undone with the frame.
   */
  photo?: string | null;
}

export interface CanvasItem extends ItemBase {
  type: 'canvas';
  floater: { width: Sx; color: string } | null;
}

export interface MirrorItem extends ItemBase {
  type: 'mirror';
  shape: 'rect' | 'round' | 'oval';
  frameWidth: Sx;
  frameColor: string;
}

export interface TvItem extends ItemBase {
  type: 'tv';
  diagonalInches: number;
  bezel: Sx;
  mount: 'flat' | 'tilt';
  utility: { kind: 'outlet' | 'cableBox'; offset: Rect } | null;
}

export interface ShelfItem extends ItemBase {
  type: 'shelf';
  /** Items sitting on the shelf, in order along it. Each one's `parentId` is this shelf. */
  childIds: ItemId[];
  childGap: Sx;
}

export interface ObjectItem extends ItemBase {
  type: 'object';
  shape: 'rect' | 'circle' | 'ellipse' | 'roundedRect' | 'polygon';
  cornerRadius: Sx | null;
  /** Polygon vertices as fractions (0..1) of the bounding box. */
  points: ReadonlyArray<readonly [number, number]> | null;
}

export type GalleryItem = FrameItem | CanvasItem | MirrorItem | TvItem | ShelfItem | ObjectItem;
export type ItemType = GalleryItem['type'];

export interface Group {
  id: GroupId;
  name: string;
  memberIds: Array<ItemId | GroupId>;
  /** One level of nesting (A-13): a group that has a parent may not contain groups. */
  parentGroupId: GroupId | null;
  locked: boolean;
  layoutMode: LayoutMode | null;
  layoutSeed: number;
}

/**
 * A region of the wall the user marks out. A layout area gathers the pieces whose centers
 * are in it and is arranged on its own; a keep-clear area is left empty by auto-arrange.
 */
export interface LayoutAreaDoc {
  id: AreaId;
  name: string;
  rect: Rect;
  kind: 'layout' | 'clear';
  /** Layout areas only. Null: use the mode of the run. */
  layoutMode: LayoutMode | null;
  /** Layout areas only. */
  layoutSeed: number;
  /** Layout areas only. Null: use the gap of the run. */
  gap: Sx | null;
}

export interface LayoutZone {
  source: 'auto' | 'manual';
  /** Null while the zone is automatic. */
  rect: Rect | null;
  lastMode: LayoutMode | null;
  seed: number;
  gridGap: { x: Sx; y: Sx } | null;
}

export type ReferenceEdge =
  | 'wall:left'
  | 'wall:right'
  | `${FixtureId}:casing-left`
  | `${FixtureId}:casing-right`;

export interface HangGuideSettings {
  reference: 'auto' | ReferenceEdge;
  overrides: Record<ItemId, ReferenceEdge>;
  /** Denominator shown in the guide. */
  precision: 8 | 16;
}

/** Which distance says where an object is across the wall, and up it. See `doc/position.ts`. */
export type HorizontalRef = 'left' | 'right' | 'center';
export type VerticalRef = 'floor' | 'ceiling' | 'center';

/** One object's choice of position reference. A missing axis is the default: `left`, `floor`. */
export interface PositionRef {
  x?: HorizontalRef;
  y?: VerticalRef;
}

export interface WallDoc {
  schemaVersion: 5;
  id: DocId;
  name: string;
  /** ISO 8601 UTC timestamps. */
  createdAt: string;
  updatedAt: string;
  displayUnit: UnitSystem;
  wall: Wall;
  constraints: Constraints;
  fixtures: Record<FixtureId, Fixture>;
  items: Record<ItemId, GalleryItem>;
  /** Back to front; the index is the z-order (A-26). */
  itemOrder: ItemId[];
  groups: Record<GroupId, Group>;
  /** Layout and keep-clear areas, by id; `areaOrder` is their order (the one the user sees and ties are broken by). */
  areas: Record<AreaId, LayoutAreaDoc>;
  areaOrder: AreaId[];
  zone: LayoutZone;
  hangGuide: HangGuideSettings;
  /**
   * How each object's position is shown and typed, by item or fixture id. Display only:
   * it never changes where anything is. Optional and additive, so walls saved before it
   * existed load as they are; an object with no entry reads by its left and bottom edges.
   */
  positionRefs?: Record<string, PositionRef>;
}
