/**
 * The gallery pieces the library offers (SEL-2): every standard frame size, a few common
 * canvases, three mirrors and the TV presets, and the factory that turns one into an item. Pure TS.
 */
import { inches, rect } from '@salon/geometry';
import { createCanvas, createFrame, createMirror, createTv } from './defaults';
import { DEFAULT_MAT_COLOR, FRAME_SIZES, matForOpening, oriented, type Orientation, type Size } from './framing';
import { nextItemLabel } from './items';
import { DEFAULT_TV_BEZEL, TV_PRESETS, tvDiagonalName, tvOuterSize } from './tv';
import type { GalleryItem, MirrorItem, Pt, Sx, WallDoc } from './types';

export type PieceKind = 'frame' | 'canvas' | 'mirror' | 'tv';

export interface LibraryPiece {
  /** `frame:16x20`, `canvas:12x16`, `mirror:round`, `tv:65`. */
  readonly id: string;
  readonly kind: PieceKind;
  /** Short name for the library: `16 × 20`, `A4`, `Round`, `65"`. */
  readonly name: string;
  /** Longer name for tooltips and the size menu: `A4 (210 × 297 mm)`. */
  readonly label: string;
  /** Portrait size. A TV's is its outline as it hangs: landscape, whichever way the library is turned. */
  readonly w: Sx;
  readonly h: Sx;
  /** Frames: the standard size this is, stored on the frame as `sizePreset`. */
  readonly sizeId: string | null;
  /** Mirrors only. */
  readonly shape: MirrorItem['shape'] | null;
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

const canvasPiece = (w: number, h: number): LibraryPiece => ({
  id: `canvas:${w}x${h}`,
  kind: 'canvas',
  name: `${w} × ${h}`,
  label: `${w} × ${h}`,
  w: inches(w),
  h: inches(h),
  sizeId: null,
  shape: null,
});

export const CANVAS_PIECES: readonly LibraryPiece[] = [canvasPiece(12, 16), canvasPiece(16, 20), canvasPiece(24, 36)];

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

export const LIBRARY_PIECES: readonly LibraryPiece[] = [...FRAME_PIECES, ...CANVAS_PIECES, ...MIRROR_PIECES, ...TV_PIECES];

export function libraryPiece(id: string): LibraryPiece | null {
  return LIBRARY_PIECES.find((p) => p.id === id) ?? null;
}

/** A piece's size the way the library is currently turned. A TV is always landscape. */
export function pieceSize(piece: LibraryPiece, orientation: Orientation): Size {
  if (piece.kind === 'tv') return { w: piece.w, h: piece.h };
  return oriented(piece, orientation);
}

/** A piece's short name the way the library is turned: `16 × 20` becomes `20 × 16`. */
export function pieceName(piece: LibraryPiece, orientation: Orientation): string {
  if (orientation === 'portrait' || piece.kind === 'mirror') return piece.name;
  const sides = piece.name.split(' × ');
  return sides.length === 2 ? `${sides[1]} × ${sides[0]}` : piece.name;
}

/**
 * A new item for a library piece with its left/bottom corner at `corner`, labelled with the
 * next free number for its type. A frame comes matted to its size's common opening when
 * that fits inside the default moulding, and with no mat otherwise. A TV starts flat on the
 * wall, with nothing marked behind it, and unlocked like everything else.
 */
export function createPiece(doc: WallDoc, piece: LibraryPiece, orientation: Orientation, corner: Pt): GalleryItem {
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
  }
}
