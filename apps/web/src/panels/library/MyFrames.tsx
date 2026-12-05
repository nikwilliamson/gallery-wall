import { wallBounds } from '@salon/geometry';
import { MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ObjectThumb } from '../../canvas/items/ObjectThumb';
import { canvasTheme } from '../../canvas/theme';
import { formatDocLength, formatDocSize } from '../../doc/display';
import { resolveColor } from '../../doc/framing';
import { gridCornerForCenter, itemName } from '../../doc/items';
import { ownedPieces, type OwnedPiece } from '../../doc/myFrames';
import { lastOwnedId, nextSpot } from '../../doc/placeBeside';
import type { GalleryItem, ItemId, Pt, UnitSystem } from '../../doc/types';
import { resolveClick } from '../../interaction/selection';
import { deleteOwned, placeUnplaced } from '../../store/actions/owned';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { PieceThumb } from '../../ui/PieceThumb';
import { thumbSize } from '../../ui/thumb';
import { useWallEditStore, wallEditStore } from '../../wallEdit/useWallEditStore';
import { ENTRY } from './entryStyle';
import { FrameThumb } from './ProductParts';
import { useLibraryDrag } from './useLibraryDrag';

/** The longer side of a row's thumbnail, in pixels: each piece is drawn to fit it, so the shape reads, not the scale. */
const THUMB_PX = 32;

/**
 * Where a piece is put when it is clicked or entered rather than dragged: beside the last owned
 * piece on the wall, as `addOwnedPieces` places them (`nextSpot`). When the wall has no spot
 * left, the wall's centre: one piece placed on purpose may overlap others, and is flagged as
 * any overlap is.
 */
function spotBesideLast(item: GalleryItem): Pt {
  const doc = docStore.getState().doc;
  const { w, h } = item.rect;
  const wall = wallBounds(doc.wall);
  return nextSpot(doc, { w, h }, lastOwnedId(doc)) ?? gridCornerForCenter({ x: wall.x + wall.w / 2, y: wall.y + wall.h / 2 }, w, h);
}

/** What the row calls a piece: the product's name for a retailer's frame, otherwise its label or its type. */
function rowName(item: GalleryItem): string {
  return item.type === 'frame' && item.productRef !== undefined ? item.productRef.product : itemName(item);
}

/** A piece's real size in the display unit: `16" × 20"`, or `24" dia.` for a round mirror or a circle. */
function sizeText(item: GalleryItem, unit: UnitSystem): string {
  const { w, h } = item.rect;
  const round = (item.type === 'mirror' && item.shape === 'round') || (item.type === 'object' && item.shape === 'circle');
  return round ? `${formatDocLength(w, unit)} dia.` : formatDocSize(w, h, unit);
}

/** The row's picture, as the piece looks on the wall: a frame as the product picker draws it, an object via `ObjectThumb`. */
function OwnedThumb({ item }: { item: GalleryItem }) {
  const { w, h } = item.rect;
  const size = thumbSize(w, h, w > 0 && h > 0 ? THUMB_PX / Math.max(w, h) : 1);
  let thumb: ReactNode;
  switch (item.type) {
    case 'object':
      thumb = <ObjectThumb w={size.w} h={size.h} item={item} />;
      break;
    case 'frame':
      thumb = <FrameThumb w={w} h={h} frameColor={item.frameColor} matColor={item.mat?.color ?? null} artKey={item.id} />;
      break;
    case 'mirror':
      thumb = (
        <PieceThumb
          w={size.w}
          h={size.h}
          look={{ kind: 'frame', frame: resolveColor(item.frameColor), mat: canvasTheme.glassFill, art: canvasTheme.glassFill }}
          shape={item.shape === 'rect' ? 'rect' : 'ellipse'}
        />
      );
      break;
    case 'canvas':
      thumb = <PieceThumb w={size.w} h={size.h} look={{ kind: 'canvas', face: canvasTheme.canvasFill }} />;
      break;
    case 'tv':
      thumb = <PieceThumb w={size.w} h={size.h} look={{ kind: 'solid', fill: canvasTheme.tvScreenFill, edge: canvasTheme.tvBezelFill }} />;
      break;
    case 'shelf':
      thumb = <PieceThumb w={size.w} h={size.h} look={{ kind: 'solid', fill: canvasTheme.shelfFill, edge: canvasTheme.shelfBracketFill }} />;
      break;
  }
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center">
      {thumb}
    </span>
  );
}

/** What a click on the piece on the wall selects (its outermost group, when it is in one), entering that group as the canvas does. */
function selectOnWall(id: ItemId): void {
  const ui = uiStore.getState();
  const click = resolveClick(docStore.getState().doc, ui, id);
  if (click === null) return;
  ui.setEnteredGroup(click.enteredGroupId);
  ui.setSelection([click.target]);
}

interface RowProps {
  piece: OwnedPiece;
  unit: UnitSystem;
  dragging: boolean;
  main: ComponentProps<'button'>;
  onDelete: (item: GalleryItem, placed: boolean, trigger: HTMLElement | null) => void;
}

