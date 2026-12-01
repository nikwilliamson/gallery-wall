import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../../doc/defaults';
import { newFixtureId, newItemId } from '../../doc/ids';
import type { ItemId } from '../../doc/types';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore, type UiStore } from '../uiStore';
import { alignSelection, distributeSelection } from './arrange';
import { bulkEdit } from './items';

const id = (raw: string): ItemId => newItemId(() => raw);

/** Four 8 x 10 frames: `a` (20, 30), `b` (40, 50), `c` (90, 40), `d` (120, 20); and a switch. */
function setup(locked: readonly string[] = []): { store: DocStore; ui: UiStore } {
  const doc = createEmptyDoc();
  for (const [name, x, y] of [
    ['a', 20, 30],
    ['b', 40, 50],
    ['c', 90, 40],
    ['d', 120, 20],
  ] as const) {
    const frame = createFrame(rect(inches(x), inches(y), inches(8), inches(10)), { id: id(name), label: `Frame ${name}`, locked: locked.includes(name) });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  const plate = newFixtureId(() => 'switch');
  doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(100), inches(70), 44, 72) };
  return { store: createDocStore(doc), ui: createUiStore() };
}

const select = (ui: UiStore, ...ids: string[]): void => ui.getState().setSelection(ids as ItemId[]);
const at = (store: DocStore, name: string): [number, number] => {
  const r = store.getState().doc.items[id(name)]?.rect;
  return [(r?.x ?? NaN) / 16, (r?.y ?? NaN) / 16];
};
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);

describe('alignSelection', () => {
  it('aligns to the selection’s bounds in one undo step', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b', 'c');
    expect(alignSelection(store, ui, 'top')).toBe(true);
    // The highest top is b's, at 60".
    expect([at(store, 'a'), at(store, 'b'), at(store, 'c')]).toEqual([
      [20, 50],
      [40, 50],
      [90, 50],
    ]);
    expect(labels(store)).toEqual(['Align 2 pieces top']);
    store.getState().undo();
    expect([at(store, 'a'), at(store, 'c')]).toEqual([
      [20, 30],
      [90, 40],
    ]);
  });

  it('aligns to the key object and leaves it where it is', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b', 'c');
    ui.getState().toggleKeyObject(id('c'));
    alignSelection(store, ui, 'left');
    expect([at(store, 'a'), at(store, 'b'), at(store, 'c')]).toEqual([
      [90, 30],
      [90, 50],
      [90, 40],
    ]);
    expect(labels(store)).toEqual(['Align 2 pieces left']);
    // The selection has not changed, so the key object is still set.
    expect(ui.getState().keyObjectId).toBe('c');
  });

  it('aligns one piece to the layout area by default, and to the wall when asked', () => {
    const { store, ui } = setup();
    select(ui, 'a');
    alignSelection(store, ui, 'center-x');
    // The area is 3"..141": center 72", so the 8" frame's left edge is at 68".
    expect(at(store, 'a')).toEqual([68, 30]);
    alignSelection(store, ui, 'bottom');
    expect(at(store, 'a')).toEqual([68, 3]);
    ui.getState().setAlignTarget('wall');
    alignSelection(store, ui, 'bottom');
    expect(at(store, 'a')).toEqual([68, 0]);
    alignSelection(store, ui, 'center-y');
    expect(at(store, 'a')).toEqual([68, 43]);
    expect(labels(store)).toEqual(['Align Frame a centre', 'Align Frame a bottom', 'Align Frame a bottom', 'Align Frame a middle']);
  });

  it('does not move a locked piece, and uses it as a reference', () => {
    const { store, ui } = setup(['a']);
    select(ui, 'a', 'b', 'c');
    alignSelection(store, ui, 'bottom');
    // a's bottom (30") is the lowest: the others come down to it.
    expect([at(store, 'a'), at(store, 'b'), at(store, 'c')]).toEqual([
      [20, 30],
      [40, 30],
      [90, 30],
    ]);
    alignSelection(store, ui, 'right');
    expect(at(store, 'a')).toEqual([20, 30]);
    expect([at(store, 'b'), at(store, 'c')]).toEqual([
      [90, 30],
      [90, 30],
    ]);
  });

  it('is not a step when nothing has to move, and not ours when it cannot apply', () => {
    const { store, ui } = setup(['a']);
    select(ui, 'a', 'b');
    ui.getState().toggleKeyObject(id('b'));
    // The only other piece is locked.
    expect(alignSelection(store, ui, 'left')).toBe(false);
    select(ui, 'switch');
    expect(alignSelection(store, ui, 'left')).toBe(false);
    select(ui, 'b', 'c');
    expect(alignSelection(store, ui, 'top')).toBe(true);
    expect(alignSelection(store, ui, 'top')).toBe(true);
    expect(labels(store)).toEqual(['Align Frame c top']);
  });
});

