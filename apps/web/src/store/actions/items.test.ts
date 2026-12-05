import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { BulkChange } from '../../doc/bulk';
import { buildCatalog, type CatalogEntry } from '../../doc/catalog';
import { createCanvas, createEmptyDoc, createFrame, createMirror, createTv } from '../../doc/defaults';
import { inventoryRows } from '../../doc/inventory';
import { inventory } from '../../doc/inventoryData';
import { newItemId, sequentialIds } from '../../doc/ids';
import { productFrameItem } from '../../doc/product';
import { parseDoc } from '../../doc/schema';
import { createSampleDoc } from '../../doc/testing';
import type { FrameItem, GroupId, ItemId, ProductRef, WallDoc } from '../../doc/types';
import { productPiece, wallObjectPiece } from '../../doc/library';
import { buildWallObjects } from '../../doc/wallObjects';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore } from '../uiStore';
import { alignSelection } from './arrange';
import { groupSelection } from './groups';
import { addItem, addItems, addLibraryPiece, addScannedFrames, bulkEdit, moveItem, placeLibraryPiece, removeItem, setOwned, updateItem } from './items';
import { duplicatePieces, rotatePieces, setItemsLocked } from './selection';

const id = (raw: string): ItemId => newItemId(() => raw);
const gid = (raw: string): GroupId => raw as GroupId;
const fresh = (): DocStore => createDocStore(createEmptyDoc());
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const docOf = (store: DocStore): WallDoc => store.getState().doc;
const valid = (store: DocStore): void => {
  expect(parseDoc(docOf(store))).toMatchObject({ ok: true });
};

const frame = createFrame(rect(inches(20), inches(40), inches(16), inches(20)), { id: id('frame'), label: 'Frame 1', sizePreset: '16x20' });
const canvas = createCanvas(rect(inches(50), inches(40), inches(12), inches(16)), { id: id('canvas'), label: 'Canvas 1' });
const mirror = createMirror(rect(inches(80), inches(40), inches(24), inches(24)), { id: id('mirror'), label: 'Mirror 1', shape: 'round' });

function withAll(): DocStore {
  const store = fresh();
  for (const item of [frame, canvas, mirror]) addItem(store, item);
  return store;
}

describe('addItems', () => {
  it('adds several at once, front of the z-order in the order given, as one undo step', () => {
    const store = fresh();
    addItem(store, frame);
    expect(addItems(store, [canvas, mirror], 'Add 2 pieces')).toEqual(['canvas', 'mirror']);
    expect(docOf(store).itemOrder).toEqual(['frame', 'canvas', 'mirror']);
    expect(labels(store)).toEqual(['Add Frame 1', 'Add 2 pieces']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).itemOrder).toEqual(['frame']);
    expect(Object.keys(docOf(store).items)).toEqual(['frame']);
    store.getState().redo();
    expect(docOf(store).items).toEqual({ frame, canvas, mirror });
  });

  it('skips an id already on the wall or given twice, and with nothing new is not an undo step', () => {
    const store = fresh();
    addItem(store, frame);
    expect(addItems(store, [frame, canvas, canvas], 'Add pieces')).toEqual(['canvas']);
    expect(docOf(store).itemOrder).toEqual(['frame', 'canvas']);
    expect(addItems(store, [frame, canvas], 'Add pieces')).toEqual([]);
    expect(addItems(store, [], 'Add pieces')).toEqual([]);
    expect(labels(store)).toEqual(['Add Frame 1', 'Add pieces']);
  });
});

describe('addItem', () => {
  it('adds the item and puts it at the front of the z-order, one undo step each', () => {
    const store = withAll();
    expect(docOf(store).items).toEqual({ frame, canvas, mirror });
    expect(docOf(store).itemOrder).toEqual(['frame', 'canvas', 'mirror']);
    expect(labels(store)).toEqual(['Add Frame 1', 'Add Canvas 1', 'Add Mirror 1']);
    valid(store);

    store.getState().undo();
    expect(docOf(store).itemOrder).toEqual(['frame', 'canvas']);
    expect(docOf(store).items[id('mirror')]).toBeUndefined();
    valid(store);
    store.getState().redo();
    expect(docOf(store).items[id('mirror')]).toEqual(mirror);
  });

  it('names an unlabelled item by its type, and refuses an id already in use', () => {
    const store = fresh();
    addItem(store, createFrame(rect(0, 0, 16, 16), { id: id('a') }));
    addItem(store, createFrame(rect(5, 5, 16, 16), { id: id('a') }));
    expect(labels(store)).toEqual(['Add Frame']);
    expect(docOf(store).itemOrder).toEqual(['a']);
  });
});

