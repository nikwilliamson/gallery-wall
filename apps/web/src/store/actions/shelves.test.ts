import { inches, rect, sx } from '@salon/geometry';
import { distribute } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { selectCollisions } from '../../doc/collisions';
import { GROUP_REFUSALS } from '../../doc/groups';
import { sequentialIds } from '../../doc/ids';
import { itemId } from '../../doc/layoutTesting';
import { libraryPiece } from '../../doc/library';
import { childIdsOf, expectValid, frameAt, parentsOf, shelfAt, shelfWall, withItems } from '../../doc/shelfTesting';
import { bracketXs } from '../../doc/shelves';
import { buildLayoutRequest } from '../../doc/toLayoutRequest';
import type { GalleryItem, GroupId, ShelfItem, WallDoc } from '../../doc/types';
import { IDLE, reduce, type InteractionEffect, type InteractionEvent } from '../../interaction/machine';
import { sceneOf } from '../../interaction/scene';
import { PLANNING } from '../../interaction/selection';
import { snapContext } from '../../interaction/snap';
import { handleRequest } from '../../worker/handleRequest';
import type { LayoutJob, LayoutOutcome } from '../../worker/protocol';
import { createDocStore, type DocStore } from '../docStore';
import { createLayoutSession, NOTHING_ON_SHELF_TO_ARRANGE, SHELF_LOCKED } from '../layoutSession';
import { createUiStore, type UiStore } from '../uiStore';
import { alignSelection, distributeSelection } from './arrange';
import { groupSelection, removeGroup, ungroupSelection } from './groups';
import { addItem, moveItem, placeLibraryPiece, removeItem, updateItem } from './items';
import { deleteSelection, duplicatePieces, movePieces, nudgeSelection, rotatePieces, setItemsLocked } from './selection';

/** `shelfWall`: shelf `s` (50"..86", top at 40") with frames `a`, `b`, `c` on it at 52", 60", 70", and `loose` at 20", 60". */
function setup(doc: WallDoc = shelfWall()): { store: DocStore; ui: UiStore } {
  return { store: createDocStore(doc), ui: createUiStore() };
}

const docOf = (store: DocStore): WallDoc => store.getState().doc;
const at = (store: DocStore, id: string): [number, number] => {
  const item = docOf(store).items[itemId(id)];
  return [(item?.rect.x ?? NaN) / 16, (item?.rect.y ?? NaN) / 16];
};
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const select = (ui: UiStore, ...ids: string[]): void => ui.getState().setSelection(ids.map(itemId));
const shelf = (store: DocStore): ShelfItem => docOf(store).items[itemId('s')] as ShelfItem;
const START = { s: [50, 39.25], a: [52, 40], b: [60, 40], c: [70, 40], loose: [20, 60] } as const;