describe('distributeSelection', () => {
  it('distributes by gaps by default, in one undo step, leaving the outer pieces', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b', 'c', 'd');
    expect(distributeSelection(store, ui, 'x')).toBe(true);
    // Left edges 20, 40, 90, 120; 8" wide. 92" between the outer two less 16" is 76" over 3 gaps:
    // 25 3/8", 25 3/8", 25 1/4" on the 1/8" grid.
    expect([at(store, 'a'), at(store, 'b'), at(store, 'c'), at(store, 'd')]).toEqual([
      [20, 30],
      [53.375, 50],
      [86.75, 40],
      [120, 20],
    ]);
    expect(labels(store)).toEqual(['Distribute 2 pieces horizontally']);
    store.getState().undo();
    expect(at(store, 'b')).toEqual([40, 50]);
  });

  it('distributes by centers when the UI store says so, or when asked', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b', 'c', 'd');
    ui.getState().setDistributeBy('centers');
    distributeSelection(store, ui, 'y');
    // Bottoms 20 (d), 30 (a), 40 (c), 50 (b): already evenly spaced.
    expect(labels(store)).toEqual([]);
    distributeSelection(store, ui, 'x', 'gaps');
    expect(labels(store)).toEqual(['Distribute 2 pieces horizontally']);
    store.getState().undo();
    distributeSelection(store, ui, 'x');
    // Equal sizes: equal centers is equal gaps.
    expect(at(store, 'b')).toEqual([53.375, 50]);
  });

  it('distributes vertically', () => {
    const { store, ui } = setup();
    select(ui, 'a', 'b', 'd');
    distributeSelection(store, ui, 'y');
    // Bottoms 20 (d), 30 (a), 50 (b): a goes to 35.
    expect(at(store, 'a')).toEqual([20, 35]);
    expect(labels(store)).toEqual(['Distribute Frame a vertically']);
  });

  it('needs three unlocked pieces', () => {
    const { store, ui } = setup(['c']);
    select(ui, 'a', 'b');
    expect(distributeSelection(store, ui, 'x')).toBe(false);
    select(ui, 'a', 'b', 'c');
    expect(distributeSelection(store, ui, 'x')).toBe(false);
    select(ui, 'a', 'b', 'c', 'd');
    expect(distributeSelection(store, ui, 'x')).toBe(true);
    // c is left out and left alone: b goes midway between a and d.
    expect([at(store, 'b'), at(store, 'c')]).toEqual([
      [70, 50],
      [90, 40],
    ]);
  });
});

describe('bulkEdit', () => {
  it('sets a field on every selected piece in one undo step, locked ones too', () => {
    const { store } = setup(['b']);
    const result = bulkEdit(store, ['a', 'b', 'c', 'switch', 'ghost'], { field: 'frameColor', value: 'walnut' });
    expect(result).toMatchObject({ ok: true, label: 'Set frame colour on 3 pieces' });
    const items = store.getState().doc.items;
    expect(['a', 'b', 'c', 'd'].map((name) => items[id(name)]?.type === 'frame' && (items[id(name)] as { frameColor: string }).frameColor)).toEqual(['walnut', 'walnut', 'walnut', 'black']);
    expect(labels(store)).toEqual(['Set frame colour on 3 pieces']);
    store.getState().undo();
    expect(Object.values(store.getState().doc.items).every((item) => item.type === 'frame' && item.frameColor === 'black')).toBe(true);
  });

  it('commits nothing when the value would break a piece, or changes nothing', () => {
    const { store } = setup();
    const refused = bulkEdit(store, ['a', 'b'], { field: 'frameWidth', value: inches(4) });
    expect(refused).toEqual({ ok: false, broken: 2, message: 'Not applied: 2 of the 2 frames would be left with no opening' });
    expect(bulkEdit(store, ['a', 'b'], { field: 'frameColor', value: 'black' })).toMatchObject({ ok: true, updates: [] });
    expect(labels(store)).toEqual([]);
  });
});
