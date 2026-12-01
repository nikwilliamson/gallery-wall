import { Lock, LockOpen } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { selectCollisions, severityByItem } from '../../doc/collisions';
import { itemList, itemName, ITEM_TYPE_NAMES } from '../../doc/items';
import { layerRowAt } from '../../doc/order';
import type { GalleryItem, ItemId } from '../../doc/types';
import { beginGesture } from '../../interaction/gesture';
import { clickSelection, resolveClickTarget } from '../../interaction/selection';
import { moveItemToLayerRow, setItemsLocked } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';

const DOT = { red: 'bg-red-600', amber: 'bg-amber-500' } as const;
const DOT_TITLE = { red: 'Overlaps something', amber: 'Too close to something' } as const;

/** A press on a row becomes a reorder drag once the pointer has travelled this far up or down. */
const REORDER_THRESHOLD_PX = 4;

/** A click on a row selects as a click on the piece would: alone, or toggled with Shift or Cmd/Ctrl. */
function selectFromRow(id: string, e: ReactMouseEvent): void {
  const ui = uiStore.getState();
  const target = resolveClickTarget(docStore.getState().doc, ui, id);
  if (target !== null) ui.setSelection(clickSelection(ui.selection, target, e.shiftKey || e.metaKey || e.ctrlKey));
}

interface Reorder {
  readonly id: ItemId;
  readonly fromRow: number;
  readonly toRow: number;
}

/**
 * Dragging a row up or down the list to change the z-order. The list is front to back, so
 * the row a piece is dropped on is where it ends up counting from the front; the arithmetic
 * is in `doc/order.ts`. One drag is one commit. Escape, or a cancelled pointer, drops it.
 */
function useLayerReorder(count: number) {
  const list = useRef<HTMLUListElement>(null);
  const press = useRef<{ pointerId: number; id: ItemId; fromRow: number; startY: number } | null>(null);
  const endGesture = useRef<(() => void) | null>(null);
  /** Set once a press has become a drag, so the click that ends it selects nothing. */
  const swallowClick = useRef(false);
  const [reorder, setReorder] = useState<Reorder | null>(null);
  const current = useRef<Reorder | null>(null);

  const set = (next: Reorder | null): void => {
    current.current = next;
    setReorder(next);
  };
  const stop = (): void => {
    press.current = null;
    endGesture.current?.();
    endGesture.current = null;
    set(null);
  };
  useEffect(() => () => endGesture.current?.(), []);

  const rowAt = (clientY: number): number => {
    const el = list.current;
    if (el === null) return 0;
    const box = el.getBoundingClientRect();
    return layerRowAt(clientY - box.top, box.height / Math.max(1, count), count);
  };

  return {
    list,
    reorder,
    /** True when the click now arriving is the tail end of a drag. Asking resets it. */
    wasDrag(): boolean {
      const was = swallowClick.current;
      swallowClick.current = false;
      return was;
    },
    handlersFor: (id: ItemId, row: number) => ({
      onPointerDown(e: ReactPointerEvent<HTMLElement>): void {
        if (e.button !== 0 || press.current !== null) return;
        swallowClick.current = false;
        press.current = { pointerId: e.pointerId, id, fromRow: row, startY: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: ReactPointerEvent<HTMLElement>): void {
        const p = press.current;
        if (p === null || p.pointerId !== e.pointerId) return;
        if (current.current === null) {
          if (Math.abs(e.clientY - p.startY) < REORDER_THRESHOLD_PX) return;
          swallowClick.current = true;
          endGesture.current = beginGesture(stop);
        }
        const toRow = rowAt(e.clientY);
        if (current.current?.toRow !== toRow) set({ id: p.id, fromRow: p.fromRow, toRow });
      },
      onPointerUp(e: ReactPointerEvent<HTMLElement>): void {
        const p = press.current;
        if (p === null || p.pointerId !== e.pointerId) return;
        const dropped = current.current;
        stop();
        if (dropped !== null && dropped.toRow !== dropped.fromRow) moveItemToLayerRow(docStore, dropped.id, dropped.toRow);
      },
      onPointerCancel(e: ReactPointerEvent<HTMLElement>): void {
        if (press.current?.pointerId === e.pointerId) stop();
      },
    }),
  };
}

function LockSwitch({ item }: { item: GalleryItem }) {
  const Icon = item.locked ? Lock : LockOpen;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={item.locked}
      aria-label={`Lock ${itemName(item)}`}
      title={item.locked ? 'Locked: click to unlock' : 'Lock position and size'}
      onClick={() => setItemsLocked(docStore, [item.id], !item.locked)}
      // An open lock only shows when the row is pointed at or the switch has focus; a closed one always does.
      className={`mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-muted-foreground/15 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring ${
        item.locked ? 'text-foreground' : 'text-muted-foreground opacity-0 group-hover:opacity-100'
      }`}
    >
      <Icon className="size-3.5" aria-hidden />
    </button>
  );
}