/** Presses on the piece `on`, drags by `by` wall units and releases, as the canvas would: the effects of the whole gesture. */
function drag(store: DocStore, selection: readonly string[], on: string, by: { x: number; y: number }, alt = false): InteractionEffect[] {
  const scene = sceneOf(docOf(store), PLANNING);
  const piece = scene.pieces.find((p) => p.id === on);
  if (piece === undefined) throw new Error(`no piece ${on}`);
  const from = { x: piece.rect.x + 1, y: piece.rect.y + 1 };
  const events: InteractionEvent[] = [
    { type: 'down', screen: { x: 0, y: 0 }, wall: from, target: { kind: 'piece', id: piece.unit ?? piece.id }, selection, scene, mods: { shift: false, toggle: false, alt } },
    { type: 'move', screen: { x: 50, y: 50 }, wall: { x: from.x + by.x, y: from.y + by.y }, snap: null },
    { type: 'up' },
  ];
  let state = IDLE;
  const effects: InteractionEffect[] = [];
  for (const event of events) {
    const next = reduce(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return effects;
}

describe('moving a shelf', () => {
  it('takes its children with it, by the same amount, as one undo step', () => {
    const { store } = setup();
    expect(movePieces(store, ['s'], { x: inches(4), y: inches(-6) }, PLANNING)).toEqual(['s', 'a', 'b', 'c']);
    expect(at(store, 's')).toEqual([54, 33.25]);
    expect(at(store, 'a')).toEqual([56, 34]);
    expect(at(store, 'b')).toEqual([64, 34]);
    expect(at(store, 'c')).toEqual([74, 34]);
    expect(at(store, 'loose')).toEqual([20, 60]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(labels(store)).toEqual(['Move Shelf s']);
    expectValid(docOf(store));

    store.getState().undo();
    for (const [id, [x, y]] of Object.entries(START)) expect(at(store, id)).toEqual([x, y]);
    expect(store.getState().canUndo).toBe(false);
  });

  it('moves each piece once when the shelf and some of its children are named together', () => {
    const { store } = setup();
    movePieces(store, ['b', 's', 'a', 'loose'], { x: 32, y: 16 }, PLANNING);
    expect(at(store, 'a')).toEqual([54, 41]);
    expect(at(store, 'b')).toEqual([62, 41]);
    expect(at(store, 'c')).toEqual([72, 41]);
    expect(at(store, 's')).toEqual([52, 40.25]);
    expect(at(store, 'loose')).toEqual([22, 61]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expectValid(docOf(store));
  });

  it('a drag of a selection holding the shelf and one of its children moves every piece once', () => {
    const { store } = setup();
    const effects = drag(store, ['s', 'b'], 's', { x: 32, y: 32 });
    const move = effects.find((effect) => effect.type === 'move');
    if (move?.type !== 'move') throw new Error('no move');
    // The shelf, and each child once: the selected one and the two that only ride along.
    expect([...move.ids].sort()).toEqual(['a', 'b', 'c', 's']);
    movePieces(store, move.ids, move.delta, PLANNING);
    expect(at(store, 'b')).toEqual([62, 42]);
    expect(at(store, 'a')).toEqual([54, 42]);
    expect(at(store, 's')).toEqual([52, 41.25]);
  });

  it('nudges, typed positions and align all carry the children', () => {
    const { store, ui } = setup();
    select(ui, 's');
    nudgeSelection(store, ui, { x: 16, y: 0 }, PLANNING);
    expect(at(store, 'a')).toEqual([53, 40]);
    const r = shelf(store).rect;
    updateItem(store, itemId('s'), { rect: rect(r.x, r.y + inches(10), r.w, r.h) });
    expect(at(store, 'a')).toEqual([53, 50]);
    moveItem(store, itemId('s'), { x: inches(40), y: r.y });
    expect(at(store, 'a')).toEqual([42, 40]);
    expect(at(store, 'c')).toEqual([60, 40]);
    // Aligned to the left edge of the layout area (3" in): the shelf moves 37" and so do they.
    alignSelection(store, ui, 'left');
    expect(at(store, 's')).toEqual([3, 39.25]);
    expect(at(store, 'a')).toEqual([5, 40]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(labels(store).at(-1)).toBe('Align Shelf s left');
    expectValid(docOf(store));
  });

  it('a locked child holds its shelf: neither moves, and the other pieces on it still can', () => {
    const { store } = setup();
    setItemsLocked(store, ['b'], true);
    expect(movePieces(store, ['s'], { x: 32, y: 0 }, PLANNING)).toEqual([]);
    expect(at(store, 'b')).toEqual([60, 40]);
    expect(at(store, 's')).toEqual([50, 39.25]);
    // Named by itself it does not move either.
    expect(movePieces(store, ['b'], { x: 0, y: 32 }, PLANNING)).toEqual([]);
    expect(parentsOf(docOf(store), ['b'])).toEqual(['s']);
    // An unlocked piece beside it is not held: one locked piece pins the shelf, not its neighbours.
    expect(movePieces(store, ['a'], { x: 0, y: 32 }, PLANNING)).toEqual(['a']);
    // Unlocked again, the shelf carries it as before.
    setItemsLocked(store, ['b'], false);
    expect(movePieces(store, ['s'], { x: 32, y: 0 }, PLANNING)).toEqual(['s', 'b', 'c']);
    expect(at(store, 'b')).toEqual([62, 40]);
  });
});

describe('a locked piece that a shelf comes to hold (M3)', () => {
  const realEngine = (job: LayoutJob): Promise<LayoutOutcome> => Promise.resolve(handleRequest({ jobId: 1, ...job }, distribute));
  /** Frame F, already on the wall and locked, at x=960, y=800; shelf `s` slid up so its top meets F's bottom edge. */
  function adopted(): { store: DocStore; ui: UiStore } {
    const f: GalleryItem = { ...frameAt('F', 60, 50), mountFixed: true, locked: true };
    const made = setup(withItems(shelfWall(), [f, frameAt('p', 100, 70), frameAt('q', 120, 20)]));
    expect(docOf(made.store).items[itemId('F')]?.rect).toMatchObject({ x: 960, y: 800 });
    expect(movePieces(made.store, ['s'], { x: 0, y: inches(10) }, PLANNING)).toEqual(['s', 'a', 'b', 'c']);
    expect(parentsOf(docOf(made.store), ['F'])).toEqual(['s']);
    return made;
  }
  const HELD = { F: [60, 50], s: [50, 49.25], a: [52, 50] } as const;
  const expectHeld = (store: DocStore): void => {
    for (const [id, [x, y]] of Object.entries(HELD)) expect(at(store, id)).toEqual([x, y]);
  };

  it('is not moved by dragging the shelf', () => {
    const { store } = adopted();
    expect(movePieces(store, ['s'], { x: 160, y: -160 }, PLANNING)).toEqual([]);
    expect(drag(store, ['s'], 's', { x: 160, y: -160 }).filter((effect) => effect.type === 'move')).toEqual([]);
    expectHeld(store);
  });

  it('is not moved by nudging the shelf', () => {
    const { store, ui } = adopted();
    select(ui, 's');
    expect(nudgeSelection(store, ui, { x: 16, y: 0 }, PLANNING)).toBe(false);
    expectHeld(store);
  });

  it('is not moved by a typed shelf position or size', () => {
    const { store } = adopted();
    const r = shelf(store).rect;
    moveItem(store, itemId('s'), { x: inches(10), y: inches(10) });
    updateItem(store, itemId('s'), { rect: rect(r.x + 160, r.y - 160, r.w, r.h) });
    updateItem(store, itemId('s'), { rect: rect(r.x, r.y, r.w, r.h + 16) });
    expectHeld(store);
    expect(shelf(store).rect).toEqual(r);
  });

  it('is not moved by align or distribute with the shelf in the selection', () => {
    const { store, ui } = adopted();
    select(ui, 's');
    alignSelection(store, ui, 'left');
    expectHeld(store);
    select(ui, 's', 'loose', 'p', 'q');
    alignSelection(store, ui, 'top');
    expectHeld(store);
    distributeSelection(store, ui, 'x');
    distributeSelection(store, ui, 'y');
    expectHeld(store);
  });

  it('is not moved by a whole-wall arrange, which counts it as locked and keeps clear of it', async () => {
    const { store, ui } = adopted();
    const request = buildLayoutRequest(docOf(store), { kind: 'wall' }, { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    // The shelf and the four pieces on it.
    expect(request.lockedInScope).toBe(5);
    expect([...request.movable].sort()).toEqual(['loose', 'p', 'q']);
    expect(request.obstacles.map((o) => o.id).sort()).toEqual(['F', 'a', 'b', 'c', 's']);
    const { run } = createLayoutSession({ doc: store, ui, runLayout: realEngine, now: () => 0 });
    expect(await run({ kind: 'wall' }, 'row')).toBe('committed');
    expectHeld(store);
    expect(ui.getState().layout).toMatchObject({ status: 'done', summary: { lockedLeft: 5 } });
  });

  it('is not moved by moving a group that contains the shelf', () => {
    const { store, ui } = adopted();
    select(ui, 's', 'loose');
    groupSelection(store, ui, () => 'g');
    expect(docOf(store).groups).toHaveProperty('g');
    expect(movePieces(store, ['g'], { x: 160, y: -160 }, PLANNING)).toEqual([]);
    expectHeld(store);
    expect(at(store, 'loose')).toEqual([20, 60]);
  });

  it('still lets the pieces be arranged along the shelf, leaving the locked one where it is', async () => {
    const { store, ui } = adopted();
    const { run } = createLayoutSession({ doc: store, ui, runLayout: realEngine, now: () => 0 });
    expect(await run({ kind: 'shelf', id: itemId('s') }, 'row')).toBe('committed');
    expect(at(store, 'F')).toEqual([60, 50]);
    expect(at(store, 's')).toEqual([50, 49.25]);
  });
});

describe('adopting and releasing', () => {
  it('a piece moved onto the shelf’s top edge becomes its child in the same commit, and undo takes both back', () => {
    const { store } = setup();
    // `loose` from 20", 60" to 64", 40".
    movePieces(store, ['loose'], { x: inches(45), y: inches(-20) }, PLANNING);
    expect(parentsOf(docOf(store), ['loose'])).toEqual(['s']);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'loose', 'c'] });
    expect(labels(store)).toEqual(['Move Frame loose']);
    expectValid(docOf(store));
    store.getState().undo();
    expect(parentsOf(docOf(store), ['loose'])).toEqual([null]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(at(store, 'loose')).toEqual([20, 60]);
  });

  it('a child dragged off is released in the same commit; one dragged along stays and is re-sorted', () => {
    const { store } = setup();
    movePieces(store, ['b'], { x: 0, y: inches(5) }, PLANNING);
    expect(parentsOf(docOf(store), ['b'])).toEqual([null]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'c'] });
    expect(labels(store)).toEqual(['Move Frame b']);
    store.getState().undo();
    movePieces(store, ['a'], { x: inches(26), y: 0 }, PLANNING);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['b', 'c', 'a'] });
    expectValid(docOf(store));
  });

  it('a typed position can adopt and release too', () => {
    const { store } = setup();
    updateItem(store, itemId('loose'), { rect: rect(inches(64), inches(40), inches(5), inches(7)) });
    expect(parentsOf(docOf(store), ['loose'])).toEqual(['s']);
    updateItem(store, itemId('a'), { rect: rect(inches(52), inches(41), inches(5), inches(7)) });
    expect(parentsOf(docOf(store), ['a'])).toEqual([null]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['b', 'loose', 'c'] });
    expectValid(docOf(store));
  });

  it('a piece added on the shelf’s top edge is its child from the start', () => {
    const { store, ui } = setup();
    const piece = libraryPiece('frame:5x7');
    if (piece === null) throw new Error('no 5x7');
    const id = placeLibraryPiece(store, ui, piece.id, 'portrait', { x: inches(78), y: inches(40) });
    expect(docOf(store).items[id as never]).toMatchObject({ parentId: 's' });
    expect(childIdsOf(docOf(store)).s).toEqual(['a', 'b', 'c', id]);
    expect(store.getState().undoStack).toHaveLength(1);
    addItem(store, frameAt('far', 100, 70));
    expect(parentsOf(docOf(store), ['far'])).toEqual([null]);
    expectValid(docOf(store));
  });

  it('a child that turns stays standing on its shelf', () => {
    const { store } = setup();
    rotatePieces(store, ['b']);
    const b = docOf(store).items[itemId('b')] as GalleryItem;
    expect([b.rect.w / 16, b.rect.h / 16, b.rect.y / 16]).toEqual([7, 5, 40]);
    expect(parentsOf(docOf(store), ['b'])).toEqual(['s']);
    // A loose piece turns about its centre, as before.
    rotatePieces(store, ['loose']);
    expect(at(store, 'loose')).toEqual([19, 61]);
    expectValid(docOf(store));
  });

  it('a shelf resized shorter keeps its brackets in proportion and lets go of what it no longer holds', () => {
    const { store } = setup();
    const r = shelf(store).rect;
    updateItem(store, itemId('s'), { rect: rect(r.x, r.y, inches(18), r.h) });
    expect(bracketXs(shelf(store))).toEqual([inches(2), inches(16)]);
    // 50"..68": a and b are on it; c (70"..75") is not.
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b'] });
    expect(at(store, 'c')).toEqual([70, 40]);
    expect(labels(store)).toEqual(['Resize Shelf s']);
    expectValid(docOf(store));
    store.getState().undo();
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(bracketXs(shelf(store))).toEqual([inches(4), inches(32)]);
  });

  it('the shelf’s gap and brackets are style: they change on a locked shelf, its place does not', () => {
    const { store } = setup();
    setItemsLocked(store, ['s'], true);
    const r = shelf(store).rect;
    updateItem(store, itemId('s'), { rect: rect(r.x + 16, r.y, r.w, r.h), childGap: inches(3) });
    expect(shelf(store)).toMatchObject({ childGap: inches(3), rect: r });
    expect(labels(store).at(-1)).toBe('Change Shelf s');
  });
});