/** One owned piece: the picture, its name and size, whether it is on the wall, and a menu with Delete. */
function Row({ piece, unit, dragging, main, onDelete }: RowProps) {
  const { item, placed } = piece;
  const name = rowName(item);
  const menuButton = useRef<HTMLButtonElement>(null);
  /** The delete waits for the menu to close and give up focus. */
  const afterClose = useRef<(() => void) | null>(null);
  return (
    <li data-part="owned-piece" data-piece={item.id} data-placed={placed} className="flex items-stretch">
      <button
        type="button"
        data-part="owned-main"
        className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left ${ENTRY} ${
          placed ? 'cursor-pointer' : dragging ? 'cursor-grabbing bg-muted' : 'cursor-grab'
        }`}
        {...main}
      >
        <OwnedThumb item={item} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{name}</span>
          <span data-part="size" className="block truncate text-xs text-muted-foreground tabular-nums">
            {sizeText(item, unit)}
          </span>
        </span>
        <span data-part="state" className={`shrink-0 text-xs ${placed ? 'text-muted-foreground' : 'font-medium text-foreground'}`}>
          {placed ? 'On the wall' : 'Not placed'}
        </span>
      </button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={menuButton} variant="ghost" size="icon" className="my-auto mr-1 shrink-0" aria-label={`More actions for ${name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-40"
          onCloseAutoFocus={(e) => {
            const run = afterClose.current;
            afterClose.current = null;
            if (run === null) return;
            e.preventDefault();
            run();
          }}
        >
          <DropdownMenuItem variant="destructive" onSelect={() => (afterClose.current = () => onDelete(item, placed, menuButton.current))}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/**
 * The library's "My frames" tab: every piece the person owns, hung or not, one row each (six
 * identical frames are six rows). A piece on the wall is selected by a click. A piece not
 * on the wall is dragged onto it like any library piece, or placed by a click or Enter.
 *
 * The pieces step shows the same list (`setup`): there a row does not drag (a piece not on
 * the wall is placed by a click or Enter), there is no empty state (the step has its own),
 * and focus after the last row is deleted goes to `setup.fallback`.
 */
export function MyFrames({ setup }: { setup?: { readonly fallback: RefObject<HTMLElement | null> } } = {}) {
  const doc = useDocStore((s) => s.doc);
  const pieces = ownedPieces(doc);
  const { dragging, handlersForUnplaced } = useLibraryDrag('portrait');
  const [confirming, setConfirming] = useState<ItemId | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // During onboarding the pieces step is in the flow already: no shortcut to it, which would pass by the panel's leave check.
  const onboarding = useWallEditStore((s) => s.mode === 'onboarding');
  /** The menu button the confirm came from, which takes the focus back when Cancel closes it. */
  const trigger = useRef<HTMLElement | null>(null);
  /** Where the deleted row was: once it has gone, focus moves to the row now there, else the one before, else the empty state's button. */
  const deletedAt = useRef<number | null>(null);
  /** Set when the confirm's Delete was pressed: the dialog hands focus on as it closes, not the list as it changes. */
  const viaDialog = useRef(false);

  const moveFocus = (): void => {
    const at = deletedAt.current;
    if (at === null) return;
    deletedAt.current = null;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-part="owned-main"]');
    (rows !== undefined && rows.length > 0 ? rows[Math.min(at, rows.length - 1)] : (setup?.fallback.current ?? addButton.current))?.focus();
  };

  // The list has changed after a delete: focus goes on from the row that was there (the dialog does it itself, once closed).
  useEffect(() => {
    if (!viaDialog.current) moveFocus();
  });

  const remove = (id: ItemId): void => {
    deletedAt.current = pieces.findIndex((piece) => piece.item.id === id);
    deleteOwned(docStore, uiStore, id);
  };

  const requestDelete = (item: GalleryItem, placed: boolean, from: HTMLElement | null): void => {
    trigger.current = from;
    if (placed) setConfirming(item.id);
    else remove(item.id);
  };

  return (
    <>
      {pieces.length === 0 ? (
        setup === undefined && (
          <div data-part="my-frames-empty" className="flex flex-col items-start gap-3 p-3">
            <p className="text-sm text-muted-foreground">Nothing here yet. Add the pieces you own, and Fill the wall will work around them.</p>
            {!onboarding && (
              <Button ref={addButton} variant="outline" size="sm" onClick={() => wallEditStore.getState().openEdit('pieces')}>
                Add gallery pieces
              </Button>
            )}
          </div>
        )
      ) : (
        <ul ref={list} aria-label="My frames" className="pb-1">
          {pieces.map((piece) => {
            const { item, placed } = piece;
            const place = (): void => {
              placeUnplaced(docStore, uiStore, item.id, spotBesideLast(item));
            };
            // On the wall: a click selects it. Off it: placed by a click, or dragged too in the library.
            let main: ComponentProps<'button'>;
            if (placed) main = { onClick: () => selectOnWall(item.id), title: 'On the wall: click to select it' };
            else if (setup !== undefined) main = { onClick: place, title: 'Not placed: click to place it on the wall' };
            else main = { ...handlersForUnplaced(item, place), title: 'Not placed: drag it onto the wall, or click to place it' };
            return <Row key={item.id} piece={piece} unit={doc.displayUnit} dragging={dragging === item.id} main={main} onDelete={requestDelete} />;
          })}
        </ul>
      )}
      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (viaDialog.current) {
              viaDialog.current = false;
              moveFocus();
            } else trigger.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this piece?</AlertDialogTitle>
            <AlertDialogDescription>It comes off the wall and out of My frames.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              variant="destructive"
              onClick={() => {
                if (confirming === null) return;
                viaDialog.current = true;
                remove(confirming);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
