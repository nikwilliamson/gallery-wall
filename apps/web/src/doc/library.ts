/**
 * The gallery pieces the library offers (SEL-2): every standard size as a frame and as a
 * canvas, three mirrors, the TV presets, five object shapes and three shelves, any size
 * of a retailer's product (`productPiece`), and the factory that turns one into an item.
 * Pure TS. The catalogue is only a type here: its list stays out of the main bundle.
 */
import { inches, rect, sx } from '@salon/geometry';
import type { CatalogEntry } from './catalog';
import { createCanvas, createFrame, createMirror, createObject, createShelf, createTv, DEFAULT_SHELF_THICKNESS } from './defaults';
import { DEFAULT_MAT_COLOR, FRAME_SIZES, matForOpening, oriented, type Orientation, type Size } from './framing';
import { nextItemLabel } from './items';
import { productFrameItem } from './product';
import { DEFAULT_POLYGON_SIDES, OBJECT_SHAPE_NAMES, regularPolygonPoints, type ObjectShape } from './objects';
import { DEFAULT_TV_BEZEL, TV_PRESETS, tvDiagonalName, tvOuterSize } from './tv';
import type { GalleryItem, MirrorItem, Pt, Sx, WallDoc } from './types';
import { wallObjectItem, type WallObjectEntry } from './wallObjects';

export type PieceKind = 'frame' | 'canvas' | 'mirror' | 'tv' | 'object' | 'shelf';

export interface LibraryPiece {
  /** `frame:16x20`, `canvas:12x16`, `mirror:round`, `tv:65`, `object:circle`, `shelf:36`, `product:<catalogue id>`, `catalogue:<wall-object id>`. */
  readonly id: string;
  readonly kind: PieceKind;
  /** Short name for the library: `16 × 20`, `A4`, `Round`, `65"`. */
  readonly name: string;
  /** Longer name for tooltips and the size menu: `A4 (210 × 297 mm)`. */
  readonly label: string;
  /**
   * Portrait size. A TV's is its outline as it hangs: landscape, whichever way the library
   * is turned. An object's and a shelf's are as listed, and do not turn with the library either.
   */
  readonly w: Sx;
  readonly h: Sx;
  /** Frames: the standard size this is, stored on the frame as `sizePreset`. */
  readonly sizeId: string | null;
  /** Mirrors only. */
  readonly shape: MirrorItem['shape'] | null;
  /** Objects only. Left out for every other kind. */
  readonly objectShape?: ObjectShape;
  /** A retailer's frame in one size: the piece makes that product. Left out for the generic pieces. */
  readonly product?: CatalogEntry;
  /** A wall-objects catalogue piece: the piece makes that object. Left out for the generic pieces. */
  readonly wallObject?: WallObjectEntry;
}

export const FRAME_PIECES: readonly LibraryPiece[] = FRAME_SIZES.map((s) => ({
  id: `frame:${s.id}`,
  kind: 'frame',
  name: s.name,
  label: s.label,
  w: s.w,
  h: s.h,
  sizeId: s.id,
  shape: null,
}));

/** One canvas per standard size: canvases come in the same sizes as frames. */
export const CANVAS_PIECES: readonly LibraryPiece[] = FRAME_SIZES.map((s) => ({
  id: `canvas:${s.id}`,
  kind: 'canvas',
  name: s.name,
  label: s.label,
  w: s.w,
  h: s.h,
  sizeId: null,
  shape: null,
}));

const mirrorPiece = (shape: MirrorItem['shape'], name: string, w: number, h: number): LibraryPiece => ({
  id: `mirror:${shape}`,
  kind: 'mirror',
  name,
  label: name,
  w: inches(w),
  h: inches(h),
  sizeId: null,
  shape,
});

export const MIRROR_PIECES: readonly LibraryPiece[] = [
  mirrorPiece('rect', 'Rectangle', 24, 36),
  mirrorPiece('round', 'Round', 24, 24),
  mirrorPiece('oval', 'Oval', 20, 30),
];

/** One TV per preset diagonal, at its outer size with the default bezel. */
export const TV_PIECES: readonly LibraryPiece[] = TV_PRESETS.map((diagonal) => ({
  id: `tv:${diagonal}`,
  kind: 'tv',
  name: tvDiagonalName(diagonal),
  label: tvDiagonalName(diagonal),
  ...tvOuterSize(diagonal, DEFAULT_TV_BEZEL),
  sizeId: null,
  shape: null,
}));

const objectPiece = (shape: ObjectShape, w: number, h: number): LibraryPiece => ({
  id: `object:${shape}`,
  kind: 'object',
  name: OBJECT_SHAPE_NAMES[shape],
  label: OBJECT_SHAPE_NAMES[shape],
  w: inches(w),
  h: inches(h),
  sizeId: null,
  shape: null,
  objectShape: shape,
});

/** Sculpture and object pieces (ITEM-7): one per shape. The polygon starts as a hexagon. */
export const OBJECT_PIECES: readonly LibraryPiece[] = [
  objectPiece('rect', 12, 12),
  objectPiece('circle', 12, 12),
  objectPiece('ellipse', 16, 10),
  objectPiece('roundedRect', 12, 16),
  objectPiece('polygon', 12, 12),
];

/** The corner radius a rounded rectangle from the library starts with: 1". */
export const LIBRARY_CORNER_RADIUS = inches(1);

/** Shelf lengths the library offers, in inches. */
export const SHELF_LENGTHS: readonly number[] = [24, 36, 48];

