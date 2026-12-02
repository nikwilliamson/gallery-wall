import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame, createMirror } from '../../doc/defaults';
import { newFixtureId, newItemId, sequentialIds } from '../../doc/ids';
import { parseDoc } from '../../doc/schema';
import { createSampleDoc } from '../../doc/testing';
import type { FixtureId, ItemId, WallDoc } from '../../doc/types';
import { reduce, IDLE, type InteractionEffect, type InteractionEvent } from '../../interaction/machine';
import { sceneOf } from '../../interaction/scene';
import { PLANNING, EDITING_WALL, type WallEditAccess } from '../../interaction/selection';
import { COALESCE_WINDOW_MS, createDocStore, type DocStore } from '../docStore';
import { createUiStore, type UiStore } from '../uiStore';
import { removeItem, updateItem } from './items';
import {
  bringSelectionToFront,
  defaultDuplicateOffset,
  deleteSelection,
  duplicatePieces,
  duplicateSelection,
  moveItemToLayerRow,
  movePieces,
  nudgeSelection,
  rotatePieces,
  rotateSelection,
  selectAll,
  sendSelectionToBack,
  setItemsLocked,
  setMountFixed,
  toggleLockSelection,
} from './selection';

const id = (raw: string): ItemId => newItemId(() => raw);
const fid = (raw: string): FixtureId => newFixtureId(() => raw);

/**
 * Three 16 x 20 frames in a row at 20", 40" and 60" (`a`, `b`, `c`), `b` locked; a switch
 * and a door. A clock the test winds by hand drives coalescing.
 */
function setup(): { store: DocStore; ui: UiStore; wait: (ms: number) => void } {
  const doc = createEmptyDoc();
  for (const [name, x] of [
    ['a', 20],
    ['b', 40],
    ['c', 60],
  ] as const) {
    const frame = createFrame(rect(inches(x), inches(40), inches(16), inches(20)), { id: id(name), label: `Frame ${name}`, locked: name === 'b' });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  doc.fixtures[fid('switch')] = { type: 'fixture', id: 'switch', label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(100), inches(46), 44, 72) };
  doc.fixtures[fid('door')] = { type: 'door', id: 'door', label: 'Door', x: inches(110), width: inches(30), height: inches(80), casingWidth: inches(2) };
  let ms = 0;
  return { store: createDocStore(doc, { nowMs: () => ms }), ui: createUiStore(), wait: (by) => (ms += by) };
}

const docOf = (store: DocStore): WallDoc => store.getState().doc;
const xy = (store: DocStore, name: string): [number, number] => {
  const item = docOf(store).items[id(name)];
  return [item?.rect.x ?? NaN, item?.rect.y ?? NaN];
};
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const valid = (store: DocStore): void => expect(parseDoc(docOf(store))).toMatchObject({ ok: true });
const select = (ui: UiStore, ...ids: string[]): void => ui.getState().setSelection(ids as ItemId[]);