/**
 * The gallery pieces on the wall by label, front to back (the reverse of the z-order, as in
 * any layers panel). Clicking a row selects that piece, and Shift- or Cmd/Ctrl-click toggles
 * it, as on the canvas. Dragging a row up or down changes the z-order. Each row has a lock
 * switch, and a dot when the piece has a collision.
 */
export function ItemLayers() {
  const doc = useDocStore((s) => s.doc);
  const selection = useUiStore((s) => s.selection);
  const items = itemList(doc).reverse();
  const severity = severityByItem(selectCollisions(doc));
  const { list, reorder, wasDrag, handlersFor } = useLayerReorder(items.length);

  if (items.length === 0) return null;
  // The line shows where the dragged row will sit: under the target row when moving down, over it when moving up.
  const dropLine = reorder === null || reorder.toRow === reorder.fromRow ? null : reorder.toRow + (reorder.toRow > reorder.fromRow ? 1 : 0);
  return (
    <ul ref={list} aria-label="Gallery pieces on this wall" className="relative my-1">
      {items.map((item, row) => {
        const selected = selection.includes(item.id);
        const mark = severity.get(item.id);
        return (
          <li
            key={item.id}
            data-locked={item.locked ? 'true' : undefined}
            className={`group flex h-7 items-center ${selected ? 'bg-primary/10 text-primary' : 'hover:bg-muted'} ${
              reorder?.id === item.id ? 'opacity-50' : ''
            }`}
          >
            <button
              type="button"
              data-layer-for={item.id}
              aria-pressed={selected}
              title="Drag to change what is in front"
              onClick={(e) => {
                // A click made from the keyboard has `detail` 0 and is never the end of a drag.
                if (wasDrag() && e.detail !== 0) return;
                selectFromRow(item.id, e);
              }}
              className={`flex h-full min-w-0 flex-1 touch-none items-center gap-2 pr-1 pl-3 text-left text-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                reorder === null ? '' : 'cursor-grabbing'
              }`}
              {...handlersFor(item.id, row)}
            >
              <span className="min-w-0 flex-1 truncate">{itemName(item)}</span>
              {mark !== undefined && (
                <span data-collision={mark} title={DOT_TITLE[mark]} className={`size-1.5 shrink-0 rounded-full ${DOT[mark]}`} />
              )}
              {item.label !== '' && !item.label.startsWith(ITEM_TYPE_NAMES[item.type]) && (
                <span className="shrink-0 text-xs text-muted-foreground">{ITEM_TYPE_NAMES[item.type]}</span>
              )}
            </button>
            <LockSwitch item={item} />
          </li>
        );
      })}
      {dropLine !== null && (
        <li
          aria-hidden
          data-part="drop-line"
          className="pointer-events-none absolute inset-x-2 h-0.5 -translate-y-px rounded-full bg-primary"
          style={{ top: `${(dropLine / items.length) * 100}%` }}
        />
      )}
    </ul>
  );
}

/** Kept beside the list so the panel can say "nothing here" without a second subscription. */
export function useHasItems(): boolean {
  return useDocStore((s) => s.doc.itemOrder.length > 0);
}
