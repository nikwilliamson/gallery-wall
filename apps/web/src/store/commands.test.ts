import { inches, rect } from '@salon/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newItemId } from '../doc/ids';
import type { ItemId } from '../doc/types';
import { beginGesture } from '../interaction/gesture';
import { KEYMAP, type Command } from '../interaction/keymap';
import { runCommand, type CommandStores } from './commands';
import { createDocStore } from './docStore';
import { createUiStore } from './uiStore';

const id = (raw: string): ItemId => newItemId(() => raw);

/** Frames `a`, `b` (locked) and `c`, and a switch. */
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
  return { doc: createDocStore(doc), ui: createUiStore() };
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
