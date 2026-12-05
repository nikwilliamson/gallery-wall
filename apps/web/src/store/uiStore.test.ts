import { describe, expect, it } from 'vitest';
import { pan } from '../canvas/viewport';
import { EMPTY_FILTER } from '../doc/catalog';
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
    store.getState().setFill({ status: 'running', since: 0, scopeKey: 'wall' });
    expect(store.getState().selection).toEqual([item]);
    expect(store.getState().enteredGroupId).toBe(group);

    store.getState().reset();
    expect(store.getState().viewport).toBeNull();
    expect(store.getState().selection).toEqual([]);
    expect(store.getState().enteredGroupId).toBeNull();
    expect(store.getState().fill).toEqual({ status: 'idle' });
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

  it('the frame tab and the catalogue filter are preferences: reset keeps them', () => {
    const store = createUiStore();
    expect(store.getState().libraryFrameTab).toBe('real');
    expect(store.getState().catalogFilter).toEqual(EMPTY_FILTER);
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().setLibraryFrameTab('real');
    expect(calls).toBe(0);
    store.getState().setLibraryFrameTab('any');
    const filter = { ...EMPTY_FILTER, families: ['Black' as const], text: 'abel' };
    store.getState().setCatalogFilter(filter);
    expect(calls).toBe(2);
    store.getState().setCatalogFilter(filter);
    expect(calls).toBe(2);
    store.getState().reset();
    expect(store.getState().libraryFrameTab).toBe('any');
    expect(store.getState().catalogFilter).toEqual(filter);
  });

  it('remembers the finish chosen on a product for the session: reset keeps it', () => {
    const store = createUiStore();
    expect(store.getState().chosenFinishes).toEqual({});
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().chooseFinish('Pottery Barn\u0000Wood Gallery Frames', 'dark-walnut');
    store.getState().chooseFinish('Pottery Barn\u0000Wood Gallery Frames', 'dark-walnut');
    expect(calls).toBe(1);
    store.getState().chooseFinish('IKEA\u0000RÖDALM frame', 'red');
    store.getState().reset();
    expect(store.getState().chosenFinishes).toEqual({ 'Pottery Barn\u0000Wood Gallery Frames': 'dark-walnut', 'IKEA\u0000RÖDALM frame': 'red' });
  });

  it('keeps the selection in the order it was picked, each id once, and does not notify for the same one again', () => {
    const store = createUiStore();
    const [a, b, c] = ['a', 'b', 'c'].map((raw) => newItemId(() => raw));
    if (a === undefined || b === undefined || c === undefined) throw new Error('unreachable');
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().setSelection([c, a, b, a]);
    expect(store.getState().selection).toEqual([c, a, b]);
    store.getState().setSelection([c, a, b]);
    expect(calls).toBe(1);
    store.getState().setSelection([a, b, c]);
    expect(store.getState().selection).toEqual([a, b, c]);
    expect(calls).toBe(2);
    store.getState().setSelection([]);
    store.getState().setSelection([]);
    expect(calls).toBe(3);
  });

  it('remembers the last duplicate offset until the wall is reset', () => {
    const store = createUiStore();
    expect(store.getState().lastDuplicateOffset).toBeNull();
    const offset = { x: 288, y: -32 };
    store.getState().setLastDuplicateOffset(offset);
    expect(store.getState().lastDuplicateOffset).toEqual(offset);
    expect(store.getState().lastDuplicateOffset).not.toBe(offset);
    store.getState().reset();
    expect(store.getState().lastDuplicateOffset).toBeNull();
  });
});

describe('uiStore: key object and arrange preferences', () => {
  const a = newItemId(() => 'a');
  const b = newItemId(() => 'b');
  const c = newItemId(() => 'c');

  it('starts with no key object, aligning one piece to the layout area and distributing by gaps', () => {
    expect(createUiStore().getState()).toMatchObject({ keyObjectId: null, alignTarget: 'area', distributeBy: 'gaps' });
  });

  it('toggles the key object among several selected pieces', () => {
    const store = createUiStore();
    store.getState().setSelection([a, b, c]);
    store.getState().toggleKeyObject(b);
    expect(store.getState().keyObjectId).toBe(b);
    store.getState().toggleKeyObject(a);
    expect(store.getState().keyObjectId).toBe(a);
    store.getState().toggleKeyObject(a);
    expect(store.getState().keyObjectId).toBeNull();
  });

  it('ignores a key object that is not selected, or the only piece selected', () => {
    const store = createUiStore();
    store.getState().setSelection([a, b]);
    store.getState().toggleKeyObject(c);
    expect(store.getState().keyObjectId).toBeNull();
    store.getState().setSelection([a]);
    store.getState().toggleKeyObject(a);
    expect(store.getState().keyObjectId).toBeNull();
  });

  it('drops the key object when the selection changes, and keeps it when it does not', () => {
    const store = createUiStore();
    store.getState().setSelection([a, b, c]);
    store.getState().toggleKeyObject(b);
    store.getState().setSelection([a, b, c]);
    expect(store.getState().keyObjectId).toBe(b);
    store.getState().setSelection([a, b]);
    expect(store.getState().keyObjectId).toBeNull();
    store.getState().toggleKeyObject(b);
    store.getState().setSelection([]);
    expect(store.getState().keyObjectId).toBeNull();
  });

  it('keeps the arrange preferences through a reset, and clears the key object', () => {
    const store = createUiStore();
    store.getState().setAlignTarget('wall');
    store.getState().setDistributeBy('centers');
    store.getState().setSelection([a, b]);
    store.getState().toggleKeyObject(a);
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().setAlignTarget('wall');
    store.getState().setDistributeBy('centers');
    expect(calls).toBe(0);
    store.getState().reset();
    expect(store.getState()).toMatchObject({ keyObjectId: null, alignTarget: 'wall', distributeBy: 'centers', selection: [] });
  });
});

describe('uiStore: the notice and the entered group', () => {
  it('holds a notice until the selection changes or it is cleared, and a reset drops it', () => {
    const ui = createUiStore();
    expect(ui.getState().notice).toBeNull();
    ui.getState().setNotice('Groups nest one level deep');
    expect(ui.getState().notice).toBe('Groups nest one level deep');
    // The same selection again is not a change.
    ui.getState().setSelection([]);
    expect(ui.getState().notice).toBe('Groups nest one level deep');
    ui.getState().setSelection(['a' as never]);
    expect(ui.getState().notice).toBeNull();
    ui.getState().setNotice('again');
    ui.getState().setNotice(null);
    expect(ui.getState().notice).toBeNull();
    ui.getState().setNotice('once more');
    ui.getState().reset();
    expect(ui.getState().notice).toBeNull();
  });

  it('does not notify when the notice or the entered group is set to what it already is', () => {
    const ui = createUiStore();
    let calls = 0;
    ui.subscribe(() => calls++);
    ui.getState().setNotice(null);
    ui.getState().setEnteredGroup(null);
    expect(calls).toBe(0);
    ui.getState().setEnteredGroup('g' as never);
    ui.getState().setEnteredGroup('g' as never);
    ui.getState().setNotice('x');
    ui.getState().setNotice('x');
    expect(calls).toBe(2);
    expect(ui.getState().enteredGroupId).toBe('g');
  });

  it('a group can be the key object', () => {
    const ui = createUiStore();
    ui.getState().setSelection(['g' as never, 'a' as never]);
    ui.getState().toggleKeyObject('g' as never);
    expect(ui.getState().keyObjectId).toBe('g');
  });
});
