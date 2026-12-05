import { inches, rect } from '@salon/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newItemId } from '../doc/ids';
import type { AreaId, ItemId } from '../doc/types';
import { beginGesture } from '../interaction/gesture';
import { KEYMAP, type Command } from '../interaction/keymap';
import { runCommand, type CommandStores } from './commands';
import { createDocStore } from './docStore';
import { createUiStore } from './uiStore';
import { createWallEditStore } from '../wallEdit/wallEditStore';

const id = (raw: string): ItemId => newItemId(() => raw);

/** Frames `a`, `b` (locked) and `c`, and a switch. Planning: the wall is not open for editing. */
function setup(): CommandStores {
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
  const plate = newFixtureId(() => 'switch');
  doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(100), inches(46), 44, 72) };
  return { doc: createDocStore(doc), ui: createUiStore(), wallEdit: createWallEditStore() };
}

const select = (stores: CommandStores, ...ids: string[]): void => stores.ui.getState().setSelection(ids as ItemId[]);
const x = (stores: CommandStores, name: string): number => stores.doc.getState().doc.items[id(name)]?.rect.x ?? NaN;
const y = (stores: CommandStores, name: string): number => stores.doc.getState().doc.items[id(name)]?.rect.y ?? NaN;

describe('runCommand', () => {
  it('has an action for every command in the keymap', () => {
    const stores = setup();
    select(stores, 'a');
    for (const command of new Set<Command>(KEYMAP.map((b) => b.command))) {
      expect(() => runCommand(command, stores)).not.toThrow();
    }
  });

  it('arrows nudge by 1/8" and Shift+arrows by 1", up being up', () => {
    const stores = setup();
    select(stores, 'a');
    expect(runCommand('nudgeRight', stores)).toBe(true);
    expect(x(stores, 'a')).toBe(inches(20) + 2);
    runCommand('nudgeLeftFar', stores);
    expect(x(stores, 'a')).toBe(inches(19) + 2);
    runCommand('nudgeUp', stores);
    expect(y(stores, 'a')).toBe(inches(40) + 2);
    runCommand('nudgeDownFar', stores);
    expect(y(stores, 'a')).toBe(inches(39) + 2);
    runCommand('nudgeLeft', stores);
    runCommand('nudgeRightFar', stores);
    runCommand('nudgeDown', stores);
    runCommand('nudgeUpFar', stores);
    expect([x(stores, 'a'), y(stores, 'a')]).toEqual([inches(20), inches(40)]);
  });

  it('an arrow is the planner\'s whenever something is selected, and the browser\'s when nothing is', () => {
    const stores = setup();
    expect(runCommand('nudgeLeft', stores)).toBe(false);
    select(stores, 'b');
    // The locked piece does not move, but the key still does not scroll the page.
    expect(runCommand('nudgeLeft', stores)).toBe(true);
    expect(x(stores, 'b')).toBe(inches(40));
    expect(stores.doc.getState().canUndo).toBe(false);
  });

  it('undo and redo', () => {
    const stores = setup();
    select(stores, 'a');
    runCommand('nudgeRight', stores);
    expect(runCommand('undo', stores)).toBe(true);
    expect(x(stores, 'a')).toBe(inches(20));
    expect(runCommand('redo', stores)).toBe(true);
    expect(x(stores, 'a')).toBe(inches(20) + 2);
  });

  it('select all, then delete: locked pieces and unselected fixtures stay', () => {
    const stores = setup();
    expect(runCommand('selectAll', stores)).toBe(true);
    expect(stores.ui.getState().selection).toEqual(['a', 'c']);
    expect(runCommand('delete', stores)).toBe(true);
    expect(Object.keys(stores.doc.getState().doc.items)).toEqual(['b']);
    expect(Object.keys(stores.doc.getState().doc.fixtures)).toEqual(['switch']);
    expect(runCommand('delete', stores)).toBe(false);
  });

  it('duplicate, lock and z-order act on the selection', () => {
    const stores = setup();
    select(stores, 'a');
    expect(runCommand('duplicate', stores)).toBe(true);
    expect(stores.doc.getState().doc.itemOrder).toHaveLength(4);
    select(stores, 'a');
    expect(runCommand('toggleLock', stores)).toBe(true);
    expect(stores.doc.getState().doc.items[id('a')]?.locked).toBe(true);
    expect(runCommand('bringToFront', stores)).toBe(true);
    expect(stores.doc.getState().doc.itemOrder.at(-1)).toBe('a');
    expect(runCommand('bringToFront', stores)).toBe(false);
    expect(runCommand('sendToBack', stores)).toBe(true);
    expect(stores.doc.getState().doc.itemOrder[0]).toBe('a');
  });

  it('the align chords align the selection, and are ours whenever a gallery piece is selected', () => {
    const stores = setup();
    expect(runCommand('alignLeft', stores)).toBe(false);
    select(stores, 'a', 'c');
    expect(runCommand('alignRight', stores)).toBe(true);
    expect([x(stores, 'a'), x(stores, 'c')]).toEqual([inches(60), inches(60)]);
    expect(stores.doc.getState().undoStack.at(-1)?.label).toBe('Align Frame a right');
    // Only the locked piece: nothing to do, but the chord is still not the browser's.
    select(stores, 'b');
    expect(runCommand('alignTop', stores)).toBe(true);
    expect(y(stores, 'b')).toBe(inches(40));
    select(stores, 'switch');
    expect(runCommand('alignBottom', stores)).toBe(false);
    // One piece aligns to the layout area: its bottom is 3" up.
    select(stores, 'a');
    for (const command of ['alignCenter', 'alignMiddle', 'alignBottom'] as const) expect(runCommand(command, stores)).toBe(true);
    expect([x(stores, 'a'), y(stores, 'a')]).toEqual([inches(64), inches(3)]);
  });

  it('R rotates the selected items about their own centres, and is not ours with none selected', () => {
    const stores = setup();
    expect(runCommand('rotate', stores)).toBe(false);
    select(stores, 'a', 'b', 'c');
    expect(runCommand('rotate', stores)).toBe(true);
    const items = stores.doc.getState().doc.items;
    expect([items[id('a')]?.rect.w, items[id('b')]?.rect.w, items[id('c')]?.rect.w]).toEqual([inches(20), inches(16), inches(20)]);
    expect(stores.doc.getState().undoStack.at(-1)?.label).toBe('Rotate 2 pieces');
  });

  it('in planning no shortcut moves, removes, copies or otherwise changes a wall feature', () => {
    const stores = setup();
    const before = stores.doc.getState().doc;
    const every = [...new Set<Command>(KEYMAP.map((b) => b.command))].filter((c) => c !== 'undo' && c !== 'redo');
    // The switch alone: nothing at all happens to the wall.
    for (const command of every) {
      select(stores, 'switch');
      runCommand(command, stores);
    }
    expect(stores.doc.getState().doc).toBe(before);
    expect(stores.doc.getState().canUndo).toBe(false);
    // The switch with gallery pieces: they are moved, turned, copied and removed around it.
    for (const command of every) {
      select(stores, 'switch', 'a', 'c');
      runCommand(command, stores);
    }
    expect(stores.doc.getState().canUndo).toBe(true);
    expect(stores.doc.getState().doc.fixtures).toBe(before.fixtures);
    expect(stores.doc.getState().doc.positionRefs).toBe(before.positionRefs);
    // An arrow is still the planner's key, so the page does not scroll; Delete is left to the browser.
    select(stores, 'switch');
    expect(runCommand('nudgeLeft', stores)).toBe(true);
    expect(runCommand('delete', stores)).toBe(false);
  });

  it('in planning the arrows and Delete act on the gallery pieces of a mixed selection only', () => {
    const stores = setup();
    const plate = stores.doc.getState().doc.fixtures;
    select(stores, 'a', 'switch');
    runCommand('nudgeRightFar', stores);
    expect(x(stores, 'a')).toBe(inches(21));
    expect(stores.doc.getState().doc.fixtures).toEqual(plate);
    expect(runCommand('delete', stores)).toBe(true);
    expect(Object.keys(stores.doc.getState().doc.items)).toEqual(['b', 'c']);
    expect(stores.doc.getState().doc.fixtures).toEqual(plate);
    expect(stores.ui.getState().selection).toEqual(['switch']);
  });

  it('in Edit wall the arrows nudge a wall feature and Delete removes it; undo takes them back there, and not from planning (G5)', () => {
    const stores = setup();
    stores.wallEdit.getState().openEdit('features');
    select(stores, 'switch');
    expect(runCommand('nudgeRight', stores)).toBe(true);
    expect(Object.values(stores.doc.getState().doc.fixtures)[0]).toMatchObject({ rect: { x: inches(100) + 2 } });
    expect(runCommand('delete', stores)).toBe(true);
    expect(stores.doc.getState().doc.fixtures).toEqual({});
    // Closing Edit wall is not an undo step. In planning the wall's edits are out of Undo's reach: the key says why.
    stores.wallEdit.getState().close();
    expect(stores.doc.getState().undoStack.map((e) => e.label)).toEqual(['Nudge Switch', 'Remove Switch']);
    expect(runCommand('undo', stores)).toBe(true);
    expect(stores.doc.getState().doc.fixtures).toEqual({});
    expect(stores.ui.getState().notice).toBe('Open Room or Wall features to undo changes to the wall.');
    // With the wall open again both steps come back, and one goes on again.
    stores.wallEdit.getState().openEdit('features');
    runCommand('undo', stores);
    runCommand('undo', stores);
    expect(Object.values(stores.doc.getState().doc.fixtures)[0]).toMatchObject({ rect: { x: inches(100) } });
    runCommand('redo', stores);
    expect(Object.values(stores.doc.getState().doc.fixtures)[0]).toMatchObject({ rect: { x: inches(100) + 2 } });
  });

  it('Escape closes Edit wall, after a gesture and the selection have had their turn', () => {
    const stores = setup();
    stores.wallEdit.getState().openEdit('features');
    select(stores, 'switch');
    const cancel = vi.fn();
    beginGesture(cancel);
    expect(runCommand('escape', stores)).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stores.wallEdit.getState().open).toBe(true);
    expect(stores.ui.getState().selection).toEqual(['switch']);
    expect(runCommand('escape', stores)).toBe(true);
    expect(stores.ui.getState().selection).toEqual([]);
    expect(stores.wallEdit.getState().open).toBe(true);
    expect(runCommand('escape', stores)).toBe(true);
    expect(stores.wallEdit.getState().open).toBe(false);
    // Nothing left to do: the key is the browser's again. None of it was an undo step.
    expect(runCommand('escape', stores)).toBe(false);
    expect(stores.doc.getState().canUndo).toBe(false);
  });

  it('Escape cancels a gesture in flight first, and only then clears the selection', () => {
    const stores = setup();
    select(stores, 'a', 'c');
    const cancel = vi.fn();
    beginGesture(cancel);
    expect(runCommand('escape', stores)).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stores.ui.getState().selection).toEqual(['a', 'c']);
    expect(runCommand('escape', stores)).toBe(true);
    expect(stores.ui.getState().selection).toEqual([]);
    expect(runCommand('escape', stores)).toBe(false);
  });
});