describe('movePieces', () => {
  it('moves several pieces by the same offset as one undo step', () => {
    const { store } = setup();
    expect(movePieces(store, ['a', 'c', 'switch'], { x: 32, y: -16 }, EDITING_WALL)).toEqual(['a', 'c', 'switch']);
    expect(xy(store, 'a')).toEqual([inches(22), inches(39)]);
    expect(xy(store, 'c')).toEqual([inches(62), inches(39)]);
    expect(docOf(store).fixtures[fid('switch')]).toMatchObject({ rect: { x: inches(102), y: inches(45) } });
    expect(labels(store)).toEqual(['Move 3 pieces']);
    valid(store);

    store.getState().undo();
    expect(xy(store, 'a')).toEqual([inches(20), inches(40)]);
    expect(xy(store, 'c')).toEqual([inches(60), inches(40)]);
    expect(docOf(store).fixtures[fid('switch')]).toMatchObject({ rect: { x: inches(100), y: inches(46) } });
    expect(store.getState().canUndo).toBe(false);
  });

  it('names a single piece in the undo label', () => {
    const { store } = setup();
    movePieces(store, ['a'], { x: 2, y: 0 }, EDITING_WALL);
    movePieces(store, ['switch'], { x: 2, y: 0 }, EDITING_WALL);
    expect(labels(store)).toEqual(['Move Frame a', 'Move Switch']);
  });

  it('skips locked items: the rest move and the locked one stays', () => {
    const { store } = setup();
    expect(movePieces(store, ['a', 'b', 'c'], { x: 32, y: 0 }, EDITING_WALL)).toEqual(['a', 'c']);
    expect(xy(store, 'b')).toEqual([inches(40), inches(40)]);
    expect(xy(store, 'a')).toEqual([inches(22), inches(40)]);
    expect(labels(store)).toEqual(['Move 2 pieces']);
  });

  it('commits nothing for only locked pieces, unknown ids, no ids or a zero offset', () => {
    const { store } = setup();
    expect(movePieces(store, ['b'], { x: 32, y: 0 }, EDITING_WALL)).toEqual([]);
    expect(movePieces(store, ['nope'], { x: 32, y: 0 }, EDITING_WALL)).toEqual([]);
    expect(movePieces(store, [], { x: 32, y: 0 }, EDITING_WALL)).toEqual([]);
    expect(movePieces(store, ['a'], { x: 0, y: 0 }, EDITING_WALL)).toEqual([]);
    expect(store.getState().canUndo).toBe(false);
  });

  it('slides a door along the floor only, and does not count a door asked to go straight up', () => {
    const { store } = setup();
    expect(movePieces(store, ['door', 'a'], { x: 16, y: 32 }, EDITING_WALL)).toEqual(['door', 'a']);
    expect(docOf(store).fixtures[fid('door')]).toMatchObject({ x: inches(111), height: inches(80) });
    expect(xy(store, 'a')).toEqual([inches(21), inches(42)]);
    expect(movePieces(store, ['door'], { x: 0, y: 32 }, EDITING_WALL)).toEqual([]);
    expect(labels(store)).toEqual(['Move 2 pieces']);
    valid(store);
  });
});