describe('a locked shelf', () => {
  it('does not move, and neither do its children: named, dragged, nudged or typed', () => {
    const { store, ui } = setup();
    setItemsLocked(store, ['s'], true);
    const before = docOf(store);
    expect(movePieces(store, ['s', 'a', 'b'], { x: 32, y: 32 }, PLANNING)).toEqual([]);
    expect(drag(store, ['a'], 'a', { x: 64, y: 64 }).filter((effect) => effect.type === 'move')).toEqual([]);
    expect(drag(store, ['s'], 's', { x: 64, y: 64 }).filter((effect) => effect.type === 'move')).toEqual([]);
    select(ui, 'a', 's');
    expect(nudgeSelection(store, ui, { x: 16, y: 0 }, PLANNING)).toBe(false);
    updateItem(store, itemId('a'), { rect: rect(inches(52), inches(60), inches(5), inches(7)) });
    moveItem(store, itemId('b'), { x: inches(10), y: inches(10) });
    rotatePieces(store, ['c']);
    expect(docOf(store).items).toBe(before.items);
    // The scene shows why: the children are locked along with their carrier.
    const scene = sceneOf(docOf(store), PLANNING);
    expect(scene.pieces.filter((p) => p.kind === 'item').map((p) => [p.id, p.locked, p.carrier ?? null, p.carrierLocked ?? null])).toEqual([
      ['s', true, null, null],
      ['a', true, 's', true],
      ['b', true, 's', true],
      ['c', true, 's', true],
      ['loose', false, null, null],
    ]);
    // Delete leaves them all; the rest of the selection still moves.
    select(ui, 's', 'a', 'loose');
    expect(movePieces(store, ['s', 'a', 'loose'], { x: 16, y: 0 }, PLANNING)).toEqual(['loose']);
    select(ui, 's', 'a');
    expect(deleteSelection(store, ui, PLANNING)).toBe(false);
  });
});

