import { ChevronDown, ChevronRight, Lock, LockOpen } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { selectCollisions, severityByItem, type Severity } from '../../doc/collisions';
import { groupOf, isEffectivelyLocked, isGroupLocked, leafItemIds, orderTree, type OrderNode } from '../../doc/groups';
import { itemName, ITEM_TYPE_NAMES } from '../../doc/items';
import { layerRowAt } from '../../doc/order';
import { shelvesOf } from '../../doc/shelves';
import type { GroupId, ItemId, WallDoc } from '../../doc/types';
import { beginGesture } from '../../interaction/gesture';
import { layerClick, liveEnteredGroup } from '../../interaction/selection';
import { renameGroup } from '../../store/actions/groups';
import { moveItemToLayerRow, setItemsLocked } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { resolveColor } from '../../doc/framing';
import type { GalleryItem } from '../../doc/types';
import { PieceThumb, type ThumbLook } from '../../ui/PieceThumb';
import { SELECTED_ROW } from '../../ui/states';
import { rowThumbSize } from '../../ui/thumb';
import { artTint } from '../../canvas/items/artTint';
import { canvasTheme } from '../../canvas/theme';

// Told apart by shape as well as colour: an overlap is a solid dot, too close is a ring.
const DOT = { red: 'bg-overlap', amber: 'border-2 border-too-close' } as const;
const DOT_TITLE = { red: 'Overlaps something', amber: 'Too close to something' } as const;
/** The same, as the end of the row's accessible name: "Frame 3 overlaps something". */
const DOT_SPOKEN = { red: 'overlaps something', amber: 'too close to something' } as const;

/** The row's thumbnail: the piece as it looks on the wall, to one scale for the whole wall (`rowThumbSize`). */
function RowThumb({ item, largest }: { item: GalleryItem; largest: number }) {
  const size = rowThumbSize(item.rect.w, item.rect.h, largest);
  let look: ThumbLook;
  let shape: 'rect' | 'ellipse' = 'rect';
  switch (item.type) {
    case 'frame': {
      // The same tint as the piece's opening on the wall; with no mat, the picture fills the frame.
      const art = artTint(item.id, canvasTheme.artTints);
      look = { kind: 'frame', frame: resolveColor(item.frameColor), mat: item.mat !== null ? resolveColor(item.mat.color) : art, art };
      break;
    }
    case 'mirror':
      look = { kind: 'frame', frame: resolveColor(item.frameColor), mat: canvasTheme.glassFill, art: canvasTheme.glassFill };
      shape = item.shape === 'rect' ? 'rect' : 'ellipse';
      break;
    case 'canvas':
      look = { kind: 'canvas', face: canvasTheme.canvasFill };
      break;
    case 'tv':
      look = { kind: 'solid', fill: canvasTheme.tvScreenFill, edge: canvasTheme.tvBezelFill };
      break;
    case 'shelf':
      look = { kind: 'solid', fill: canvasTheme.shelfFill, edge: canvasTheme.shelfBracketFill };
      break;
    case 'object':
      look = { kind: 'solid', fill: canvasTheme.objectFill, edge: 'var(--thumb-edge)' };
      if (item.shape === 'circle' || item.shape === 'ellipse') shape = 'ellipse';
      break;
  }
  return (
    <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">
      <PieceThumb w={size.w} h={size.h} look={look} shape={shape} />
    </span>
  );
}

/** A press on a row becomes a reorder drag once the pointer has travelled this far up or down. */
const REORDER_THRESHOLD_PX = 4;

/**
 * A click on a row selects exactly what the row names, alone or toggled with Shift or
 * Cmd/Ctrl, and enters the group the row is inside: a member's row selects the member and
 * enters its group, a top-level row leaves whatever group was entered (`layerClick`).
 */
function selectFromRow(id: string, e: ReactMouseEvent): void {
  const ui = uiStore.getState();
  const next = layerClick(docStore.getState().doc, ui, id, e.shiftKey || e.metaKey || e.ctrlKey);
  if (next === null) return;
  ui.setEnteredGroup(next.enteredGroupId);
  ui.setSelection(next.selection as Array<ItemId | GroupId>);
}