describe('a finished multi-drag', () => {
  /** Runs a drag through the machine and applies its effects the way the canvas does. */
  function drag(store: DocStore, ui: UiStore, pressed: string, dx: number, dy: number, alt = false, mode: WallEditAccess = EDITING_WALL): InteractionEffect[] {
    const events: InteractionEvent[] = [
      {
        type: 'down',
        screen: { x: 0, y: 0 },
        wall: { x: 0, y: 0 },
        target: { kind: 'piece', id: pressed },
        mods: { shift: false, toggle: false, alt },
        selection: ui.getState().selection,
        scene: sceneOf(docOf(store), mode),
      },
      { type: 'move', screen: { x: dx, y: -dy }, wall: { x: dx, y: dy } },
      { type: 'up' },
    ];
    let state = IDLE;
    const all: InteractionEffect[] = [];
    for (const event of events) {
      const next = reduce(state, event);
      state = next.state;
      for (const effect of next.effects) {
        all.push(effect);
        if (effect.type === 'select') ui.getState().setSelection(effect.ids as ItemId[]);
        else if (effect.type === 'move') movePieces(store, effect.ids, effect.delta, mode);
        else if (effect.type === 'duplicate') duplicatePieces(store, ui, effect.ids, effect.delta, sequentialIds('copy'));
      }
    }
    return all;
  }

  it('moves the unlocked pieces of the selection together in exactly one undo step', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b', 'c');
    drag(store, ui, 'a', 48, 32);
    expect(xy(store, 'a')).toEqual([inches(23), inches(42)]);
    expect(xy(store, 'c')).toEqual([inches(63), inches(42)]);
    // The locked frame in the selection did not move.
    expect(xy(store, 'b')).toEqual([inches(40), inches(40)]);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(ui.getState().selection).toEqual(['a', 'b', 'c']);
  });

  it('a drag that starts on the locked piece moves nothing', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b');
    drag(store, ui, 'b', 48, 32);
    expect(xy(store, 'a')).toEqual([inches(20), inches(40)]);
    expect(xy(store, 'b')).toEqual([inches(40), inches(40)]);
    expect(store.getState().canUndo).toBe(false);
  });

  it('in planning a wall feature selected with gallery pieces stays behind, and a drag from one moves nothing', () => {
    const { store, ui } = setup();
    const before = structuredClone(docOf(store).fixtures);
    select(ui, 'a', 'switch', 'door');
    expect(drag(store, ui, 'a', 48, 32, false, PLANNING)).toEqual([{ type: 'move', ids: ['a'], delta: { x: 48, y: 32 } }]);
    expect(xy(store, 'a')).toEqual([inches(23), inches(42)]);
    expect(docOf(store).fixtures).toEqual(before);
    expect(labels(store)).toEqual(['Move Frame a']);
    // Pressed on the switch itself: the drag is a marquee, and no move is committed.
    select(ui, 'a', 'switch');
    const effects = drag(store, ui, 'switch', 48, 32, false, PLANNING);
    expect(effects.every((e) => e.type === 'select')).toBe(true);
    expect(drag(store, ui, 'door', 48, 0, false, PLANNING).some((e) => e.type === 'move')).toBe(false);
    expect(docOf(store).fixtures).toEqual(before);
    expect(xy(store, 'a')).toEqual([inches(23), inches(42)]);
    expect(labels(store)).toEqual(['Move Frame a']);
    // An Alt-drag from one copies nothing either.
    expect(drag(store, ui, 'switch', 48, 32, true, PLANNING).some((e) => e.type === 'duplicate')).toBe(false);
    expect(Object.keys(docOf(store).items)).toEqual(['a', 'b', 'c']);
  });

  it('an Alt-drag leaves the originals, selects the copies and is one undo step', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'c');
    drag(store, ui, 'a', inches(4), inches(30), true);
    expect(xy(store, 'a')).toEqual([inches(20), inches(40)]);
    expect(ui.getState().selection).toEqual(['copy1', 'copy2']);
    expect(xy(store, 'copy1')).toEqual([inches(24), inches(70)]);
    expect(xy(store, 'copy2')).toEqual([inches(64), inches(70)]);
    expect(ui.getState().lastDuplicateOffset).toEqual({ x: inches(4), y: inches(30) });
    expect(labels(store)).toEqual(['Duplicate 2 pieces']);
    valid(store);
    store.getState().undo();
    expect(Object.keys(docOf(store).items)).toEqual(['a', 'b', 'c']);
  });
});

