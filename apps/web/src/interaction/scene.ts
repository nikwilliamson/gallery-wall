/**
 * What the pointer state machine needs to know about the wall, taken from the doc when a
 * press starts: every piece's bounding box, whether it is locked and how it may move. Pure.
 */
import { fixtureRect, wallBounds } from '@salon/geometry';
import type { Box } from '../canvas/viewport';
import { areaList } from '../doc/areas';
import { fixtureBody, fixtureList, POSITION_QUANTUM } from '../doc/fixtures';
import { unitOf } from '../doc/groups';
import { itemList } from '../doc/items';
import type { WallDoc } from '../doc/types';
import { canEditFixtures, liveEnteredGroup, PLANNING, resolveClick, resolveDoubleClick, type WallEditAccess } from './selection';
import { snapSourceOf, type SnapSource } from './snap';

/**
 * `'area'`: a layout or keep-clear area. It is pressed by its outline or its name tab only,
 * is selected and dragged on its own (never with pieces, never by a marquee), stays wholly
 * on the wall, and moves nothing but itself: the pieces inside it stay where they are.
 */
export type PieceKind = 'item' | 'fixture' | 'area';

export interface ScenePiece {
  readonly id: string;
  readonly kind: PieceKind;
  /** Wall coordinates: an item's rect, a fixture's body (the opening, without casing), or an area's rect. */
  readonly rect: Box;
  /**
   * A locked piece can be selected but not moved: a locked item (SEL-1), and every fixture
   * outside the wall-features step (`canEditFixtures`).
   */
  readonly locked: boolean;
  /** `'x'`: a door, which slides along the floor and never moves up or down. */
  readonly axes: 'x' | 'xy';
  /**
   * What a click on this piece selects and a drag of it moves (`resolveClick`): its
   * outermost group, the entered group's member that holds it, or, left out, the piece
   * itself. Every piece of one unit carries the same `locked`: a group moves whole or not
   * at all.
   */
  readonly unit?: string;
  /**
   * Set with `unit` when that is a group: the member of that group this piece belongs to,
   * which is what gets selected once a double-click has entered the group.
   */
  readonly inner?: string;
  /** With a group entered: this item is not in it, so a marquee passes it by. */
  readonly outside?: boolean;
  /** A shelf: its top edge is where a dragged piece can be set down (A-12). */
  readonly shelf?: boolean;
  /**
   * A piece on a shelf: the unit a click on that shelf selects (the shelf, or the group it
   * stands for). When that unit is dragged this piece goes with it, whether or not it is
   * selected and whatever its own `locked` says.
   */
  readonly carrier?: string;
  /** Set with `carrier`: a lock holds that unit, so it does not move and neither does this piece. */
  readonly carrierLocked?: boolean;
  /**
   * What of a fixture has to stay on the wall when it is dragged: a door or window's rect
   * with the casing included, or a flight's first riser (a line of no width at its x).
   * Left out, `rect` is all there is of it.
   */
  readonly outer?: Box;
}

export interface Scene {
  /** Gallery items back to front, then fixtures, then areas. */
  readonly pieces: readonly ScenePiece[];
  readonly wall: Box;
  /** Moved positions land on multiples of this (2 = 1/8"). */
  readonly quantum: number;
  /** What a move snaps to besides the pieces. Left out: moves on this scene do not snap. */
  readonly snap?: SnapSource;
  /** The group that is entered (GROUP-2), if one is: a click on empty wall then leaves it. */
  readonly entered?: string | null;
}

/** The pieces of the unit `id`: the one piece with that id, or every piece of that group. */
export function unitPieces(scene: Scene, id: string): ScenePiece[] {
  return scene.pieces.filter((p) => (p.unit ?? p.id) === id);
}

export const EMPTY_SCENE: Scene = { pieces: [], wall: { x: 0, y: 0, w: 0, h: 0 }, quantum: POSITION_QUANTUM };

/**
 * The scene for a press. `setup` says whether the wall is open for editing: outside it every fixture
 * is locked, which is what keeps a drag from moving one. Left out, it is planning, so a
 * caller that forgets can never unlock anything. `enteredGroupId` is the group whose
 * members are picked one by one (GROUP-2); left out, an item in a group stands for its
 * outermost group.
 *
 * An item's `locked` is its unit's: its own effective lock when it is picked alone, and
 * for a piece of a group, whether any piece of that group is effectively locked (LOCK-2).
 * A piece on a locked shelf is effectively locked too.
 *
 * Areas are part of the plan, not of the wall: they move and resize while planning, as
 * gallery pieces do, and nothing locks them.
 */
export function sceneOf(doc: WallDoc, setup: WallEditAccess = PLANNING, enteredGroupId: string | null = null): Scene {
  const fixturesLocked = !canEditFixtures(setup);
  const entered = liveEnteredGroup(doc, enteredGroupId);
  const pinned = new Map<string, boolean>();
  const unitFor = (id: string): string => resolveClick(doc, { enteredGroupId: entered }, id)?.target ?? id;
  const lockOf = (unit: string, fallback: boolean): boolean => {
    let locked = pinned.get(unit);
    if (locked === undefined) {
      locked = unitOf(doc, unit)?.pinned ?? fallback;
      pinned.set(unit, locked);
    }
    return locked;
  };
  const items = itemList(doc).map((item): ScenePiece => {
    const click = resolveClick(doc, { enteredGroupId: entered }, item.id);
    const unit = click?.target ?? item.id;
    const locked = lockOf(unit, item.locked);
    const shelf = item.parentId === null ? undefined : doc.items[item.parentId];
    const carrier = shelf === undefined ? undefined : unitFor(shelf.id);
    return {
      id: item.id,
      kind: 'item',
      rect: item.rect,
      locked,
      axes: 'xy',
      ...(unit === item.id ? {} : { unit, inner: resolveDoubleClick(doc, { enteredGroupId: entered }, item.id)?.target ?? item.id }),
      ...(entered !== null && click?.enteredGroupId !== entered ? { outside: true } : {}),
      ...(item.type === 'shelf' ? { shelf: true } : {}),
      ...(shelf === undefined || carrier === undefined ? {} : { carrier, carrierLocked: lockOf(carrier, shelf.locked) }),
    };
  });
  const fixtures = fixtureList(doc).map(
    (f): ScenePiece => ({
      id: f.id,
      kind: 'fixture',
      rect: fixtureBody(f),
      locked: fixturesLocked,
      axes: f.type === 'door' || f.type === 'stairs' ? 'x' : 'xy',
      ...((f.type === 'door' || f.type === 'window') && f.casingWidth > 0 ? { outer: fixtureRect(f) } : {}),
      // A flight may run off the wall past either edge: only its first riser has to stay on it.
      ...(f.type === 'stairs' ? { outer: { x: f.x, y: 0, w: 0, h: 0 } } : {}),
    }),
  );
  const areas = areaList(doc).map((area): ScenePiece => ({ id: area.id, kind: 'area', rect: area.rect, locked: false, axes: 'xy' }));
  return { pieces: [...items, ...fixtures, ...areas], wall: wallBounds(doc.wall), quantum: POSITION_QUANTUM, snap: snapSourceOf(doc), ...(entered === null ? {} : { entered }) };
}