/** One visible row of the tree. */
export interface LayerRow {
  readonly id: ItemId | GroupId;
  readonly kind: 'item' | 'group';
  /** 0 at wall level, 1 in a group, 2 in a group in a group. */
  readonly depth: number;
  readonly parent: string | null;
  /** Where the row is among its siblings, front first. */
  readonly siblingRow: number;
  /** How many visible rows this one takes up: itself and, for an open group or a shelf, everything in it. */
  readonly span: number;
  /** A piece on a shelf: the shelf's id. Its row sits under the shelf's and is not dragged to reorder. */
  readonly shelf?: ItemId;
}

/** Each shelf's pieces, left to right, by shelf id (`childIds`). */
export type ShelfRows = ReadonlyMap<string, readonly ItemId[]>;

const NO_SHELVES: ShelfRows = new Map();

/** The shelves of the doc that have something on them, for `visibleRows`. */
export function shelfRows(doc: WallDoc): ShelfRows {
  return new Map(
    shelvesOf(Object.values(doc.items))
      .filter((shelf) => shelf.childIds.length > 0)
      .map((shelf) => [shelf.id, shelf.childIds.filter((id) => doc.items[id] !== undefined)]),
  );
}

/**
 * The z-order tree as the rows to show, front to back, leaving out what is inside a folded
 * group. A piece on a shelf (`shelves`) is listed under its shelf, one step in, in its
 * order along the shelf, wherever it is in the z-order; it is left out of the place its
 * z-order would give it. `siblingRow` still counts it there, so a reorder of the rows
 * around it lands where the z-order says.
 */
export function visibleRows(nodes: readonly OrderNode[], folded: ReadonlySet<string>, depth = 0, parent: string | null = null, shelves: ShelfRows = NO_SHELVES): LayerRow[] {
  const onShelf = new Set<string>([...shelves.values()].flat());
  const out: LayerRow[] = [];
  [...nodes].reverse().forEach((node, siblingRow) => {
    if (node.kind === 'item' && onShelf.has(node.id)) return;
    const inner =
      node.kind === 'group'
        ? folded.has(node.id)
          ? []
          : visibleRows(node.children, folded, depth + 1, node.id, shelves)
        : (shelves.get(node.id) ?? []).map((id, i): LayerRow => ({ id, kind: 'item', depth: depth + 1, parent: node.id, siblingRow: i, span: 1, shelf: node.id }));
    out.push({ id: node.id, kind: node.kind, depth, parent, siblingRow, span: 1 + inner.length }, ...inner);
  });
  return out;
}

/**
 * Where a row dragged to visible row `at` would land among its own siblings: on the
 * sibling whose rows the pointer is over. Past either end of its siblings it lands on the
 * first or the last of them, so a row never leaves the group it is in (moving a piece
 * from one group to another is not done by dragging here). `line` is the visible row the
 * drop line is drawn above: under the target when moving down, over it when moving up.
 */
export function siblingRowAt(rows: readonly Pick<LayerRow, 'id' | 'parent' | 'siblingRow' | 'span'>[], dragged: string, at: number): { toRow: number; line: number } | null {
  const own = rows.find((row) => row.id === dragged);
  if (own === undefined) return null;
  const siblings = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.parent === own.parent);
  let held = siblings[0];
  if (held === undefined) return null;
  for (const sibling of siblings) if (sibling.index <= at) held = sibling;
  const toRow = held.row.siblingRow;
  return { toRow, line: toRow > own.siblingRow ? held.index + held.row.span : held.index };
}

interface Reorder {
  readonly id: ItemId | GroupId;
  readonly fromRow: number;
  readonly toRow: number;
  /** The visible row the drop line is drawn above. */
  readonly line: number;
}

/**
 * Dragging a row up or down the list to change the z-order. The list is front to back, so
 * the row a piece is dropped on is where it ends up counting from the front, among its own
 * siblings: a group moves as one block, and a member moves within its group. The arithmetic
 * is in `doc/groups.ts`. One drag is one commit. Escape, or a cancelled pointer, drops it.
 */