describe('updateItem', () => {
  it('changes the fields the item has, one undo step per call', () => {
    const store = withAll();
    const mat = { color: 'off-white', top: inches(2), side: inches(2), bottom: inches(3) };
    updateItem(store, id('frame'), { frameWidth: inches(0.75), frameColor: 'walnut', mat });
    updateItem(store, id('canvas'), { depth: inches(2), floater: { width: inches(0.25), color: 'black' } });
    updateItem(store, id('mirror'), { shape: 'oval', frameWidth: inches(2), frameColor: '#123456' });
    const { items } = docOf(store);
    expect(items[id('frame')]).toEqual({ ...frame, frameWidth: inches(0.75), frameColor: 'walnut', mat });
    expect(items[id('canvas')]).toEqual({ ...canvas, depth: inches(2), floater: { width: inches(0.25), color: 'black' } });
    expect(items[id('mirror')]).toEqual({ ...mirror, shape: 'oval', frameWidth: inches(2), frameColor: '#123456' });
    expect(labels(store).slice(-3)).toEqual(['Change Frame 1', 'Change Canvas 1', 'Change Mirror 1']);
    valid(store);

    store.getState().undo();
    expect(docOf(store).items[id('mirror')]).toEqual(mirror);
    valid(store);
  });

  it('ignores fields that belong to another type', () => {
    const store = withAll();
    const before = docOf(store);
    updateItem(store, id('canvas'), { mat: null, frameWidth: inches(3), shape: 'oval', sizePreset: '6x8' });
    updateItem(store, id('frame'), { floater: { width: inches(1), color: 'black' }, shape: 'round' });
    updateItem(store, id('mirror'), { floater: null, mat: null });
    expect(docOf(store)).toBe(before);
  });

  it('is not an undo step when nothing differs, or the id is not there', () => {
    const store = withAll();
    const steps = labels(store).length;
    updateItem(store, id('frame'), { rect: { ...frame.rect }, frameColor: 'black', mat: null, label: 'Frame 1' });
    updateItem(store, id('ghost'), { label: 'Boo' });
    updateItem(store, id('frame'), {});
    expect(labels(store)).toHaveLength(steps);
  });

  it('labels the step by what changed', () => {
    const store = withAll();
    updateItem(store, id('frame'), { label: 'Print' });
    updateItem(store, id('frame'), { rect: rect(inches(22), inches(40), inches(16), inches(20)) });
    updateItem(store, id('frame'), { rect: rect(inches(22), inches(40), inches(18), inches(24)) });
    updateItem(store, id('frame'), { rect: rect(inches(22), inches(40), inches(11), inches(14)), frameColor: 'gold' });
    expect(labels(store).slice(-4)).toEqual(['Rename Frame 1', 'Move Print', 'Resize Print', 'Change Print']);
    valid(store);
  });

  it("keeps a frame's size preset in step with its size", () => {
    const store = withAll();
    const at = (w: number, h: number) => rect(inches(20), inches(40), inches(w), inches(h));
    const preset = (): string | null => {
      const item = docOf(store).items[id('frame')];
      return item?.type === 'frame' ? item.sizePreset : null;
    };

    // Moving keeps it.
    updateItem(store, id('frame'), { rect: rect(inches(30), inches(40), inches(16), inches(20)) });
    expect(preset()).toBe('16x20');
    // Turning it landscape keeps it.
    updateItem(store, id('frame'), { rect: at(20, 16) });
    expect(preset()).toBe('16x20');
    // Edited away from the preset, it is cleared, in the same undo step.
    updateItem(store, id('frame'), { rect: at(20, 17) });
    expect(preset()).toBeNull();
    store.getState().undo();
    expect(preset()).toBe('16x20');
    // Landing on another standard size names it.
    updateItem(store, id('frame'), { rect: at(11, 14) });
    expect(preset()).toBe('11x14');
    // The caller can say otherwise.
    updateItem(store, id('frame'), { rect: at(8, 10), sizePreset: null });
    expect(preset()).toBeNull();
    updateItem(store, id('frame'), { sizePreset: '8x10' });
    expect(preset()).toBe('8x10');
    valid(store);
  });

  it('refuses to move or resize a locked item but still restyles it', () => {
    const store = fresh();
    addItem(store, { ...frame, locked: true });
    updateItem(store, id('frame'), { rect: rect(0, 0, inches(8), inches(10)) });
    expect(labels(store)).toEqual(['Add Frame 1']);
    expect(docOf(store).items[id('frame')]).toMatchObject({ rect: frame.rect, sizePreset: '16x20' });

    updateItem(store, id('frame'), { rect: rect(0, 0, inches(8), inches(10)), frameColor: 'gold', label: 'Pinned' });
    expect(docOf(store).items[id('frame')]).toMatchObject({ rect: frame.rect, frameColor: 'gold', label: 'Pinned', sizePreset: '16x20' });
    expect(labels(store).at(-1)).toBe('Change Frame 1');
    valid(store);
  });
});

