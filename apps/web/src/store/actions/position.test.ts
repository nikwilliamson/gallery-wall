import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../../doc/defaults';
import { newItemId, sequentialIds } from '../../doc/ids';
import { positionRefOf } from '../../doc/position';
import { createDoor, createFixtureFromPreset } from '../../doc/presets';
import { parseDoc } from '../../doc/schema';
import type { FixtureId, ItemId, WallDoc } from '../../doc/types';
import { EDITING_WALL } from '../../interaction/selection';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore } from '../uiStore';
import { addFixture, removeFixture } from './fixtures';
import { addItem, removeItem, updateItem } from './items';
import { setPositionRef } from './position';
import { deleteSelection, duplicatePieces, setItemsLocked } from './selection';

const id = (raw: string): ItemId => newItemId(() => raw);
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const docOf = (store: DocStore): WallDoc => store.getState().doc;
const valid = (store: DocStore): void => {
  expect(parseDoc(JSON.parse(JSON.stringify(docOf(store))))).toMatchObject({ ok: true });
};

const frame1 = createFrame(rect(inches(20), inches(40), inches(16), inches(20)), { id: id('a'), label: 'Frame 1' });
const frame2 = createFrame(rect(inches(50), inches(40), inches(16), inches(20)), { id: id('b'), label: 'Frame 2' });
const door = createDoor(inches(100), { id: 'door' });
const plate = createFixtureFromPreset('switch-single', { x: inches(90), y: inches(48) }, { id: 'plate' as FixtureId });

function setup(): DocStore {
  const store = createDocStore(createEmptyDoc());
  addItem(store, frame1);
  addItem(store, frame2);
  addFixture(store, door);
  addFixture(store, plate);
  return store;
}

describe('setPositionRef', () => {
  it('saves the choice for one object and one axis, as its own named undo step, moving nothing', () => {
    const store = setup();
    const before = docOf(store);
    const undoable = labels(store).length;
    setPositionRef(store, 'b', 'x', 'right');
    expect(docOf(store).positionRefs).toEqual({ b: { x: 'right' } });
    expect(labels(store).slice(undoable)).toEqual(['Measure Frame 2 from the right']);
    expect(docOf(store).items).toBe(before.items);
    expect(positionRefOf(docOf(store), 'a')).toEqual({ x: 'left', y: 'floor' });

    setPositionRef(store, 'b', 'y', 'ceiling');
    expect(docOf(store).positionRefs).toEqual({ b: { x: 'right', y: 'ceiling' } });
    valid(store);

    store.getState().undo();
    expect(docOf(store).positionRefs).toEqual({ b: { x: 'right' } });
    store.getState().undo();
    expect(docOf(store).positionRefs).toBeUndefined();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
    store.getState().redo();
    expect(docOf(store).positionRefs).toEqual({ b: { x: 'right' } });
  });

  it('names each choice in the undo label', () => {
    const store = setup();
    const from = labels(store).length;
    setPositionRef(store, 'a', 'x', 'center');
    setPositionRef(store, 'a', 'x', 'left');
    setPositionRef(store, 'a', 'y', 'center');
    setPositionRef(store, 'a', 'y', 'ceiling');
    setPositionRef(store, 'a', 'y', 'floor');
    setPositionRef(store, 'door', 'x', 'right');
    expect(labels(store).slice(from)).toEqual([
      'Measure Frame 1 by its center, from the left',
      'Measure Frame 1 from the left',
      'Measure Frame 1 by its center, from the floor',
      'Measure Frame 1 from the ceiling',
      'Measure Frame 1 from the floor',
      'Measure Door from the right',
    ]);
  });

  it('stores a default as nothing at all', () => {
    const store = setup();
    setPositionRef(store, 'a', 'x', 'right');
    setPositionRef(store, 'a', 'y', 'center');
    setPositionRef(store, 'a', 'x', 'left');
    expect(docOf(store).positionRefs).toEqual({ a: { y: 'center' } });
    setPositionRef(store, 'a', 'y', 'floor');
    expect(docOf(store).positionRefs).toBeUndefined();
    expect(Object.hasOwn(docOf(store), 'positionRefs')).toBe(false);
  });

  it('does nothing for the choice already made, or for an id that is not on the wall', () => {
    const store = setup();
    const from = labels(store).length;
    setPositionRef(store, 'a', 'x', 'left');
    setPositionRef(store, 'a', 'y', 'floor');
    setPositionRef(store, 'nope', 'x', 'right');
    setPositionRef(store, 'constructor', 'x', 'right');
    expect(labels(store)).toHaveLength(from);
    setPositionRef(store, 'a', 'x', 'right');
    setPositionRef(store, 'a', 'x', 'right');
    expect(labels(store)).toHaveLength(from + 1);
  });

  it('works on a locked piece and on fixtures', () => {
    const store = setup();
    setItemsLocked(store, ['a'], true);
    setPositionRef(store, 'a', 'x', 'center');
    setPositionRef(store, 'plate', 'y', 'center');
    expect(docOf(store).positionRefs).toEqual({ a: { x: 'center' }, plate: { y: 'center' } });
    expect(docOf(store).items[id('a')]?.rect).toEqual(frame1.rect);
    valid(store);
  });

  it('is kept when the object moves', () => {
    const store = setup();
    setPositionRef(store, 'a', 'x', 'right');
    updateItem(store, id('a'), { rect: rect(inches(30), inches(40), inches(16), inches(20)) });
    expect(positionRefOf(docOf(store), 'a')).toEqual({ x: 'right', y: 'floor' });
  });
});