describe('removing a shelf re-runs the shelf rule (m12)', () => {
  /** Shelves `s` (50"..86") and `t` (86"..122") end to end, tops at 40", and frame `x` (83"..89") half on each: `s` has it. */
  function endToEnd(): { store: DocStore; ui: UiStore } {
    const made = setup(withItems(shelfWall(), [shelfAt('t', 86, 40), frameAt('x', 83, 40, 6, 7)]));
    expect(parentsOf(docOf(made.store), ['x'])).toEqual(['s']);
    return made;
  }
  const expectOnT = (store: DocStore): void => {
    expect(parentsOf(docOf(store), ['x', 'a', 'b', 'c'])).toEqual(['t', null, null, null]);
    expect(childIdsOf(docOf(store))).toEqual({ t: ['x'] });
    expectValid(docOf(store));
    // The surviving shelf takes it along.
    expect(movePieces(store, ['t'], { x: 0, y: inches(5) }, PLANNING)).toEqual(['t', 'x']);
    expect(at(store, 'x')).toEqual([83, 45]);
  };

  it('the inspector’s Remove: a piece the other shelf also holds goes to it, in the same undo step', () => {
    const { store } = endToEnd();
    const before = docOf(store);
    removeItem(store, itemId('s'));
    expect(labels(store)).toEqual(['Remove Shelf s']);
    expectOnT(store);
    store.getState().undo();
    store.getState().undo();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
  });

  it('Delete', () => {
    const { store, ui } = endToEnd();
    select(ui, 's');
    expect(deleteSelection(store, ui, PLANNING)).toBe(true);
    expectOnT(store);
  });

  it('removing a group with the shelf in it', () => {
    const { store, ui } = endToEnd();
    select(ui, 's', 'loose');
    groupSelection(store, ui, () => 'g');
    removeGroup(store, ui, 'g' as GroupId);
    expect(docOf(store).items[itemId('s')]).toBeUndefined();
    expectOnT(store);
  });
});