describe('moveItem', () => {
  it('moves the left/bottom corner, as one undo step', () => {
    const store = withAll();
    moveItem(store, id('frame'), { x: inches(100), y: inches(10) });
    expect(docOf(store).items[id('frame')]).toEqual({ ...frame, rect: rect(inches(100), inches(10), inches(16), inches(20)) });
    expect(labels(store).at(-1)).toBe('Move Frame 1');
    valid(store);
    store.getState().undo();
    expect(docOf(store).items[id('frame')]).toEqual(frame);
  });

  it('lets an item go anywhere, onto another or past the wall (A-7)', () => {
    const store = withAll();
    moveItem(store, id('frame'), { x: canvas.rect.x, y: canvas.rect.y });
    moveItem(store, id('mirror'), { x: inches(-10), y: inches(90) });
    expect(docOf(store).items[id('mirror')]?.rect).toMatchObject({ x: inches(-10), y: inches(90) });
    valid(store);
  });

  it('does nothing for a locked item, an unchanged position or a missing id', () => {
    const store = fresh();
    addItem(store, { ...frame, locked: true });
    addItem(store, canvas);
    moveItem(store, id('frame'), { x: inches(1), y: inches(1) });
    moveItem(store, id('canvas'), { x: canvas.rect.x, y: canvas.rect.y });
    moveItem(store, id('ghost'), { x: inches(1), y: inches(1) });
    expect(labels(store)).toHaveLength(2);
    expect(docOf(store).items[id('frame')]?.rect).toEqual(frame.rect);
  });
});

