import { RectangleHorizontal, RectangleVertical } from 'lucide-react';
import type { ReactNode } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatDocLength, formatDocSize } from '../../doc/display';
import type { Orientation } from '../../doc/framing';
import {
  CANVAS_PIECES,
  FRAME_PIECES,
  MIRROR_PIECES,
  pieceName,
  pieceSize,
  type LibraryPiece,
} from '../../doc/library';
import type { UnitSystem } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { useLibraryDrag, type LibraryDragHandlers } from './useLibraryDrag';

const KIND_NOUN = { frame: 'frame', canvas: 'canvas', mirror: 'mirror' } as const;

/** A piece's real size in the display unit: `16" × 20"`, or `24" dia.` for a round mirror. */
function sizeText(piece: LibraryPiece, orientation: Orientation, unit: UnitSystem): string {
  const { w, h } = pieceSize(piece, orientation);
  return piece.shape === 'round' ? `${formatDocLength(w, unit)} dia.` : formatDocSize(w, h, unit);
}

const ENTRY =
  // `touch-pan-y`: a vertical swipe still scrolls the library; a sideways one (towards the wall) drags.
  'touch-pan-y select-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

function SubHeading({ children }: { children: ReactNode }) {
  return <h4 className="px-3 pt-1.5 pb-1 text-xs text-muted-foreground">{children}</h4>;
}

/** Sizes as a grid of chips: fifteen frame sizes take five short rows instead of fifteen long ones. */
function SizeChips({
  label,
  pieces,
  orientation,
  unit,
  dragging,
  handlersFor,
}: {
  label: string;
  pieces: readonly LibraryPiece[];
  orientation: Orientation;
  unit: UnitSystem;
  dragging: string | null;
  handlersFor: (piece: LibraryPiece) => LibraryDragHandlers;
}) {
  return (
    <ul aria-label={label} className="grid grid-cols-3 gap-1 px-3 pb-1">
      {pieces.map((piece) => (
        <li key={piece.id}>
          <button
            type="button"
            data-piece={piece.id}
            title={`${piece.label} ${KIND_NOUN[piece.kind]}, ${sizeText(piece, orientation, unit)}`}
            className={`h-6 w-full rounded-md border bg-background px-1 text-xs tabular-nums ${ENTRY} ${
              dragging === piece.id ? 'cursor-grabbing bg-muted' : 'cursor-grab'
            }`}
            {...handlersFor(piece)}
          >
            {pieceName(piece, orientation)}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The gallery pieces in the library: every standard frame size, a few canvases and three
 * mirrors. Click one to add it at the centerline, or drag it onto the wall.
 * The toggle turns the whole section portrait or landscape.
 */
export function GalleryPieces() {
  const unit = useDocStore((s) => s.doc.displayUnit);
  const orientation = useUiStore((s) => s.libraryOrientation);
  const { dragging, handlersFor } = useLibraryDrag(orientation);
  const shared = { orientation, unit, dragging, handlersFor };

  return (
    <div data-part="gallery-pieces" className="pb-1">
      <div className="flex items-center justify-between gap-2 px-3 pt-2">
        <h3 className="text-xs font-medium text-muted-foreground">Gallery pieces</h3>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          aria-label="Orientation of new pieces"
          value={orientation}
          // Radix reports '' when the pressed item is pressed again; one orientation is always on.
          onValueChange={(value) => {
            if (value === 'portrait' || value === 'landscape') uiStore.getState().setLibraryOrientation(value);
          }}
        >
          <ToggleGroupItem
            value="portrait"
            aria-label="Portrait"
            title="Portrait"
            className="h-6 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
          >
            <RectangleVertical />
          </ToggleGroupItem>
          <ToggleGroupItem
            value="landscape"
            aria-label="Landscape"
            title="Landscape"
            className="h-6 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
          >
            <RectangleHorizontal />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <p className="px-3 pt-0.5 text-xs text-muted-foreground">Click to add, or drag onto the wall.</p>

      <SubHeading>Frames</SubHeading>
      <SizeChips label="Frame sizes" pieces={FRAME_PIECES} {...shared} />

      <SubHeading>Canvases</SubHeading>
      <SizeChips label="Canvas sizes" pieces={CANVAS_PIECES} {...shared} />

      <SubHeading>Mirrors</SubHeading>
      <ul aria-label="Mirrors" className="pb-1">
        {MIRROR_PIECES.map((piece) => (
          <li key={piece.id}>
            <button
              type="button"
              data-piece={piece.id}
              title={`${piece.label} mirror, ${sizeText(piece, orientation, unit)}`}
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
    </div>
  );
}