describe('the scene and the drag', () => {
  it('marks the shelf, and each child with the unit that carries it', () => {
    const scene = sceneOf(shelfWall(), PLANNING);
    expect(scene.pieces.find((p) => p.id === 's')).toMatchObject({ shelf: true, locked: false });
    expect(scene.pieces.find((p) => p.id === 'a')).toMatchObject({ carrier: 's', carrierLocked: false, locked: false });
    expect(scene.pieces.find((p) => p.id === 'loose')?.carrier).toBeUndefined();
  });

  it('a shelf in a group is carried by the group, and so are its children', () => {
    const { store, ui } = setup();
    select(ui, 's', 'loose');
    const grouped = groupSelection(store, ui, () => 'g');
    expect(grouped.ok).toBe(true);
    const scene = sceneOf(docOf(store), PLANNING);
    expect(scene.pieces.find((p) => p.id === 's')?.unit).toBe('g');
    expect(scene.pieces.find((p) => p.id === 'b')).toMatchObject({ carrier: 'g' });
    const move = drag(store, ['g'], 's', { x: 32, y: 0 }).find((effect) => effect.type === 'move');
    if (move?.type !== 'move') throw new Error('no move');
    expect([...move.ids].sort()).toEqual(['a', 'b', 'c', 'loose', 's']);
    movePieces(store, ['g'], { x: 32, y: 0 }, PLANNING);
    expect(at(store, 'a')).toEqual([54, 40]);
    expect(at(store, 'loose')).toEqual([22, 60]);
    expect(labels(store).at(-1)).toBe('Move Group 1');
    expectValid(docOf(store));
  });

  it('dragging a child drags only the child', () => {
    const { store } = setup();
    const move = drag(store, ['b'], 'b', { x: 32, y: 0 }).find((effect) => effect.type === 'move');
    expect(move).toMatchObject({ type: 'move', ids: ['b'], delta: { x: 32, y: 0 } });
  });

  it('an Alt-drag of a shelf copies the shelf by name alone, and shows its children moving with it', () => {
    const { store, ui } = setup();
    const effects = drag(store, ['s', 'a'], 's', { x: 0, y: inches(20) }, true);
    expect(effects.filter((effect) => effect.type === 'duplicate')).toEqual([{ type: 'duplicate', ids: ['s'], delta: { x: 0, y: inches(20) } }]);
    duplicatePieces(store, ui, ['s'], { x: 0, y: inches(20) }, sequentialIds('copy'));
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'], copy1: ['copy2', 'copy3', 'copy4'] });
  });

  it('offers a shelf’s top to a dragged piece, but not while a shelf is what is dragged', () => {
    const scene = sceneOf(shelfWall(), PLANNING);
    const lines = (ids: string[]): number => {
      const ctx = snapContext(scene, ids, false);
      if (ctx === null) throw new Error('no context');
      let n = 0;
      for (let i = 0; i < ctx.index.y.n; i++) if (ctx.index.y.kind[i] === 8) n++;
      return n;
    };
    expect(lines(['loose'])).toBe(1);
    expect(lines([])).toBe(1);
    expect(lines(['s', 'a', 'b', 'c'])).toBe(0);
  });
});

