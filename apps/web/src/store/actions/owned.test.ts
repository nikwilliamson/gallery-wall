/** "I already have this": `setOwned`, and what "Already on the wall" does to it. */
import { describe, expect, it } from 'vitest';
import { parseDoc } from '../../doc/schema';
import { createSampleDoc } from '../../doc/testing';
import type { ItemId, WallDoc } from '../../doc/types';
import { createDocStore, type DocStore } from '../docStore';
import { setOwned } from './items';
import { setItemsLocked, setMountFixed } from './selection';

const id = (raw: string): ItemId => raw as ItemId;
// item1 frame (in group1), item2 canvas and item3 mirror (in group2, inside group1), item4 tv
// (locked, on the wall), item5 shelf with item6 on it, item7 frame.
const fresh = (): DocStore => createDocStore(createSampleDoc());
const docOf = (store: DocStore): WallDoc => store.getState().doc;
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const owned = (store: DocStore): string[] =>
  Object.values(docOf(store).items)
    .filter((item) => item.owned === true)
    .map((item) => item.id)
    .sort();
const valid = (store: DocStore): void => {
  expect(parseDoc(docOf(store))).toMatchObject({ ok: true });
};

describe('setOwned', () => {
  it('marks one piece, named in the undo label, and undo takes it back', () => {
    const store = fresh();
    const before = docOf(store);
    setOwned(store, ['item7'], true);
    expect(owned(store)).toEqual(['item7']);
    expect(labels(store)).toEqual(['Mark Frame as yours']);
    valid(store);
    store.getState().undo();
    expect(docOf(store)).toEqual({ ...before, updatedAt: expect.any(String) });
    expect('owned' in (docOf(store).items[id('item7')] ?? {})).toBe(false);
    store.getState().redo();
    expect(owned(store)).toEqual(['item7']);
  });

  it('marks several as one step, of mixed types', () => {
    const store = fresh();
    setOwned(store, ['item7', 'item3', 'item5'], true);
    expect(owned(store)).toEqual(['item3', 'item5', 'item7']);
    expect(labels(store)).toEqual(['Mark 3 pieces as yours']);
    store.getState().undo();
    expect(owned(store)).toEqual([]);
  });

  it('counts only the pieces that change, and is no step at all when none do', () => {
    const store = fresh();
    setOwned(store, ['item7'], true);
    setOwned(store, ['item7', 'item3', 'item5'], true);
    expect(labels(store)).toEqual(['Mark Frame as yours', 'Mark 2 pieces as yours']);
    setOwned(store, ['item7', 'item3'], true);
    setOwned(store, ['item1'], false);
    setOwned(store, ['nope', 'fixture1'], true);
    setOwned(store, [], true);
    expect(labels(store)).toHaveLength(2);
  });

  it('unmarks, leaving the piece as it was before it was ever marked', () => {
    const store = fresh();
    const before = docOf(store);
    setOwned(store, ['item7', 'item3'], true);
    setOwned(store, ['item7', 'item3', 'item1'], false);
    expect(labels(store)[1]).toBe('Mark 2 pieces as not yours');
    expect(docOf(store).items).toEqual(before.items);
    expect('owned' in (docOf(store).items[id('item3')] ?? {})).toBe(false);
    valid(store);
    store.getState().undo();
    expect(owned(store)).toEqual(['item3', 'item7']);
  });

  it('a group stands for every piece in it, nested groups included', () => {
    const store = fresh();
    setOwned(store, ['group1'], true);
    expect(owned(store)).toEqual(['item1', 'item2', 'item3']);
    expect(labels(store)).toEqual(['Mark 3 pieces as yours']);
    // A group and what is inside it named together: each piece once.
    setOwned(store, ['group1', 'item2', 'group2'], false);
    expect(owned(store)).toEqual([]);
    expect(labels(store)[1]).toBe('Mark 3 pieces as not yours');
    valid(store);
  });

  it('a shelf is only the shelf: what stands on it keeps its own answer', () => {
    const store = fresh();
    setOwned(store, ['item5'], true);
    expect(owned(store)).toEqual(['item5']);
    setOwned(store, ['item6'], true);
    setOwned(store, ['item5'], false);
    expect(owned(store)).toEqual(['item6']);
  });

  it('works on a locked piece and in a locked group: it is not a position or a size', () => {
    const store = fresh();
    expect(docOf(store).items[id('item4')]?.locked).toBe(true);
    setItemsLocked(store, ['group1'], true);
    setOwned(store, ['item4', 'item2'], true);
    expect(owned(store)).toEqual(['item2', 'item4']);
    valid(store);
  });
});

describe('"already on the wall" and owned', () => {
  it('turning it on marks the piece as owned in the same step, and undo takes back both', () => {
    const store = fresh();
    setMountFixed(store, id('item7'), true);
    expect(docOf(store).items[id('item7')]).toMatchObject({ mountFixed: true, locked: true, owned: true });
    expect(store.getState().undoStack).toHaveLength(1);
    valid(store);
    store.getState().undo();
    const back = docOf(store).items[id('item7')];
    expect(back).toMatchObject({ mountFixed: false, locked: false });
    expect(back?.owned).toBeUndefined();
  });

  it('turning it off leaves owned as it is', () => {
    const store = fresh();
    setMountFixed(store, id('item7'), true);
    setMountFixed(store, id('item7'), false);
    expect(docOf(store).items[id('item7')]).toMatchObject({ mountFixed: false, owned: true });
    // Marked as not yours by hand, then taken off the wall again: still not owned.
    setMountFixed(store, id('item7'), true);
    setOwned(store, ['item7'], false);
    setMountFixed(store, id('item7'), false);
    expect(docOf(store).items[id('item7')]?.owned).toBeUndefined();
  });

  it('a piece that was owned already stays owned', () => {
    const store = fresh();
    setOwned(store, ['item7'], true);
    setMountFixed(store, id('item7'), true);
    expect(docOf(store).items[id('item7')]).toMatchObject({ mountFixed: true, owned: true });
  });
});