function useLayerReorder(rows: readonly LayerRow[]) {
  const count = rows.length;
  const list = useRef<HTMLUListElement>(null);
  const press = useRef<{ pointerId: number; id: ItemId | GroupId; fromRow: number; startY: number } | null>(null);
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
    handlersFor: (id: ItemId | GroupId, row: number) => ({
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
        const to = siblingRowAt(rows, p.id, rowAt(e.clientY));
        if (to !== null && (current.current?.toRow !== to.toRow || current.current.line !== to.line)) set({ id: p.id, fromRow: p.fromRow, ...to });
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

function LockSwitch({ id, name, locked, held }: { id: ItemId | GroupId; name: string; locked: boolean; held: boolean }) {
  const Icon = locked || held ? Lock : LockOpen;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={locked}
      aria-label={`Lock ${name}`}
      title={locked ? 'Locked: click to unlock' : held ? 'Held in place by its locked group. Click to lock it as well.' : 'Lock position and size'}
      onClick={() => setItemsLocked(docStore, [id], !locked)}
      // An open lock only shows when the row is pointed at or the switch has focus; a closed one
      // always does, fainter when it is the piece's group that holds it.
      className={`mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-muted-foreground/15 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring ${
        locked ? 'text-foreground' : held ? 'text-muted-foreground/80' : 'text-muted-foreground opacity-0 group-hover:opacity-100'
      }`}
    >
      <Icon className="size-3.5" aria-hidden />
    </button>
  );
}

/** A group's name as a text box, for renaming it in place. Enter or leaving the box keeps the name; Escape drops it. */
function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(name);
  const done = useRef(false);
  const finish = (value: string | null): void => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      autoFocus
      aria-label={`Rename ${name}`}
      value={draft}
      maxLength={80}
      spellCheck={false}
      autoComplete="off"
      data-draft="true"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(draft);
        if (e.key === 'Escape') finish(null);
      }}
      className="mr-1 h-6 min-w-0 flex-1 rounded-sm border border-input bg-background px-1 text-sm text-foreground outline-none focus-visible:border-ring"
    />
  );
}

/** The worst collision among a group's pieces, for the dot on its row. */
function worstOf(doc: WallDoc, groupId: string, severity: ReadonlyMap<string, Severity>): Severity | undefined {
  let worst: Severity | undefined;
  for (const id of leafItemIds(doc, groupId)) {
    const mark = severity.get(id);
    if (mark === 'red') return 'red';
    if (mark !== undefined) worst = mark;
  }
  return worst;
}

/**
 * The gallery pieces on the wall as a tree, front to back (the reverse of the z-order, as
 * in any layers panel): a group is a row that folds, with its members indented under it,
 * two levels at most. Clicking a row selects what it names, and Shift- or Cmd/Ctrl-click
 * toggles it; a member's row also enters its group, as a double-click on the canvas does.
 * Double-clicking a group's row renames it. Dragging a row up or down changes the z-order
 * among its siblings: a whole group as one block, a member within its group. Each row has
 * a lock switch, and a dot when a piece (or a piece in the group) has a collision. The
 * pieces on a shelf are indented under the shelf's row, left to right as they stand on it.
 */
