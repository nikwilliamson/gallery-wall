import { describe, expect, it } from 'vitest';
import { pan } from '../canvas/viewport';
import { newGroupId, newItemId } from '../doc/ids';
import { createUiStore } from './uiStore';

describe('uiStore', () => {
  it('starts with no viewport, an empty selection and no entered group', () => {
    const { viewport, selection, enteredGroupId } = createUiStore().getState();
    expect(viewport).toBeNull();
    expect(selection).toEqual([]);
    expect(enteredGroupId).toBeNull();
  });

  it('sets and updates the viewport', () => {
    const store = createUiStore();
    store.getState().setViewport({ centre: { x: 10, y: 20 }, zoom: 2 });
    store.getState().updateViewport((vp) => pan(vp, 4, 0));
    expect(store.getState().viewport).toEqual({ centre: { x: 8, y: 20 }, zoom: 2 });
  });

  it('updateViewport does nothing before the first fit', () => {
    const store = createUiStore();
    store.getState().updateViewport((vp) => pan(vp, 4, 0));
    expect(store.getState().viewport).toBeNull();
  });

  it('does not notify when the viewport is unchanged', () => {
    const store = createUiStore();
    store.getState().setViewport({ centre: { x: 10, y: 20 }, zoom: 2 });
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().setViewport({ centre: { x: 10, y: 20 }, zoom: 2 });
    store.getState().updateViewport((vp) => vp);
    expect(calls).toBe(0);
  });

  it('holds the selection and entered group, and reset clears everything', () => {
    const store = createUiStore();
    const item = newItemId(() => 'item1');
    const group = newGroupId(() => 'group1');
    store.getState().setViewport({ centre: { x: 0, y: 0 }, zoom: 1 });
    store.getState().setSelection([item]);
    store.getState().setEnteredGroup(group);
    expect(store.getState().selection).toEqual([item]);
    expect(store.getState().enteredGroupId).toBe(group);

    store.getState().reset();
    expect(store.getState().viewport).toBeNull();
    expect(store.getState().selection).toEqual([]);
    expect(store.getState().enteredGroupId).toBeNull();
  });

  it('remembers which way up the library is turned, across a reset', () => {
    const store = createUiStore();
    expect(store.getState().libraryOrientation).toBe('portrait');
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().setLibraryOrientation('portrait');
    expect(calls).toBe(0);
    store.getState().setLibraryOrientation('landscape');
    store.getState().reset();
    expect(store.getState().libraryOrientation).toBe('landscape');
  });
});