describe('wall features outside Edit wall', () => {
  it('movePieces leaves every fixture where it is and moves the rest', () => {
    const { store } = setup();
    const before = structuredClone(docOf(store).fixtures);
    expect(movePieces(store, ['a', 'switch', 'door'], { x: 32, y: -16 }, PLANNING)).toEqual(['a']);
    expect(movePieces(store, ['switch'], { x: 32, y: 0 }, PLANNING)).toEqual([]);
    expect(movePieces(store, ['door'], { x: 32, y: 0 }, PLANNING)).toEqual([]);
    expect(docOf(store).fixtures).toEqual(before);
    expect(labels(store)).toEqual(['Move Frame a']);
  });

  it('a nudge moves the gallery pieces and not the fixtures selected with them', () => {
    const { store, ui } = setup();
    const before = structuredClone(docOf(store).fixtures);
    select(ui, 'switch');
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, PLANNING)).toBe(false);
    select(ui, 'door', 'switch');
    expect(nudgeSelection(store, ui, { x: 16, y: 0 }, PLANNING)).toBe(false);
    expect(store.getState().canUndo).toBe(false);
    select(ui, 'a', 'switch', 'door');
    expect(nudgeSelection(store, ui, { x: 2, y: 16 }, PLANNING)).toBe(true);
    expect(xy(store, 'a')).toEqual([inches(20) + 2, inches(41)]);
    expect(docOf(store).fixtures).toEqual(before);
    expect(labels(store)).toEqual(['Nudge Frame a']);
  });

  it('a nudge is not held back by a fixture that stays put', () => {
    const { store, ui } = setup();
    // The door at the right would stop the set 2" on in Edit wall; in planning only the frame counts.
    select(ui, 'c', 'door');
    expect(nudgeSelection(store, ui, { x: inches(40), y: 0 }, PLANNING)).toBe(true);
    expect(xy(store, 'c')).toEqual([inches(100), inches(40)]);
    expect(docOf(store).fixtures[fid('door')]).toMatchObject({ x: inches(110) });
  });

  it('Delete removes the gallery pieces and leaves the fixtures, still selected', () => {
    const { store, ui } = setup();
    select(ui, 'switch');
    expect(deleteSelection(store, ui, PLANNING)).toBe(false);
    expect(store.getState().canUndo).toBe(false);
    select(ui, 'a', 'switch', 'door');
    expect(deleteSelection(store, ui, PLANNING)).toBe(true);
    expect(Object.keys(docOf(store).items)).toEqual(['b', 'c']);
    expect(Object.keys(docOf(store).fixtures)).toEqual(['switch', 'door']);
    expect(ui.getState().selection).toEqual(['switch', 'door']);
    expect(labels(store)).toEqual(['Remove Frame a']);
    valid(store);
  });

  it('the same calls move and remove them again once the wall is open for editing', () => {
    const { store, ui } = setup();
    select(ui, 'switch');
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL)).toBe(true);
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(true);
    expect(Object.keys(docOf(store).fixtures)).toEqual(['door']);
  });

  it('undo and redo of earlier fixture edits are not held back', () => {
    const { store, ui } = setup();
    select(ui, 'switch');
    nudgeSelection(store, ui, { x: 16, y: 0 }, EDITING_WALL);
    const moved = docOf(store).fixtures;
    // Back in planning: undo is history, not editing.
    store.getState().undo();
    expect(docOf(store).fixtures[fid('switch')]).toMatchObject({ rect: { x: inches(100) } });
    store.getState().redo();
    expect(docOf(store).fixtures).toEqual(moved);
  });
});

describe('nudgeSelection', () => {
  it('moves the movable selection by the step, one commit per press', () => {
    const { store, ui, wait } = setup();
    select(ui, 'a', 'c');
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL)).toBe(true);
    wait(COALESCE_WINDOW_MS + 1);
    expect(nudgeSelection(store, ui, { x: 0, y: 16 }, EDITING_WALL)).toBe(true);
    expect(xy(store, 'a')).toEqual([inches(20) + 2, inches(41)]);
    expect(xy(store, 'c')).toEqual([inches(60) + 2, inches(41)]);
    expect(labels(store)).toEqual(['Nudge 2 pieces', 'Nudge 2 pieces']);
    expect(store.getState().revision).toBe(2);
  });

  it('folds quick presses into one undo step', () => {
    const { store, ui, wait } = setup();
    select(ui, 'a');
    for (let n = 0; n < 5; n++) {
      nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL);
      wait(100);
    }
    expect(xy(store, 'a')).toEqual([inches(20) + 10, inches(40)]);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().revision).toBe(5);
    store.getState().undo();
    expect(xy(store, 'a')).toEqual([inches(20), inches(40)]);
  });

  it('folds a change of direction too, but not a change of selection or a pause', () => {
    const { store, ui, wait } = setup();
    select(ui, 'a');
    nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL);
    nudgeSelection(store, ui, { x: 0, y: -16 }, EDITING_WALL);
    expect(store.getState().undoStack).toHaveLength(1);
    select(ui, 'c');
    nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL);
    expect(store.getState().undoStack).toHaveLength(2);
    wait(COALESCE_WINDOW_MS + 1);
    nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL);
    expect(store.getState().undoStack).toHaveLength(3);
  });

  it('leaves locked pieces where they are', () => {
    const { store, ui } = setup();
    select(ui, 'b');
    expect(nudgeSelection(store, ui, { x: 16, y: 0 }, EDITING_WALL)).toBe(false);
    select(ui, 'a', 'b');
    expect(nudgeSelection(store, ui, { x: 16, y: 0 }, EDITING_WALL)).toBe(true);
    expect(xy(store, 'b')).toEqual([inches(40), inches(40)]);
    expect(xy(store, 'a')).toEqual([inches(21), inches(40)]);
    expect(labels(store)).toEqual(['Nudge Frame a']);
  });

  it('nudges fixtures, and does nothing with nothing selected', () => {
    const { store, ui } = setup();
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL)).toBe(false);
    select(ui, 'switch');
    expect(nudgeSelection(store, ui, { x: 0, y: 2 }, EDITING_WALL)).toBe(true);
    expect(docOf(store).fixtures[fid('switch')]).toMatchObject({ rect: { y: inches(46) + 2 } });
  });

  it('stops with 1" of the selection still on the wall', () => {
    const { store, ui } = setup();
    updateItem(store, id('a'), { rect: rect(-inches(14.875), inches(40), inches(16), inches(20)) });
    select(ui, 'a');
    // 1 1/8" is on the wall: one 1" nudge only gets 1/8" further.
    expect(nudgeSelection(store, ui, { x: -16, y: 0 }, EDITING_WALL)).toBe(true);
    expect(xy(store, 'a')[0]).toBe(-inches(15));
    expect(nudgeSelection(store, ui, { x: -16, y: 0 }, EDITING_WALL)).toBe(false);
    expect(xy(store, 'a')[0]).toBe(-inches(15));
  });
});