export function ItemLayers() {
  const doc = useDocStore((s) => s.doc);
  // The longer side of the largest piece on the wall: every row's thumbnail is to its scale.
  const largest = Math.max(0, ...Object.values(doc.items).map((it) => Math.max(it.rect.w, it.rect.h)));
  const selection = useUiStore((s) => s.selection);
  const enteredGroupId = useUiStore((s) => s.enteredGroupId);
  const entered = liveEnteredGroup(doc, enteredGroupId);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const rows = visibleRows(orderTree(doc), folded, 0, null, shelfRows(doc));
  const severity = severityByItem(selectCollisions(doc));
  const { list, reorder, wasDrag, handlersFor } = useLayerReorder(rows);

  if (rows.length === 0) return null;
  const dropLine = reorder === null || reorder.toRow === reorder.fromRow ? null : reorder.line;
  const toggleFold = (id: string): void => {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    setFolded(next);
  };

  return (
    <ul ref={list} aria-label="Gallery pieces on this wall" className="relative my-1">
      {rows.map((row) => {
        const item = row.kind === 'item' ? doc.items[row.id as ItemId] : undefined;
        const group = row.kind === 'group' ? groupOf(doc, row.id) : undefined;
        if (item === undefined && group === undefined) return null;
        const name = item !== undefined ? itemName(item) : (group?.name ?? '');
        const selected = selection.includes(row.id);
        const locked = item !== undefined ? item.locked : group?.locked === true;
        const held = !locked && (item !== undefined ? isEffectivelyLocked(doc, row.id) : isGroupLocked(doc, row.id));
        const mark = item !== undefined ? severity.get(row.id) : worstOf(doc, row.id, severity);
        const open = group !== undefined && !folded.has(row.id);
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <li
            key={row.id}
            data-locked={locked || held ? 'true' : undefined}
            data-depth={row.depth}
            data-on-shelf={row.shelf}
            data-entered={row.id === entered ? 'true' : undefined}
            className={`group flex h-8 items-center ${selected ? SELECTED_ROW : 'hover:bg-muted'} ${reorder?.id === row.id ? 'opacity-50' : ''}`}
            // Indented a step per level; a group's fold arrow sits in the step.
            style={{ paddingLeft: `${row.depth * 14}px` }}
          >
            {group !== undefined ? (
              <button
                type="button"
                aria-expanded={open}
                aria-label={`${open ? 'Fold' : 'Unfold'} ${name}`}
                onClick={() => toggleFold(row.id)}
                className="ml-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted-foreground/15 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Chevron className="size-3.5" aria-hidden />
              </button>
            ) : (
              // Members line up with their group's name; pieces at wall level keep the margin they always had.
              row.depth > 0 && <span aria-hidden className="ml-1 w-5 shrink-0" />
            )}
            {renaming === row.id && group !== undefined ? (
              <RenameField
                name={group.name}
                onDone={(next) => {
                  setRenaming(null);
                  if (next !== null) renameGroup(docStore, group.id, next);
                }}
              />
            ) : (
              <button
                type="button"
                data-layer-for={row.id}
                data-layer-kind={row.kind}
                aria-pressed={selected}
                title={group !== undefined ? 'Double-click to rename. Drag to change what is in front.' : row.shelf !== undefined ? 'On a shelf: listed in its order along the shelf' : 'Drag to change what is in front'}
                onClick={(e) => {
                  // A click made from the keyboard has `detail` 0 and is never the end of a drag.
                  if (wasDrag() && e.detail !== 0) return;
                  selectFromRow(row.id, e);
                }}
                onDoubleClick={group !== undefined ? () => setRenaming(row.id) : undefined}
                className={`flex h-full min-w-0 flex-1 touch-none items-center gap-2 pr-1 text-left text-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                  group !== undefined || row.depth > 0 ? 'pl-1' : 'pl-3'
                } ${reorder === null ? '' : 'cursor-grabbing'}`}
                // A piece on a shelf is listed by where it stands, not by what is in front: its row does not drag.
                {...(row.shelf === undefined ? handlersFor(row.id, row.siblingRow) : {})}
              >
                {item !== undefined && <RowThumb item={item} largest={largest} />}
                <span className={`min-w-0 flex-1 truncate ${group !== undefined ? 'font-medium' : ''}`}>{name}</span>
                {/* An image with a name, so the warning is part of the row's accessible name and not only a coloured dot. */}
                {mark !== undefined && <span role="img" aria-label={DOT_SPOKEN[mark]} data-collision={mark} title={DOT_TITLE[mark]} className={`size-2 shrink-0 rounded-full ${DOT[mark]}`} />}
                {row.id === entered && <span className="shrink-0 text-xs font-normal text-muted-foreground">editing</span>}
                {item !== undefined && item.label !== '' && !item.label.startsWith(ITEM_TYPE_NAMES[item.type]) && (
                  <span className="shrink-0 text-xs text-muted-foreground">{ITEM_TYPE_NAMES[item.type]}</span>
                )}
                {group !== undefined && !open && <span className="shrink-0 text-xs font-normal text-muted-foreground">{group.memberIds.length}</span>}
              </button>
            )}
            <LockSwitch id={row.id} name={name} locked={locked} held={held} />
          </li>
        );
      })}
      {dropLine !== null && (
        <li
          aria-hidden
          data-part="drop-line"
          className="pointer-events-none absolute inset-x-2 h-0.5 -translate-y-px rounded-full bg-primary"
          style={{ top: `${(dropLine / rows.length) * 100}%` }}
        />
      )}
    </ul>
  );
}

/** Kept beside the list so the panel can say "nothing here" without a second subscription. */
export function useHasItems(): boolean {
  return useDocStore((s) => s.doc.itemOrder.length > 0);
}