describe('duplicating and deleting', () => {
  it('duplicating a shelf duplicates what is on it, onto the copy, as one undo step', () => {
    const { store, ui } = setup();
    const copies = duplicatePieces(store, ui, ['s'], { x: 0, y: inches(20) }, sequentialIds('copy'));
    expect(copies).toEqual(['copy1', 'copy2', 'copy3', 'copy4']);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'], copy1: ['copy2', 'copy3', 'copy4'] });
    expect(at(store, 'copy1')).toEqual([50, 59.25]);
    expect(['copy2', 'copy3', 'copy4'].map((id) => at(store, id))).toEqual([
      [52, 60],
      [60, 60],
      [70, 60],
    ]);
    // The copy of the shelf is what is selected: its pieces go with it.
    expect(ui.getState().selection).toEqual(['copy1']);
    expect(labels(store)).toEqual(['Duplicate Shelf s']);
    expectValid(docOf(store));
    store.getState().undo();
    expect(Object.keys(docOf(store).items).sort()).toEqual(['a', 'b', 'c', 'loose', 's']);
  });

  it('duplicating a locked shelf gives an unlocked copy with its children', () => {
    const { store, ui } = setup();
    setItemsLocked(store, ['s'], true);
    duplicatePieces(store, ui, ['s'], { x: 0, y: inches(20) }, sequentialIds('copy'));
    expect(docOf(store).items[itemId('copy1')]).toMatchObject({ locked: false, childIds: ['copy2', 'copy3', 'copy4'] });
    expectValid(docOf(store));
  });

  it('deleting a shelf leaves its children on the wall, unparented, where they were', () => {
    const { store, ui } = setup();
    select(ui, 's');
    expect(deleteSelection(store, ui, PLANNING)).toBe(true);
    expect(Object.keys(docOf(store).items).sort()).toEqual(['a', 'b', 'c', 'loose']);
    expect(parentsOf(docOf(store), ['a', 'b', 'c'])).toEqual([null, null, null]);
    expect(at(store, 'b')).toEqual([60, 40]);
    expect(labels(store)).toEqual(['Remove Shelf s']);
    expectValid(docOf(store));
    store.getState().undo();
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(parentsOf(docOf(store), ['a', 'b', 'c'])).toEqual(['s', 's', 's']);
    // The inspector's Remove does the same.
    removeItem(store, itemId('s'));
    expect(parentsOf(docOf(store), ['a', 'b', 'c'])).toEqual([null, null, null]);
    expectValid(docOf(store));
  });

  it('deleting a child takes it off its shelf’s list', () => {
    const { store, ui } = setup();
    select(ui, 'b');
    deleteSelection(store, ui, PLANNING);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'c'] });
    expectValid(docOf(store));
  });
});