describe('locking', () => {
  it('locks and unlocks items as one step each, and skips fixtures', () => {
    const { store } = setup();
    setItemsLocked(store, ['a', 'b', 'c', 'switch'], true);
    expect(['a', 'b', 'c'].map((n) => docOf(store).items[id(n)]?.locked)).toEqual([true, true, true]);
    // `b` was locked already, so two changed.
    expect(labels(store)).toEqual(['Lock 2 pieces']);
    setItemsLocked(store, ['a'], false);
    expect(docOf(store).items[id('a')]?.locked).toBe(false);
    expect(labels(store)).toEqual(['Lock 2 pieces', 'Unlock Frame a']);
    setItemsLocked(store, ['a'], false);
    setItemsLocked(store, ['switch', 'nope'], true);
    expect(store.getState().undoStack).toHaveLength(2);
    valid(store);
    store.getState().undo();
    store.getState().undo();
    expect(['a', 'b', 'c'].map((n) => docOf(store).items[id(n)]?.locked)).toEqual([false, true, false]);
  });

  it('Cmd/Ctrl+L locks a mixed selection, and unlocks one that is all locked', () => {
    const { store, ui } = setup();
    expect(toggleLockSelection(store, ui)).toBe(false);
    select(ui, 'a', 'b', 'switch');
    expect(toggleLockSelection(store, ui)).toBe(true);
    expect(docOf(store).items[id('a')]?.locked).toBe(true);
    expect(toggleLockSelection(store, ui)).toBe(true);
    expect([docOf(store).items[id('a')]?.locked, docOf(store).items[id('b')]?.locked]).toEqual([false, false]);
    select(ui, 'switch');
    expect(toggleLockSelection(store, ui)).toBe(false);
  });

  it('"already on the wall" locks when turned on, and leaves the lock alone when turned off (A-25)', () => {
    const { store } = setup();
    setMountFixed(store, id('a'), true);
    expect(docOf(store).items[id('a')]).toMatchObject({ mountFixed: true, locked: true });
    expect(store.getState().undoStack).toHaveLength(1);
    setMountFixed(store, id('a'), false);
    expect(docOf(store).items[id('a')]).toMatchObject({ mountFixed: false, locked: true });
    // Unlocked by hand, then turned off again: still unlocked.
    setMountFixed(store, id('a'), true);
    setItemsLocked(store, ['a'], false);
    setMountFixed(store, id('a'), false);
    expect(docOf(store).items[id('a')]).toMatchObject({ mountFixed: false, locked: false });
    setMountFixed(store, id('a'), false);
    setMountFixed(store, id('nope'), true);
    expect(store.getState().undoStack).toHaveLength(5);
    valid(store);
  });

  it('a locked piece is refused by every way of moving it, and still takes style edits', () => {
    const { store, ui } = setup();
    const at = xy(store, 'b');
    const size = docOf(store).items[id('b')]?.rect;
    select(ui, 'b');
    // A drag of it alone, a drag of a selection it is in, a nudge, and a typed position or size.
    movePieces(store, ['b'], { x: 32, y: 32 }, EDITING_WALL);
    movePieces(store, ['a', 'b'], { x: 32, y: 32 }, EDITING_WALL);
    nudgeSelection(store, ui, { x: 2, y: 0 }, EDITING_WALL);
    nudgeSelection(store, ui, { x: 0, y: -16 }, EDITING_WALL);
    updateItem(store, id('b'), { rect: rect(inches(1), inches(1), inches(16), inches(20)) });
    updateItem(store, id('b'), { rect: rect(at[0], at[1], inches(8), inches(10)) });
    expect(docOf(store).items[id('b')]?.rect).toEqual(size);
    expect(xy(store, 'b')).toEqual(at);
    // The Delete key leaves it too.
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(false);
    expect(docOf(store).items[id('b')]).toBeDefined();

    updateItem(store, id('b'), { frameColor: 'walnut', label: 'Hall print', rect: rect(0, 0, 160, 160) });
    expect(docOf(store).items[id('b')]).toMatchObject({ frameColor: 'walnut', label: 'Hall print', rect: size });
    valid(store);
  });
});