describe('removeItem', () => {
  it('removes the item and its place in the z-order, and undo puts both back', () => {
    const store = withAll();
    removeItem(store, id('canvas'));
    expect(docOf(store).itemOrder).toEqual(['frame', 'mirror']);
    expect(docOf(store).items[id('canvas')]).toBeUndefined();
    expect(labels(store).at(-1)).toBe('Remove Canvas 1');
    valid(store);

    store.getState().undo();
    expect(docOf(store).itemOrder).toEqual(['frame', 'canvas', 'mirror']);
    expect(docOf(store).items[id('canvas')]).toEqual(canvas);
    valid(store);
  });

  it('takes it out of its group, and out of the hang-guide overrides', () => {
    // Sample: group1 outer = [item1, group2]; group2 inner = [item2, item3]; item1 has an override.
    const store = createDocStore(createSampleDoc());
    removeItem(store, id('item1'));
    const doc = docOf(store);
    // m13: the outer group held one thing, the inner group, so it is dissolved and the inner one is at wall level.
    expect(doc.groups[gid('group1')]).toBeUndefined();
    expect(doc.groups[gid('group2')]).toMatchObject({ parentGroupId: null, memberIds: ['item2', 'item3'] });
    expect(doc.hangGuide.overrides).toEqual({});
    valid(store);

    store.getState().undo();
    expect(docOf(store)).toEqual({ ...createSampleDoc(), updatedAt: expect.any(String) });
  });

  it('dissolves a group left with one member (m13): the survivor takes the group’s place in the parent group', () => {
    const store = createDocStore(createSampleDoc());
    removeItem(store, id('item2'));
    expect(docOf(store).groups[gid('group2')]).toBeUndefined();
    expect(docOf(store).groups[gid('group1')]?.memberIds).toEqual(['item1', 'item3']);
    expect(docOf(store).items[id('item3')]).toMatchObject({ groupId: 'group1', rect: createSampleDoc().items[id('item3')]?.rect });
    expect(docOf(store).itemOrder.slice(0, 2)).toEqual(['item1', 'item3']);
    valid(store);
    removeItem(store, id('item3'));
    expect(docOf(store).groups).toEqual({});
    expect(docOf(store).items[id('item1')]?.groupId).toBeNull();
    valid(store);
    removeItem(store, id('item1'));
    valid(store);

    for (let i = 0; i < 3; i++) store.getState().undo();
    expect(docOf(store)).toEqual({ ...createSampleDoc(), updatedAt: expect.any(String) });
  });

  it('a one-member group from an import is left alone until its member goes, and then goes too', () => {
    // Not something the app makes any more; `parseDoc` still loads one.
    const doc = createSampleDoc();
    const lone = createFrame(rect(inches(10), inches(70), inches(8), inches(10)), { id: id('lone'), groupId: gid('solo') });
    doc.items[lone.id] = lone;
    doc.itemOrder.push(lone.id);
    doc.groups[gid('solo')] = { id: gid('solo'), name: 'Solo', memberIds: [lone.id], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 };
    const store = createDocStore(doc);
    valid(store);
    removeItem(store, id('item7'));
    expect(docOf(store).groups[gid('solo')]?.memberIds).toEqual(['lone']);
    removeItem(store, id('lone'));
    expect(docOf(store).groups[gid('solo')]).toBeUndefined();
    valid(store);
  });

  it('takes a child off its shelf, and leaves a removed shelf\'s children on the wall', () => {
    // Sample: item5 is a shelf holding item6.
    const child = createDocStore(createSampleDoc());
    removeItem(child, id('item6'));
    expect(child.getState().doc.items[id('item5')]).toMatchObject({ childIds: [] });
    valid(child);

    const shelf = createDocStore(createSampleDoc());
    removeItem(shelf, id('item5'));
    expect(shelf.getState().doc.items[id('item6')]).toMatchObject({ parentId: null });
    expect(shelf.getState().doc.itemOrder).not.toContain('item5');
    valid(shelf);
    shelf.getState().undo();
    expect(shelf.getState().doc).toEqual({ ...createSampleDoc(), updatedAt: expect.any(String) });
  });

  it('cleans up a group that lists the item without the item pointing back', () => {
    const doc = createSampleDoc();
    const stray = createFrame(rect(0, 0, 16, 16), { id: id('stray') });
    doc.items[stray.id] = stray;
    doc.itemOrder.push(stray.id);
    doc.groups[gid('group2')]?.memberIds.push(stray.id);
    const store = createDocStore(doc);
    removeItem(store, id('stray'));
    expect(docOf(store).groups[gid('group2')]?.memberIds).toEqual(['item2', 'item3']);
    valid(store);
  });

  it('does nothing for an id that is not there', () => {
    const store = fresh();
    removeItem(store, id('ghost'));
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('addLibraryPiece', () => {
  it('adds a wall-object catalogue piece the same size either way up', () => {
    const entry = buildWallObjects({
      version: 2,
      units: 'inches',
      notes: '',
      categories: ['plate'],
      items: [{ id: 'p-1', name: 'Blue plate', category: 'plate', shape: 'circle', sizeInches: { w: 10, h: 10, d: 1 }, placement: 'wall', colorFamilies: ['Blue'], signature: [], worksWith: [] }],
    }).entries[0]!;
    const sizes = (['portrait', 'landscape'] as const).map((o) => {
      const store = fresh();
      const ui = createUiStore();
      const id = addLibraryPiece(store, ui, wallObjectPiece(entry), o);
      if (id === null) throw new Error('expected an id');
      expect(ui.getState().selection).toEqual([id]);
      expect(docOf(store).items[id]).toMatchObject({ type: 'object', label: 'Blue plate', catalogRef: { id: 'p-1' } });
      valid(store);
      return docOf(store).items[id]!.rect;
    });
    expect(sizes[0]).toEqual(sizes[1]);
  });

  it('adds the piece on the centerline, selects it, and is one undo step', () => {
    const store = fresh();
    const ui = createUiStore();
    const added = addLibraryPiece(store, ui, 'frame:16x20', 'portrait');
    if (added === null) throw new Error('expected an id');
    expect(docOf(store).items[added]).toMatchObject({
      type: 'frame',
      label: 'Frame 1',
      sizePreset: '16x20',
      rect: rect(inches(64), inches(48), inches(16), inches(20)),
    });
    expect(docOf(store).itemOrder).toEqual([added]);
    expect(ui.getState().selection).toEqual([added]);
    expect(labels(store)).toEqual(['Add Frame 1']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).items).toEqual({});
  });

  it('numbers the next one and steps it off the first', () => {
    const store = fresh();
    const ui = createUiStore();
    const a = addLibraryPiece(store, ui, 'frame:16x20', 'portrait');
    const b = addLibraryPiece(store, ui, 'frame:16x20', 'landscape');
    const c = addLibraryPiece(store, ui, 'mirror:round', 'portrait');
    if (a === null || b === null || c === null) throw new Error('expected ids');
    const { items } = docOf(store);
    expect(items[b]).toMatchObject({ label: 'Frame 2', rect: { w: inches(20), h: inches(16) } });
    expect(items[c]).toMatchObject({ label: 'Mirror 1', shape: 'round' });
    const rects = [items[a]?.rect, items[b]?.rect, items[c]?.rect];
    expect(new Set(rects.map((r) => `${2 * (r?.x ?? 0) + (r?.w ?? 0)},${2 * (r?.y ?? 0) + (r?.h ?? 0)}`)).size).toBe(3);
    expect(ui.getState().selection).toEqual([c]);
    valid(store);
  });

  it('is nothing for a piece the library does not have', () => {
    const store = fresh();
    expect(addLibraryPiece(store, createUiStore(), 'frame:nope', 'portrait')).toBeNull();
    expect(placeLibraryPiece(store, createUiStore(), 'nope', 'portrait', { x: inches(1), y: inches(1) })).toBeNull();
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('placeLibraryPiece', () => {
  it('adds the piece with its corner where it was dropped, selected, as one undo step', () => {
    const store = fresh();
    const ui = createUiStore();
    const dropped = placeLibraryPiece(store, ui, 'canvas:12x16', 'landscape', { x: inches(30), y: inches(50) });
    if (dropped === null) throw new Error('expected an id');
    expect(docOf(store).items[dropped]).toMatchObject({ type: 'canvas', rect: rect(inches(30), inches(50), inches(16), inches(12)) });
    expect(ui.getState().selection).toEqual([dropped]);
    expect(labels(store)).toEqual(['Add Canvas 1']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).itemOrder).toEqual([]);
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('TVs', () => {
  const tvId = id('tv');
  // A 65" with a 1/2" bezel.
  const tv = createTv(rect(692, 650, 922, 526), { id: tvId, label: 'TV 1' });
  const withTv = (over: Partial<typeof tv> = {}): DocStore => {
    const store = fresh();
    addItem(store, { ...tv, ...over });
    return store;
  };
  const tvOf = (store: DocStore) => {
    const item = docOf(store).items[tvId];
    if (item?.type !== 'tv') throw new Error('no TV');
    return item;
  };

  it('a click on a preset adds an unlocked TV on the centerline, numbered like other pieces', () => {
    const store = fresh();
    const ui = createUiStore();
    const first = addLibraryPiece(store, ui, 'tv:65', 'portrait');
    expect(first).not.toBeNull();
    const added = Object.values(docOf(store).items)[0];
    // Centred on the 144" wall (1152) and the 58" centerline (928), corner on the 1/8" grid.
    expect(added).toMatchObject({ type: 'tv', label: 'TV 1', rect: rect(692, 666, 922, 526), diagonalInches: 65, locked: false });
    expect(ui.getState().selection).toEqual([first]);
    expect(labels(store)).toEqual(['Add TV 1']);
    addLibraryPiece(store, ui, 'tv:43', 'landscape');
    expect(Object.values(docOf(store).items).map((item) => item.label)).toEqual(['TV 1', 'TV 2']);
    const dropped = placeLibraryPiece(store, ui, 'tv:55', 'landscape', { x: inches(10), y: inches(20) });
    expect(dropped === null ? null : docOf(store).items[dropped]).toMatchObject({ label: 'TV 3', rect: rect(160, 320, 783, 447) });
    valid(store);
  });

  it('a resize by a handle or a typed width reads the diagonal off the new screen', () => {
    const store = withTv();
    updateItem(store, tvId, { rect: rect(692, 650, 783, 447) });
    expect(tvOf(store)).toMatchObject({ rect: rect(692, 650, 783, 447), diagonalInches: 55 });
    updateItem(store, tvId, { rect: rect(692, 650, 800, 447) });
    expect(tvOf(store).diagonalInches).toBe(55.9);
    expect(labels(store)).toEqual(['Add TV 1', 'Resize TV 1', 'Resize TV 1']);
    // A move changes no diagonal.
    updateItem(store, tvId, { rect: rect(100, 100, 800, 447) });
    expect(tvOf(store).diagonalInches).toBe(55.9);
    expect(labels(store).at(-1)).toBe('Move TV 1');
    valid(store);
  });

  it('keeps a diagonal the caller sets with the size', () => {
    const store = withTv();
    updateItem(store, tvId, { rect: rect(696, 652, 915, 522), diagonalInches: 64.5 });
    expect(tvOf(store)).toMatchObject({ rect: rect(696, 652, 915, 522), diagonalInches: 64.5 });
    expect(labels(store).at(-1)).toBe('Resize TV 1');
  });

  it('takes bezel, mount and what is behind it, and ignores a frame’s fields', () => {
    const store = withTv();
    const outlet = { kind: 'outlet', offset: rect(440, 96, 44, 72) } as const;
    updateItem(store, tvId, { mount: 'tilt', utility: outlet, frameColor: 'gold', mat: null });
    expect(tvOf(store)).toMatchObject({ mount: 'tilt', utility: outlet });
    expect(tvOf(store)).not.toHaveProperty('frameColor');
    expect(tvOf(store)).not.toHaveProperty('mat');
    updateItem(store, tvId, { utility: null });
    expect(tvOf(store).utility).toBeNull();
    // A bezel with the outline that goes with it: the screen, and so the diagonal, is the same.
    updateItem(store, tvId, { bezel: inches(1), rect: rect(684, 642, 938, 542) });
    expect(tvOf(store)).toMatchObject({ bezel: 16, diagonalInches: 65, rect: rect(684, 642, 938, 542) });
    expect(labels(store).at(-1)).toBe('Change TV 1');
    valid(store);
  });

  it('a marker the new outline no longer covers comes back inside it', () => {
    const store = withTv({ utility: { kind: 'outlet', offset: rect(860, 440, 44, 72) } });
    updateItem(store, tvId, { rect: rect(692, 650, 616, 353) });
    expect(tvOf(store)).toMatchObject({ diagonalInches: 43, utility: { kind: 'outlet', offset: rect(572, 281, 44, 72) } });
    expect(labels(store).at(-1)).toBe('Resize TV 1');
    valid(store);
  });

  it('a locked TV keeps its outline: a bezel alone takes screen, and the diagonal follows', () => {
    const store = withTv({ locked: true });
    updateItem(store, tvId, { bezel: inches(1), rect: rect(684, 642, 938, 542), mount: 'tilt' });
    expect(tvOf(store)).toMatchObject({ rect: tv.rect, bezel: 16, mount: 'tilt', diagonalInches: 63.6 });
    valid(store);
  });
});

describe('a frame from a product', () => {
  const catalog = buildCatalog(inventoryRows(inventory));
  const abel8x10 = ((): CatalogEntry => {
    const found = catalog.byId.get('cb2|abel black picture frame|black|8x10');
    if (found === undefined) throw new Error('the catalogue has no Abel 8x10');
    return found;
  })();

  /** A wall with a product frame `p` and a generic frame `g`, nothing selected. */
  function setup(): { store: DocStore; ui: ReturnType<typeof createUiStore>; p: FrameItem; g: FrameItem } {
    const store = fresh();
    const p = { ...productFrameItem(docOf(store), abel8x10, 'landscape', { x: sx(inches(20)), y: sx(inches(40)) }), id: id('product') };
    const g = createFrame(rect(inches(60), inches(40), inches(16), inches(20)), { id: id('generic'), label: 'Frame 9' });
    addItem(store, p);
    addItem(store, g);
    return { store, ui: createUiStore(), p, g };
  }
  const product = (store: DocStore, which = 'product'): ProductRef | undefined => {
    const found = docOf(store).items[id(which)];
    return found?.type === 'frame' ? found.productRef : undefined;
  };

  it('adds a product from the library as one undo step, selected', () => {
    const store = fresh();
    const ui = createUiStore();
    const id = addLibraryPiece(store, ui, productPiece(abel8x10), 'portrait');
    expect(store.getState().doc.items[id!]).toMatchObject({ type: 'frame', productRef: { id: abel8x10.id } });
    expect(store.getState().undoStack.length).toBe(1);
    expect(ui.getState().selection).toEqual([id]);
    expect(addLibraryPiece(store, ui, 'frame:8x10', 'portrait')).not.toBeNull(); // ids still work
    expect(labels(store)).toEqual(['Add Frame 1', 'Add Frame 2']);
    valid(store);
  });

  it('drops a product from the library where it lands, turned with the library, as one undo step', () => {
    const store = fresh();
    const ui = createUiStore();
    const dropped = placeLibraryPiece(store, ui, productPiece(abel8x10), 'landscape', { x: inches(30), y: inches(50) });
    if (dropped === null) throw new Error('expected an id');
    expect(docOf(store).items[dropped]).toMatchObject({
      type: 'frame',
      rect: rect(inches(30), inches(50), 176, 144),
      frameColor: abel8x10.item.frameColor,
      productRef: { id: abel8x10.id, product: 'Abel Black Picture Frame' },
    });
    expect(ui.getState().selection).toEqual([dropped]);
    expect(labels(store)).toEqual(['Add Frame 1']);
    valid(store);
  });

  it('hand edits to size, moulding, colour or mat detach it, in the same undo step', () => {
    for (const edit of ['size', 'moulding', 'colour', 'mat'] as const) {
      const { store, p } = setup();
      const steps = labels(store).length;
      if (edit === 'size') updateItem(store, p.id, { rect: { ...p.rect, w: sx(160) } });
      if (edit === 'moulding') updateItem(store, p.id, { frameWidth: sx(p.frameWidth + 8) });
      if (edit === 'colour') updateItem(store, p.id, { frameColor: 'white' });
      if (edit === 'mat') updateItem(store, p.id, { mat: { color: 'off-white', top: sx(32), side: sx(32), bottom: sx(32) } });
      expect(product(store)).toBeUndefined();
      expect(docOf(store).items[p.id]).not.toHaveProperty('productRef');
      expect(labels(store)).toHaveLength(steps + 1);
      valid(store);
      store.getState().undo();
      expect(product(store)?.id).toBe(abel8x10.id);
      expect(labels(store)).toHaveLength(steps);
      store.getState().redo();
      expect(product(store)).toBeUndefined();
    }
  });

  it('a change together with a detaching one detaches too, and a typed value that comes to the same does not', () => {
    const { store, p } = setup();
    updateItem(store, p.id, { label: 'Hall', frameColor: 'white' });
    expect(product(store)).toBeUndefined();
    const other = setup();
    updateItem(other.store, other.p.id, { frameColor: other.p.frameColor, mat: other.p.mat, rect: { ...other.p.rect } });
    expect(product(other.store)?.id).toBe(abel8x10.id);
  });

  it('the palette colour the product frame already shows keeps it; a different colour does not', () => {
    // The catalogue stores `#1f1f1f`; the palette stores `black`, which draws the same.
    expect(abel8x10.item.frameColor).toBe('#1f1f1f');
    const viaUpdate = setup();
    updateItem(viaUpdate.store, viaUpdate.p.id, { frameColor: 'black' });
    expect(product(viaUpdate.store)?.id).toBe(abel8x10.id);
    const viaBulk = setup();
    expect(bulkEdit(viaBulk.store, [viaBulk.p.id, viaBulk.g.id], { field: 'frameColor', value: 'black' })).toMatchObject({ ok: true });
    expect(product(viaBulk.store)?.id).toBe(abel8x10.id);
    for (const colour of ['white', '#202020', 'walnut']) {
      const a = setup();
      updateItem(a.store, a.p.id, { frameColor: colour });
      expect(product(a.store)).toBeUndefined();
      const b = setup();
      bulkEdit(b.store, [b.p.id], { field: 'frameColor', value: colour });
      expect(product(b.store)).toBeUndefined();
    }
  });

  /** A product frame with a mat whose colour is a palette id, on a wall with nothing else. */
  function matted(): { store: DocStore; p: FrameItem } {
    const entry = catalog.entries.find((e) => e.item.mat?.color === 'bright-white' && e.item.rect.w !== e.item.rect.h && e.item.rect.w < e.item.rect.h);
    if (entry === undefined) throw new Error('no matted frame in the catalogue');
    const store = fresh();
    const p = { ...productFrameItem(docOf(store), entry, 'portrait', { x: sx(inches(20)), y: sx(inches(40)) }), id: id('product') };
    addItem(store, p);
    return { store, p };
  }

  it('the mat colour in another form that draws the same keeps it; a different mat colour does not', () => {
    const { store, p } = matted();
    if (p.mat === null) throw new Error('no mat');
    // `bright-white` is `#ffffff`.
    updateItem(store, p.id, { mat: { ...p.mat, color: '#ffffff' } });
    expect(product(store)?.id).toBeDefined();
    const bulk = matted();
    bulkEdit(bulk.store, [bulk.p.id], { field: 'matColor', value: '#ffffff' });
    expect(product(bulk.store)?.id).toBeDefined();
    updateItem(store, p.id, { mat: { ...p.mat, color: 'black' } });
    expect(product(store)).toBeUndefined();
    const other = matted();
    bulkEdit(other.store, [other.p.id], { field: 'matColor', value: 'off-white' });
    expect(product(other.store)).toBeUndefined();
  });

  it('a width and height swap keeps the product and turns the mat with it, so the opening is a quarter turn about', () => {
    const { store, p } = matted();
    if (p.mat === null) throw new Error('no mat');
    const opening = (item: FrameItem): { w: number; h: number } => ({
      w: item.rect.w - 2 * item.frameWidth - 2 * (item.mat?.side ?? 0),
      h: item.rect.h - 2 * item.frameWidth - (item.mat?.top ?? 0) - (item.mat?.bottom ?? 0),
    });
    const before = opening(p);
    updateItem(store, p.id, { rect: { ...p.rect, w: p.rect.h, h: p.rect.w } });
    const after = docOf(store).items[p.id];
    if (after?.type !== 'frame') throw new Error('gone');
    expect(after.productRef?.id).toBeDefined();
    expect(after.mat?.color).toBe(p.mat.color);
    expect(Math.abs(opening(after).w - before.h)).toBeLessThanOrEqual(1);
    expect(Math.abs(opening(after).h - before.w)).toBeLessThanOrEqual(1);
    // One undo step, labelled for what it did to the size, and it comes back whole.
    expect(labels(store).at(-1)).toBe(`Resize ${p.label}`);
    store.getState().undo();
    expect(docOf(store).items[p.id]).toEqual(p);
    valid(store);
  });

  it('a swap that also names a mat, or comes with a square or a frame with no mat, is left as asked', () => {
    const { store, p } = matted();
    const mat = { color: 'bright-white', top: sx(32), side: sx(32), bottom: sx(32) };
    updateItem(store, p.id, { rect: { ...p.rect, w: p.rect.h, h: p.rect.w }, mat });
    // A new mat is an edit of its own: the product goes.
    expect(product(store)).toBeUndefined();
    const plain = setup();
    updateItem(plain.store, plain.p.id, { rect: { ...plain.p.rect, w: plain.p.rect.h, h: plain.p.rect.w } });
    const turned = docOf(plain.store).items[plain.p.id];
    expect(turned?.type === 'frame' && turned.mat).toBeNull();
    expect(product(plain.store)?.id).toBe(abel8x10.id);
  });

  it('a name, a move, a turned size, a lock, owned and a rotation keep it', () => {
    const { store, ui, p } = setup();
    for (const keep of [{ label: 'Hall' }, { rect: { ...p.rect, x: sx(64) } }, { rect: { ...p.rect, x: sx(64), w: p.rect.h, h: p.rect.w } }]) {
      updateItem(store, p.id, keep);
      expect(product(store)?.id).toBe(abel8x10.id);
    }
    moveItem(store, p.id, { x: sx(200), y: sx(300) });
    setItemsLocked(store, [p.id], true);
    setOwned(store, [p.id], true);
    expect(product(store)?.id).toBe(abel8x10.id);
    setItemsLocked(store, [p.id], false);
    rotatePieces(store, [p.id]);
    expect(docOf(store).items[p.id]?.rotation).toBe(90);
    expect(product(store)?.id).toBe(abel8x10.id);
    ui.getState().setSelection([p.id]);
    alignSelection(store, ui, 'left');
    expect(product(store)?.id).toBe(abel8x10.id);
  });

  it('a locked frame keeps its size whatever is typed, so a size alone keeps its product, and a colour with it takes it', () => {
    const { store, p } = setup();
    setItemsLocked(store, [p.id], true);
    updateItem(store, p.id, { rect: { ...p.rect, w: sx(160) } });
    expect(docOf(store).items[p.id]?.rect).toEqual(p.rect);
    expect(product(store)?.id).toBe(abel8x10.id);
    updateItem(store, p.id, { rect: { ...p.rect, w: sx(160) }, frameColor: 'white' });
    expect(docOf(store).items[p.id]?.rect).toEqual(p.rect);
    expect(product(store)).toBeUndefined();
  });

  it('a copy keeps the product, and so does the original', () => {
    const { store, ui, p } = setup();
    const [copy] = duplicatePieces(store, ui, [p.id], { x: sx(inches(10)), y: sx(0) }, sequentialIds('copy'));
    if (copy === undefined) throw new Error('nothing was copied');
    expect(product(store, copy)?.id).toBe(abel8x10.id);
    expect(product(store)?.id).toBe(abel8x10.id);
    valid(store);
  });

  it('a bulk edit of moulding, colour or mat detaches the product frames it changes', () => {
    const edits: BulkChange[] = [
      { field: 'frameWidth', value: sx(24) },
      { field: 'frameColor', value: 'walnut' },
      { field: 'mat', on: true },
    ];
    for (const change of edits) {
      const { store, p, g } = setup();
      expect(bulkEdit(store, [p.id, g.id], change)).toMatchObject({ ok: true });
      expect(product(store)).toBeUndefined();
      valid(store);
      store.getState().undo();
      expect(product(store)?.id).toBe(abel8x10.id);
    }
  });

  it('a bulk edit that changes nothing, or is refused, keeps it', () => {
    const { store, p, g } = setup();
    expect(bulkEdit(store, [p.id], { field: 'frameColor', value: p.frameColor })).toMatchObject({ ok: true, updates: [] });
    expect(bulkEdit(store, [p.id, g.id], { field: 'frameWidth', value: inches(40) })).toMatchObject({ ok: false });
    // A mat colour only reaches frames that have a mat, and this one has none.
    expect(bulkEdit(store, [p.id, g.id], { field: 'matColor', value: 'black' })).toMatchObject({ ok: true, updates: [] });
    expect(product(store)?.id).toBe(abel8x10.id);
  });

  it('a bulk edit through a group reaches the frames inside it', () => {
    const { store, ui, p, g } = setup();
    ui.getState().setSelection([p.id, g.id]);
    const grouped = groupSelection(store, ui, sequentialIds('grp'));
    if (!grouped.ok) throw new Error(grouped.message);
    bulkEdit(store, [grouped.groupId], { field: 'frameColor', value: 'walnut' });
    expect(product(store)).toBeUndefined();
  });
});

describe('addScannedFrames', () => {
  const scanned = [
    { label: 'Black', outer: { w: 18.25, h: 14.375 }, opening: { w: 9.5, h: 7.5 } },
    { outer: { w: 16.125, h: 20.125 } },
  ];

  it('adds every frame as an owned piece, selected, in one undo step', () => {
    const store = withAll();
    const ui = createUiStore();
    expect(addScannedFrames(store, ui, scanned)).toEqual({ ok: true, added: 2 });
    const added = ui.getState().selection.map((sel) => docOf(store).items[sel as ItemId]);
    expect(added.map((item) => [item?.label, item?.owned, item?.rect.w])).toEqual([
      ['Black', true, 292],
      ['Frame 2', true, 258],
    ]);
    expect(labels(store).at(-1)).toBe('Import 2 scanned frames');
    valid(store);
    store.getState().undo();
    expect(Object.keys(docOf(store).items)).toHaveLength(3);
  });

  it('adds none when the wall would hold too many pieces, and says so', () => {
    const store = fresh();
    const ui = createUiStore();
    const many = Array.from({ length: 501 }, () => ({ outer: { w: 8, h: 10 } }));
    expect(addScannedFrames(store, ui, many)).toMatchObject({ ok: false });
    expect(Object.keys(docOf(store).items)).toHaveLength(0);
  });
});