describe('groups', () => {
  it('refuses to group a piece that is on a shelf, with a notice, and changes nothing', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'loose');
    expect(groupSelection(store, ui)).toMatchObject({ ok: false, reason: 'shelf-child' });
    expect(ui.getState().notice).toBe(GROUP_REFUSALS['shelf-child']);
    expect(store.getState().canUndo).toBe(false);
    expect(docOf(store).groups).toEqual({});
  });

  it('ungrouping a piece that stands on a shelf hands it to the shelf', () => {
    // `x` and `y` are grouped; `x` stands on the shelf's top edge but, being grouped, is not its child.
    const base = withItems(shelfWall(), [frameAt('x', 78, 40), frameAt('y', 100, 60)]);
    const { store, ui } = setup(base);
    // Lift x off, group it with y, and set it back down: grouped, it stays loose.
    movePieces(store, ['x'], { x: 0, y: 16 }, PLANNING);
    select(ui, 'x', 'y');
    groupSelection(store, ui, () => 'g');
    movePieces(store, ['g'], { x: 0, y: -16 }, PLANNING);
    expect(parentsOf(docOf(store), ['x'])).toEqual([null]);
    select(ui, 'g');
    expect(ungroupSelection(store, ui)).toBe(true);
    expect(parentsOf(docOf(store), ['x', 'y'])).toEqual(['s', null]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c', 'x'] });
    expectValid(docOf(store));
  });
});