describe('duplicating', () => {
  it('the first Cmd/Ctrl+D puts the copy one piece-width plus the minimum gap to the right', () => {
    const { store, ui } = setup();
    select(ui, 'a');
    const minGap = docOf(store).constraints.minGap;
    expect(defaultDuplicateOffset(docOf(store), ['a'])).toEqual({ x: inches(16) + minGap, y: 0 });
    expect(duplicateSelection(store, ui, sequentialIds('copy'))).toEqual(['copy1']);
    expect(xy(store, 'copy1')).toEqual([inches(36) + minGap, inches(40)]);
    expect(ui.getState().selection).toEqual(['copy1']);
    expect(ui.getState().lastDuplicateOffset).toEqual({ x: inches(16) + minGap, y: 0 });
    expect(labels(store)).toEqual(['Duplicate Frame a']);
    valid(store);
  });

  it('for several pieces the default clears the whole selection', () => {
    const { store } = setup();
    // `a` to `c` span 20"..76".
    expect(defaultDuplicateOffset(docOf(store), ['a', 'c', 'switch'])).toEqual({ x: inches(56) + docOf(store).constraints.minGap, y: 0 });
    expect(defaultDuplicateOffset(docOf(store), ['switch'])).toEqual({ x: docOf(store).constraints.minGap, y: 0 });
  });

  it('repeating it keeps stepping by the same offset: four evenly spaced pieces', () => {
    const { store, ui } = setup();
    const ids = sequentialIds('copy');
    select(ui, 'a');
    // An Alt-drag sets the offset; three Cmd/Ctrl+D follow it.
    duplicatePieces(store, ui, ['a'], { x: inches(5), y: -inches(22) }, ids);
    for (let n = 0; n < 3; n++) duplicateSelection(store, ui, ids);
    const row = ['a', 'copy1', 'copy2', 'copy3', 'copy4'].map((name) => xy(store, name));
    expect(row).toEqual([0, 1, 2, 3, 4].map((n) => [inches(20 + 5 * n), inches(40 - 22 * n)]));
    expect(ui.getState().selection).toEqual(['copy4']);
    // One undo step per duplicate.
    expect(store.getState().undoStack).toHaveLength(4);
    store.getState().undo();
    expect(docOf(store).items[id('copy4')]).toBeUndefined();
    expect(docOf(store).items[id('copy3')]).toBeDefined();
    valid(store);
  });

  it('copies are unlocked, freshly labelled and directly above their originals; fixtures are left out', () => {
    const { store, ui } = setup();
    select(ui, 'switch', 'b', 'a');
    const copies = duplicateSelection(store, ui, sequentialIds('copy'));
    expect(copies).toEqual(['copy1', 'copy2']);
    expect(docOf(store).itemOrder).toEqual(['a', 'copy1', 'b', 'copy2', 'c']);
    expect(docOf(store).items[id('copy2')]).toMatchObject({ locked: false, label: 'Frame 2', frameColor: 'black' });
    expect(docOf(store).items[id('copy1')]).toMatchObject({ label: 'Frame 1' });
    expect(docOf(store).items[id('b')]?.locked).toBe(true);
    expect(Object.keys(docOf(store).fixtures)).toEqual(['switch', 'door']);
    expect(labels(store)).toEqual(['Duplicate 2 pieces']);
    valid(store);
  });

  it('does nothing with no item selected', () => {
    const { store, ui } = setup();
    expect(duplicateSelection(store, ui)).toEqual([]);
    select(ui, 'switch');
    expect(duplicateSelection(store, ui)).toEqual([]);
    expect(duplicatePieces(store, ui, ['door', 'nope'], { x: 2, y: 0 })).toEqual([]);
    expect(store.getState().canUndo).toBe(false);
    expect(ui.getState().lastDuplicateOffset).toBeNull();
    expect(ui.getState().selection).toEqual(['switch']);
  });
});

