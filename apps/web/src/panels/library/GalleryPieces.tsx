import { RectangleHorizontal, RectangleVertical } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { formatDocLength, formatDocSize } from '../../doc/display';
import type { Orientation } from '../../doc/framing';
import {
  CANVAS_PIECES,
  FRAME_PIECES,
  MIRROR_PIECES,
  OBJECT_PIECES,
  pieceName,
  pieceSize,
  productPiece,
  SHELF_PIECES,
  TV_PIECES,
  type LibraryPiece,
} from '../../doc/library';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { UnitSystem } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { useLibraryDrag, type LibraryDragHandlers } from './useLibraryDrag';
import { ENTRY } from './entryStyle';
import { ProductBrowser } from './ProductBrowser';
import { scrollParent } from './scrollParent';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { SubHeading } from '../../ui/headings';
import { PieceThumb, type ThumbLook } from '../../ui/PieceThumb';
import { LIBRARY_SCALE, thumbSize } from '../../ui/thumb';
import { artTint } from '../../canvas/items/artTint';
import { canvasTheme } from '../../canvas/theme';
import { DEFAULT_MAT_COLOR, resolveColor } from '../../doc/framing';

const KIND_NOUN = { frame: 'frame', canvas: 'canvas', mirror: 'mirror', tv: 'TV', object: 'object', shelf: 'shelf' } as const;

/** A piece's real size in the display unit: `16" × 20"`, `24" dia.` for a round mirror or a circle, a shelf's length and thickness. */
function sizeText(piece: LibraryPiece, orientation: Orientation, unit: UnitSystem): string {
  const { w, h } = pieceSize(piece, orientation);
  return piece.shape === 'round' || piece.objectShape === 'circle' ? `${formatDocLength(w, unit)} dia.` : formatDocSize(w, h, unit);
}

interface PieceListProps {
  label: string;
  pieces: readonly LibraryPiece[];
  orientation: Orientation;
  unit: UnitSystem;
  dragging: string | null;
  handlersFor: (piece: LibraryPiece) => LibraryDragHandlers;
}

/** A size's picture, to scale: a frame as a new one hangs (black, with a white mat), a canvas as its face. */
function TileThumb({ piece, orientation }: { piece: LibraryPiece; orientation: Orientation }) {
  const { w, h } = pieceSize(piece, orientation);
  const size = thumbSize(w, h, LIBRARY_SCALE);
  const look: ThumbLook =
    piece.kind === 'canvas'
      ? { kind: 'canvas', face: canvasTheme.canvasFill }
      : { kind: 'frame', frame: resolveColor('black'), mat: resolveColor(DEFAULT_MAT_COLOR), art: artTint(piece.id, canvasTheme.artTints) };
  return <PieceThumb w={size.w} h={size.h} look={look} />;
}