describe('arranging pieces along the shelf', () => {
  const realEngine = (job: LayoutJob): Promise<LayoutOutcome> => Promise.resolve(handleRequest({ jobId: 1, ...job }, distribute));
  const SHELF = { kind: 'shelf', id: itemId('s') } as const;
  function session(doc: WallDoc = shelfWall()) {
    const { store, ui } = setup(doc);
    return { store, ui, run: createLayoutSession({ doc: store, ui, runLayout: realEngine, now: () => 0 }).run };
  }

  it('spaces the children at the shelf’s gap with their bottoms on its top, as one undo step', async () => {
    const { store, ui, run } = session();
    select(ui, 's');
    expect(await run(SHELF, 'row')).toBe('committed');
    expect(['a', 'b', 'c'].map((id) => at(store, id))).toEqual([
      [58.5, 40],
      [65.5, 40],
      [72.5, 40],
    ]);
    expect(at(store, 's')).toEqual([50, 39.25]);
    expect(at(store, 'loose')).toEqual([20, 60]);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(selectCollisions(docOf(store))).toEqual([]);
    expect(labels(store)).toEqual(['Arrange pieces along Shelf s']);
    // The shelf stays selected, the wall's own mode is untouched, and the outcome is filed under the shelf.
    expect(ui.getState().selection).toEqual(['s']);
    expect(docOf(store).zone.lastMode).toBeNull();
    expect(ui.getState().layout).toMatchObject({ status: 'done', groupId: 's', summary: { mode: 'row', pieces: 3, warnings: [] } });
    expectValid(docOf(store));

    store.getState().undo();
    expect(['a', 'b', 'c'].map((id) => at(store, id))).toEqual([
      [52, 40],
      [60, 40],
      [70, 40],
    ]);
    expect(store.getState().canUndo).toBe(false);
  });

  it('reports the overflow when they do not fit, and the smaller gap arranges and becomes the shelf’s gap in one step', async () => {
    // Three 11" frames on the 36" shelf: 1" too long at 2", and 1 1/2" fits.
    const doc = withItems(shelfWall(), []);
    const wide = ['a', 'b', 'c'].reduce((d, id, i) => ({ ...d, items: { ...d.items, [itemId(id)]: { ...(d.items[itemId(id)] as GalleryItem), rect: rect(inches(50 + i * 12), inches(40), inches(11), inches(7)) } } }), doc);
    const { store, ui, run } = session(wide);
    expect(await run(SHELF, 'row')).toBe('failed');
    const state = ui.getState().layout;
    if (state.status !== 'failed') throw new Error('expected a failure');
    expect(state).toMatchObject({ groupId: 's', failure: { reason: 'overflow', overflowW: inches(1), gapThatFits: 24, pieces: 3, gaps: { gap: inches(2) } } });
    expect(store.getState().canUndo).toBe(false);

    expect(await run(SHELF, 'row', { gap: sx(24) })).toBe('committed');
    expect(shelf(store).childGap).toBe(24);
    expect(['a', 'b', 'c'].map((id) => at(store, id)[0])).toEqual([50, 62.5, 75]);
    expect(selectCollisions(docOf(store))).toEqual([]);
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(shelf(store).childGap).toBe(inches(2));
  });

  it('says so when the shelf is locked or has nothing that can move', async () => {
    const locked = session();
    setItemsLocked(locked.store, ['s'], true);
    expect(await locked.run(SHELF, 'row')).toBe('nothing');
    expect(locked.ui.getState().layout).toMatchObject({ status: 'error', message: SHELF_LOCKED, groupId: 's' });
    const pinned = session();
    setItemsLocked(pinned.store, ['a', 'b', 'c'], true);
    expect(await pinned.run(SHELF, 'row')).toBe('nothing');
    expect(pinned.ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_ON_SHELF_TO_ARRANGE });
  });

  it('a whole-wall Grid moves the shelf and its children as one block, with no collisions after', async () => {
    const doc = withItems(shelfWall(), [frameAt('f1', 100, 20, 8, 10), frameAt('f2', 104, 22, 8, 10)]);
    const { store, ui, run } = session(doc);
    const offsets = (): number[][] => ['a', 'b', 'c'].map((id) => [at(store, id)[0] - at(store, 's')[0], at(store, id)[1] - at(store, 's')[1]]);
    const before = offsets();
    const shelfBefore = at(store, 's');
    expect(await run({ kind: 'wall' }, 'grid')).toBe('committed');
    expect(offsets()).toEqual(before);
    expect(at(store, 's')).not.toEqual(shelfBefore);
    expect(childIdsOf(docOf(store))).toEqual({ s: ['a', 'b', 'c'] });
    expect(selectCollisions(docOf(store))).toEqual([]);
    // The blocks are what is selected afterwards: the shelf, not the pieces on it.
    expect([...ui.getState().selection].sort()).toEqual(['f1', 'f2', 'loose', 's']);
    expect(store.getState().undoStack).toHaveLength(1);
    expectValid(docOf(store));
  });
});