describe('removing', () => {
  it('prunes a removed piece\'s reference in the same undo step', () => {
    const store = setup();
    setPositionRef(store, 'a', 'x', 'right');
    setPositionRef(store, 'b', 'y', 'center');
    const before = docOf(store);
    const steps = labels(store).length;
    removeItem(store, id('a'));
    expect(docOf(store).positionRefs).toEqual({ b: { y: 'center' } });
    expect(labels(store)).toHaveLength(steps + 1);
    valid(store);
    store.getState().undo();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
  });

  it('prunes a removed fixture\'s reference, and drops the table once it is empty', () => {
    const store = setup();
    setPositionRef(store, 'door', 'x', 'center');
    const before = docOf(store);
    removeFixture(store, 'door' as FixtureId);
    expect(Object.hasOwn(docOf(store), 'positionRefs')).toBe(false);
    store.getState().undo();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
    expect(docOf(store).positionRefs).toEqual({ door: { x: 'center' } });
  });

  it('prunes everything Delete removes, in its one step', () => {
    const store = setup();
    const ui = createUiStore();
    setPositionRef(store, 'a', 'x', 'right');
    setPositionRef(store, 'b', 'x', 'center');
    setPositionRef(store, 'plate', 'y', 'center');
    const before = docOf(store);
    ui.getState().setSelection(['a', 'plate'] as ItemId[]);
    expect(deleteSelection(store, ui, EDITING_WALL)).toBe(true);
    expect(docOf(store).positionRefs).toEqual({ b: { x: 'center' } });
    store.getState().undo();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
  });

  it('leaves a wall with no references as it was', () => {
    const store = setup();
    removeItem(store, id('a'));
    expect(Object.hasOwn(docOf(store), 'positionRefs')).toBe(false);
  });
});

describe('duplicating', () => {
  it('copies the original\'s reference to its copy, in the duplicate\'s one undo step', () => {
    const store = setup();
    const ui = createUiStore();
    setPositionRef(store, 'a', 'x', 'right');
    setPositionRef(store, 'a', 'y', 'ceiling');
    const before = docOf(store);
    const steps = labels(store).length;
    expect(duplicatePieces(store, ui, ['a', 'b'], { x: inches(2), y: 0 }, sequentialIds('copy'))).toEqual(['copy1', 'copy2']);
    expect(docOf(store).positionRefs).toEqual({ a: { x: 'right', y: 'ceiling' }, copy1: { x: 'right', y: 'ceiling' } });
    expect(positionRefOf(docOf(store), 'copy2')).toEqual({ x: 'left', y: 'floor' });
    expect(labels(store)).toHaveLength(steps + 1);
    valid(store);

    // The copy's reference is its own from then on.
    setPositionRef(store, 'copy1', 'x', 'center');
    expect(positionRefOf(docOf(store), 'a').x).toBe('right');
    store.getState().undo();
    store.getState().undo();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
  });
});