describe('commands with an area selected', () => {
  /** The frames and switch above, with a layout area `left` round `a` (12"..48" x 30"..70"). */
  function withAnArea(): CommandStores {
    const stores = setup();
    const { doc } = stores.doc.getState();
    stores.doc.setState({ doc: withArea(doc, createArea(doc, 'layout', rect(inches(12), inches(30), inches(36), inches(40)), 'Left', () => 'left')) });
    stores.ui.getState().setSelection(['left' as AreaId]);
    return stores;
  }
  const areaRect = (stores: CommandStores) => stores.doc.getState().doc.areas['left' as AreaId]?.rect;

  it('the arrows nudge the area and nothing in it, presses in a row being one step, and keep it on the wall', () => {
    const stores = withAnArea();
    expect(runCommand('nudgeRightFar', stores)).toBe(true);
    runCommand('nudgeUp', stores);
    expect(areaRect(stores)).toMatchObject({ x: inches(13), y: inches(30) + 2 });
    expect(x(stores, 'a')).toBe(inches(20));
    expect(stores.doc.getState().undoStack.map((e) => e.label)).toEqual(['Nudge Left']);
    for (let i = 0; i < 20; i++) runCommand('nudgeLeftFar', stores);
    expect(areaRect(stores)).toMatchObject({ x: 0 });
  });

  it('Delete removes the area and leaves its pieces; Escape lets go of it', () => {
    const stores = withAnArea();
    expect(runCommand('delete', stores)).toBe(true);
    expect(stores.doc.getState().doc.areaOrder).toEqual([]);
    expect(Object.keys(stores.doc.getState().doc.items)).toEqual(['a', 'b', 'c']);
    expect(stores.ui.getState().selection).toEqual([]);
    expect(stores.doc.getState().undoStack.map((e) => e.label)).toEqual(['Remove Left']);
    const again = withAnArea();
    expect(runCommand('escape', again)).toBe(true);
    expect(again.ui.getState().selection).toEqual([]);
  });

  it('every command made for pieces passes the area by, and none of them throws', () => {
    const stores = withAnArea();
    const before = stores.doc.getState().doc;
    const pieceCommands: Command[] = ['duplicate', 'group', 'ungroup', 'toggleLock', 'rotate', 'bringToFront', 'sendToBack', 'alignLeft', 'alignCenter', 'alignRight', 'alignTop', 'alignMiddle', 'alignBottom'];
    for (const command of pieceCommands) {
      stores.ui.getState().setSelection(['left' as AreaId]);
      expect(() => runCommand(command, stores)).not.toThrow();
    }
    expect(stores.doc.getState().doc).toBe(before);
    expect(stores.doc.getState().canUndo).toBe(false);
    // R and the align chords are left to the browser: nothing here is a gallery piece.
    expect(runCommand('rotate', stores)).toBe(false);
    expect(runCommand('alignLeft', stores)).toBe(false);
  });

  it('Select all picks the pieces and never the area', () => {
    const stores = withAnArea();
    runCommand('selectAll', stores);
    expect(stores.ui.getState().selection).toEqual(['a', 'c']);
  });
});