describe('deleteSelection', () => {
  it('removes every unlocked selected item and every selected fixture in one undo step', () => {
    const { store, ui } = setup();
    const before = structuredClone(docOf(store));
    select(ui, 'a', 'b', 'c', 'switch');
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(true);
    expect(Object.keys(docOf(store).items)).toEqual(['b']);
    expect(docOf(store).itemOrder).toEqual(['b']);
    expect(Object.keys(docOf(store).fixtures)).toEqual(['door']);
    // The locked piece stays, and stays selected.
    expect(ui.getState().selection).toEqual(['b']);
    expect(labels(store)).toEqual(['Remove 3 pieces']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).items).toEqual(before.items);
    expect(docOf(store).itemOrder).toEqual(before.itemOrder);
    expect(docOf(store).fixtures).toEqual(before.fixtures);
  });

  it('does nothing for an empty selection or only locked pieces', () => {
    const { store, ui } = setup();
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(false);
    select(ui, 'b');
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(false);
    expect(store.getState().canUndo).toBe(false);
  });

  it("the inspector's Remove still removes a locked piece", () => {
    const { store } = setup();
    removeItem(store, id('b'));
    expect(docOf(store).items[id('b')]).toBeUndefined();
    expect(labels(store)).toEqual(['Remove Frame b']);
  });

  it('keeps groups, shelves and hang-guide references consistent', () => {
    const store = createDocStore(createSampleDoc());
    const ui = createUiStore();
    // A grouped frame, the shelf with something on it, and the door the hang guide measures from.
    select(ui, 'item1', 'item5', 'fixture1', 'item4');
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(true);
    const doc = docOf(store);
    expect(doc.items[id('item1')]).toBeUndefined();
    expect(doc.items[id('item5')]).toBeUndefined();
    expect(doc.items[id('item6')]).toMatchObject({ parentId: null });
    expect(doc.hangGuide).toMatchObject({ reference: 'auto', overrides: {} });
    // item4 is the locked TV.
    expect(ui.getState().selection).toEqual(['item4']);
    valid(store);
  });
});

describe('z-order', () => {
  const mirror = createMirror(rect(0, 0, 160, 160), { id: id('d'), label: 'Mirror' });

  it('brings the selection to the front and sends it to the back, one step each', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'switch');
    expect(bringSelectionToFront(store, ui)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['b', 'c', 'a']);
    expect(bringSelectionToFront(store, ui)).toBe(false);
    select(ui, 'c', 'a');
    expect(sendSelectionToBack(store, ui)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['c', 'a', 'b']);
    expect(sendSelectionToBack(store, ui)).toBe(false);
    expect(labels(store)).toEqual(['Bring Frame a to front', 'Send 2 pieces to back']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).itemOrder).toEqual(['b', 'c', 'a']);
  });

  it('reorders a locked piece too: a lock pins position and size, not depth', () => {
    const { store, ui } = setup();
    select(ui, 'b');
    expect(bringSelectionToFront(store, ui)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['a', 'c', 'b']);
  });

  it('does nothing with no item selected', () => {
    const { store, ui } = setup();
    expect(bringSelectionToFront(store, ui)).toBe(false);
    select(ui, 'door');
    expect(sendSelectionToBack(store, ui)).toBe(false);
    expect(store.getState().canUndo).toBe(false);
  });

  it('a drag in the Layers panel puts a piece on the row it is dropped on, counting from the front', () => {
    const { store } = setup();
    store.getState().commit('Add', (draft) => {
      draft.items[mirror.id] = mirror;
      draft.itemOrder.push(mirror.id);
    });
    // Rows, front to back: d, c, b, a.
    expect(moveItemToLayerRow(store, id('a'), 0)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['b', 'c', 'd', 'a']);
    expect(moveItemToLayerRow(store, id('a'), 2)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['b', 'a', 'c', 'd']);
    expect(moveItemToLayerRow(store, id('a'), 2)).toBe(false);
    expect(moveItemToLayerRow(store, id('nope'), 0)).toBe(false);
    expect(labels(store)).toEqual(['Add', 'Reorder Frame a', 'Reorder Frame a']);
    valid(store);
  });
});