/** One shelf per length, 3/4" thick: the piece's height is the board's thickness. */
export const SHELF_PIECES: readonly LibraryPiece[] = SHELF_LENGTHS.map((length) => ({
  id: `shelf:${length}`,
  kind: 'shelf',
  name: `${length}"`,
  label: `${length}"`,
  w: inches(length),
  h: DEFAULT_SHELF_THICKNESS,
  sizeId: null,
  shape: null,
}));

export const LIBRARY_PIECES: readonly LibraryPiece[] = [...FRAME_PIECES, ...CANVAS_PIECES, ...MIRROR_PIECES, ...TV_PIECES, ...OBJECT_PIECES, ...SHELF_PIECES];

/**
 * One size of a retailer's frame as a library piece: named by the retailer's size label,
 * labelled with the product too, portrait (short side across) however it is listed, so it
 * turns with the library as the standard sizes do. Not one of `LIBRARY_PIECES`: the picker
 * makes these from the catalogue as it shows them.
 */
export function productPiece(entry: CatalogEntry): LibraryPiece {
  const { w, h } = entry.item.rect;
  const { product, sizeLabel } = entry.row;
  return {
    id: `product:${entry.id}`,
    kind: 'frame',
    name: sizeLabel,
    label: `${product}, ${sizeLabel}`,
    w: sx(Math.min(w, h)),
    h: sx(Math.max(w, h)),
    sizeId: null,
    shape: null,
    product: entry,
  };
}

/**
 * A wall-objects catalogue piece as a library piece, at its listed size (it does not turn
 * with the library). Not one of `LIBRARY_PIECES`: the Library makes these from the catalogue as it shows them.
 */
export function wallObjectPiece(entry: WallObjectEntry): LibraryPiece {
  return {
    id: `catalogue:${entry.id}`,
    kind: 'object',
    name: entry.name,
    label: entry.name,
    w: entry.w,
    h: entry.h,
    sizeId: null,
    shape: null,
    objectShape: entry.shape,
    wallObject: entry,
  };
}

export function libraryPiece(id: string): LibraryPiece | null {
  return LIBRARY_PIECES.find((p) => p.id === id) ?? null;
}

/** A piece's size the way the library is currently turned. A TV is always landscape, and objects and shelves come as listed. */
export function pieceSize(piece: LibraryPiece, orientation: Orientation): Size {
  if (piece.kind === 'tv' || piece.kind === 'object' || piece.kind === 'shelf') return { w: piece.w, h: piece.h };
  return oriented(piece, orientation);
}

/** The outline a piece is dragged out of the library as: a circle shows round, an ellipse, sunburst and freeform blob oval, everything else as its box. */
export function pieceOutline(piece: LibraryPiece): 'rect' | 'round' | 'oval' {
  if (piece.objectShape === 'circle') return 'round';
  if (piece.objectShape === 'ellipse' || piece.objectShape === 'radial' || piece.objectShape === 'freeform') return 'oval';
  return piece.shape ?? 'rect';
}

/** A piece's short name the way the library is turned: `16 × 20` becomes `20 × 16`. */
export function pieceName(piece: LibraryPiece, orientation: Orientation): string {
  if (orientation === 'portrait' || piece.kind === 'mirror' || piece.kind === 'object' || piece.kind === 'shelf') return piece.name;
  const sides = piece.name.split(' × ');
  return sides.length === 2 ? `${sides[1]} × ${sides[0]}` : piece.name;
}

/**
 * A new item for a library piece with its left/bottom corner at `corner`, labelled with the
 * next free number for its type. A frame comes matted to its size's common opening when
 * that fits inside the default moulding, and with no mat otherwise. A TV starts flat on the
 * wall, with nothing marked behind it, and unlocked like everything else. A shelf starts
 * empty. A product's piece makes that product as the catalogue draws it (`productFrameItem`).
 */
export function createPiece(doc: WallDoc, piece: LibraryPiece, orientation: Orientation, corner: Pt): GalleryItem {
  if (piece.product !== undefined) return productFrameItem(doc, piece.product, orientation, corner);
  if (piece.wallObject !== undefined) return wallObjectItem(doc, piece.wallObject, corner);
  const size = pieceSize(piece, orientation);
  const box = rect(corner.x, corner.y, size.w, size.h);
  const label = nextItemLabel(doc, piece.kind);
  switch (piece.kind) {
    case 'frame': {
      const frame = createFrame(box, { label, sizePreset: piece.sizeId });
      const common = FRAME_SIZES.find((s) => s.id === piece.sizeId)?.opening ?? null;
      const mat = common === null ? null : matForOpening(size, frame.frameWidth, oriented(common, orientation), DEFAULT_MAT_COLOR);
      return { ...frame, mat };
    }
    case 'canvas':
      return createCanvas(box, { label });
    case 'mirror':
      return createMirror(box, { label, shape: piece.shape ?? 'rect' });
    case 'tv':
      // The diagonal is read back off the outline: exactly the preset's.
      return createTv(box, { label });
    case 'object': {
      const shape = piece.objectShape ?? 'rect';
      return createObject(box, {
        label,
        shape,
        ...(shape === 'roundedRect' ? { cornerRadius: LIBRARY_CORNER_RADIUS } : {}),
        ...(shape === 'polygon' ? { points: regularPolygonPoints(DEFAULT_POLYGON_SIDES) } : {}),
      });
    }
    case 'shelf':
      // Its brackets and depth are the shelf's defaults (`createShelf`).
      return createShelf(box, { label });
  }
}