describe('while a pointer gesture is in flight (G1)', () => {
  const DOC_COMMANDS: Command[] = ['undo', 'redo', 'delete', 'nudgeRight', 'nudgeUpFar', 'duplicate', 'group', 'ungroup', 'rotate', 'toggleLock', 'alignLeft', 'bringToFront', 'sendToBack', 'selectAll'];

  it('no keyboard command changes the document or the selection, and the key is still ours', () => {
    const stores = setup();
    // One step to undo and one to redo.
    select(stores, 'a');
    runCommand('nudgeRight', stores);
    stores.doc.getState().commit('Rename wall', (d) => {
      d.name = 'Hall';
    });
    stores.doc.getState().undo();
    select(stores, 'a', 'c');
    const before = stores.doc.getState();
    const end = beginGesture(() => {});
    try {
      for (const command of DOC_COMMANDS) {
        expect(runCommand(command, stores), command).toBe(true);
        expect(stores.doc.getState().doc, command).toBe(before.doc);
        expect(stores.doc.getState().revision, command).toBe(before.revision);
        expect(stores.doc.getState().undoStack, command).toBe(before.undoStack);
        expect(stores.doc.getState().redoStack, command).toBe(before.redoStack);
        expect(stores.ui.getState().selection, command).toEqual(['a', 'c']);
      }
    } finally {
      end();
    }
    // Once the gesture is over the same keys work again.
    runCommand('undo', stores);
    expect(stores.doc.getState().undoStack).toHaveLength(0);
    runCommand('redo', stores);
    runCommand('redo', stores);
    expect(stores.doc.getState().doc.name).toBe('Hall');
  });
});

describe('the shortcuts command', () => {
  it('opens the keyboard shortcuts dialog and changes nothing on the wall', () => {
    const stores = setup();
    select(stores, 'a');
    const before = stores.doc.getState().doc;
    expect(runCommand('showShortcuts', stores)).toBe(true);
    expect(stores.ui.getState().shortcutsOpen).toBe(true);
    expect(stores.doc.getState().doc).toBe(before);
    expect(stores.ui.getState().selection).toEqual(['a']);
  });
});