describe('selectAll', () => {
  it('selects every unlocked gallery item and no fixtures', () => {
    const { store, ui } = setup();
    select(ui, 'switch');
    selectAll(store, ui);
    expect(ui.getState().selection).toEqual(['a', 'c']);
  });
});

describe('rotating', () => {
  const item = (store: DocStore, name: string) => store.getState().doc.items[id(name)];

  it('turns a 16 x 20 into a 20 x 16 about its centre and flips rotation, as one step', () => {
    const { store } = setup();
    expect(rotatePieces(store, ['a'])).toEqual(['a']);
    expect(item(store, 'a')).toMatchObject({ rect: rect(inches(18), inches(42), inches(20), inches(16)), rotation: 90 });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Rotate Frame a']);
    rotatePieces(store, ['a']);
    expect(item(store, 'a')).toMatchObject({ rect: rect(inches(20), inches(40), inches(16), inches(20)), rotation: 0 });
    store.getState().undo();
    store.getState().undo();
    expect(item(store, 'a')).toMatchObject({ rect: rect(inches(20), inches(40), inches(16), inches(20)), rotation: 0 });
  });

  it('turns each unlocked piece about its own centre in one commit, skipping locked ones and fixtures', () => {
    const { store } = setup();
    expect(rotatePieces(store, ['a', 'b', 'c', 'switch', 'ghost'])).toEqual(['a', 'c']);
    expect(item(store, 'a')?.rect).toEqual(rect(inches(18), inches(42), inches(20), inches(16)));
    expect(item(store, 'c')?.rect).toEqual(rect(inches(58), inches(42), inches(20), inches(16)));
    expect(item(store, 'b')).toMatchObject({ rect: rect(inches(40), inches(40), inches(16), inches(20)), rotation: 0 });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Rotate 2 pieces']);
    store.getState().undo();
    expect(item(store, 'a')?.rotation).toBe(0);
    expect(item(store, 'c')?.rect).toEqual(rect(inches(60), inches(40), inches(16), inches(20)));
  });

  it('keeps a frame’s size preset, leaves hang points empty, and is not a step when nothing can turn', () => {
    const { store, ui } = setup();
    updateItem(store, id('a'), { sizePreset: '16x20' });
    rotatePieces(store, ['a']);
    expect(item(store, 'a')).toMatchObject({ sizePreset: '16x20', hangPoints: [] });
    const steps = store.getState().undoStack.length;
    expect(rotatePieces(store, ['b', 'switch'])).toEqual([]);
    expect(store.getState().undoStack).toHaveLength(steps);
    // The keyboard command: true while an item is selected, even if it is locked.
    ui.getState().setSelection([id('b')]);
    expect(rotateSelection(store, ui)).toBe(true);
    ui.getState().setSelection([fid('switch')]);
    expect(rotateSelection(store, ui)).toBe(false);
    ui.getState().setSelection([id('c')]);
    expect(rotateSelection(store, ui)).toBe(true);
    expect(item(store, 'c')?.rotation).toBe(90);
  });

  it('does not turn a shelf', () => {
    const store = createDocStore(createSampleDoc());
    expect(rotatePieces(store, ['item5'])).toEqual([]);
  });
});