/** Sizes as a grid of tiles: fifteen frame sizes take five short rows instead of fifteen long ones. */
function SizeChips({ label, pieces, orientation, unit, dragging, handlersFor }: PieceListProps) {
  return (
    <ul aria-label={label} className="grid grid-cols-4 gap-1.5 px-3 pb-1">
      {pieces.map((piece) => (
        <li key={piece.id}>
          <button
            type="button"
            data-piece={piece.id}
            title={`${piece.label} ${KIND_NOUN[piece.kind]}, ${sizeText(piece, orientation, unit)}`}
            className={`flex h-[84px] w-full flex-col items-center gap-1 rounded-md px-1 pt-1 pb-1.5 text-[11px] text-muted-foreground tabular-nums hover:text-foreground active:bg-muted ${ENTRY} ${
              dragging === piece.id ? 'cursor-grabbing bg-muted' : 'cursor-grab bg-muted/50'
            }`}
            {...handlersFor(piece)}
          >
            {/* The picture is centred in the room above the label, to scale with the others. */}
            <span className="flex min-h-0 w-full flex-1 items-center justify-center">
              <TileThumb piece={piece} orientation={orientation} />
            </span>
            <span>{pieceName(piece, orientation)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Pieces known by a name, not a size (a mirror's shape, a TV's diagonal): one row each, the real size beside it. */
function NamedPieces({ label, pieces, orientation, unit, dragging, handlersFor }: PieceListProps) {
  return (
    <ul aria-label={label} className="pb-1">
      {pieces.map((piece) => (
        <li key={piece.id}>
          <button
            type="button"
            data-piece={piece.id}
            title={`${piece.label} ${KIND_NOUN[piece.kind]}, ${sizeText(piece, orientation, unit)}`}
            className={`flex w-full items-baseline justify-between gap-2 px-3 py-0.5 text-left text-sm ${ENTRY} ${
              dragging === piece.id ? 'cursor-grabbing bg-muted' : 'cursor-grab'
            }`}
            {...handlersFor(piece)}
          >
            <span className="min-w-0 truncate">{piece.name}</span>
            <span data-part="size" className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {sizeText(piece, orientation, unit)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Turns the whole gallery-pieces group, and what it hands out, portrait or landscape. */
export function OrientationToggle() {
  const orientation = useUiStore((s) => s.libraryOrientation);
  return (
    <Segmented
      type="single"
      aria-label="Orientation of new pieces"
      value={orientation}
      // Radix reports '' when the pressed item is pressed again; one orientation is always on.
      onValueChange={(value) => {
        if (value === 'portrait' || value === 'landscape') uiStore.getState().setLibraryOrientation(value);
      }}
    >
      <SegmentedItem
        value="portrait"
        aria-label="Portrait"
        title="Portrait"
      >
        <RectangleVertical />
      </SegmentedItem>
      <SegmentedItem
        value="landscape"
        aria-label="Landscape"
        title="Landscape"
      >
        <RectangleHorizontal />
      </SegmentedItem>
    </Segmented>
  );
}

/**
 * The gallery pieces in the library: retailers' frames ("Real frames", searched, filtered and
 * listed by product, each size a chip) or every standard frame size ("Any size", for frames
 * a person already has), a few canvases, three
 * mirrors, the TV presets (always landscape, whichever way the toggle is), the object
 * shapes and three shelves (which come as listed too). Click one to add it at the centerline, or drag it onto the wall. The group's
 * heading and its orientation toggle are drawn by the panel (`OrientationToggle`).
 */
export function GalleryPieces() {
  const unit = useDocStore((s) => s.doc.displayUnit);
  const orientation = useUiStore((s) => s.libraryOrientation);
  const frameTab = useUiStore((s) => s.libraryFrameTab);
  const { dragging, handlersFor } = useLibraryDrag(orientation);
  const shared = { orientation, unit, dragging, handlersFor };
  const root = useRef<HTMLDivElement>(null);
  const realScroll = useRef<number | null>(null);

  // Back on "Real frames": the library where it was left, not at the top.
  useLayoutEffect(() => {
    const box = root.current === null ? null : scrollParent(root.current);
    if (frameTab !== 'real' || box === null || realScroll.current === null) return;
    box.scrollTop = realScroll.current;
    realScroll.current = null;
  }, [frameTab]);

  return (
    <div ref={root} data-part="gallery-pieces" className="pb-1">
      <p className="px-3 text-xs text-muted-foreground">Click to add, or drag onto the wall.</p>

      {/* The tabs are the frames' heading ("Frames" to a screen reader). */}
      <Tabs
        value={frameTab}
        onValueChange={(value) => {
          if (value !== 'real' && value !== 'any') return;
          // Leaving the retailers' frames: remember how far down the library was, to come back to it.
          const box = root.current === null ? null : scrollParent(root.current);
          if (value === 'any' && box !== null) realScroll.current = box.scrollTop;
          uiStore.getState().setLibraryFrameTab(value);
        }}
        className="mt-1.5 gap-0"
      >
        {/* The tabs stay at the top of the library while the frames scroll under them, so either is a click away. */}
        <div data-part="frame-tabs" className="sticky top-0 z-20 bg-background px-3 pb-2">
          <TabsList aria-label="Frames" className="w-full">
            <TabsTrigger value="real">Real frames</TabsTrigger>
            <TabsTrigger value="any">Any size</TabsTrigger>
          </TabsList>
        </div>
        {/* The panel itself takes no Tab stop: the search box or the first size is the next one. It
            stays mounted while "Any size" is open, hidden, so coming back finds the list as it was left. */}
        <TabsContent value="real" tabIndex={-1} forceMount className="data-[state=inactive]:hidden">
          <ProductBrowser chipProps={(entry) => handlersFor(productPiece(entry))} idPrefix="library" />
        </TabsContent>
        <TabsContent value="any" tabIndex={-1}>
          <SizeChips label="Frame sizes" pieces={FRAME_PIECES} {...shared} />
        </TabsContent>
      </Tabs>

      <SubHeading>Canvases</SubHeading>
      <SizeChips label="Canvas sizes" pieces={CANVAS_PIECES} {...shared} />

      <SubHeading>Mirrors</SubHeading>
      <NamedPieces label="Mirrors" pieces={MIRROR_PIECES} {...shared} />

      <SubHeading>TV</SubHeading>
      <NamedPieces label="TV sizes" pieces={TV_PIECES} {...shared} />

      <SubHeading>Objects</SubHeading>
      <NamedPieces label="Objects" pieces={OBJECT_PIECES} {...shared} />

      <SubHeading>Shelves</SubHeading>
      <NamedPieces label="Shelves" pieces={SHELF_PIECES} {...shared} />
    </div>
  );
}
