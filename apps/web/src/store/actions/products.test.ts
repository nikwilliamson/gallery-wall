import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { buildCatalog, entriesOfSize, sizeKey, type CatalogEntry } from '../../doc/catalog';
import { createCanvas, createEmptyDoc } from '../../doc/defaults';
import { parseFrameCatalog } from '../../doc/frameCatalog';
import { productFrameItem, productRefOf } from '../../doc/product';
import { shelfWall } from '../../doc/shelfTesting';
import { parentShelf } from '../../doc/shelves';
import { parseDoc } from '../../doc/schema';
import type { FrameItem, ItemId, MatSpec, Pt } from '../../doc/types';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore } from '../uiStore';
import { addItem, setOwned } from './items';
import { swapProduct } from './products';
import { groupSelection } from './groups';
import { rotatePieces, setItemsLocked } from './selection';

const csv = readFileSync(fileURLToPath(new URL('../../../../../items/frameInventory.csv', import.meta.url)), 'utf8');
const catalog = buildCatalog(parseFrameCatalog(csv));
const entry = (id: string): CatalogEntry => {
  const found = catalog.byId.get(id);
  if (found === undefined) throw new Error(`no catalogue entry ${id}`);
  return found;
};

const abel8x10 = entry('cb2|abel black picture frame|black|8x10');
const abel11x14 = entry('cb2|abel black picture frame|black|11x14');
/** Other products of the same outside size as the Abel 8 × 10. */
const sameSize = entriesOfSize(catalog.entries, sizeKey(abel8x10.item.rect.w, abel8x10.item.rect.h)).filter((e) => e.id !== abel8x10.id);
const other = sameSize.find((e) => e.item.frameColor !== abel8x10.item.frameColor && e.item.mat !== null) ?? (sameSize[0] as CatalogEntry);
const at = (x: number, y: number): Pt => ({ x: sx(x), y: sx(y) });

function wall(orientation: 'portrait' | 'landscape' = 'portrait'): { store: DocStore; frame: FrameItem; item: () => FrameItem } {
  const store = createDocStore(createEmptyDoc());
  const frame = productFrameItem(store.getState().doc, abel8x10, orientation, at(320, 640));
  addItem(store, frame);
  const item = (): FrameItem => {
    const now = store.getState().doc.items[frame.id];
    if (now === undefined || now.type !== 'frame') throw new Error('the frame is gone');
    return now;
  };
  return { store, frame, item };
}

/** The opening a frame made at `made` shows, in sixteenths. */
const opening = (made: { w: number; h: number }, frameWidth: number, mat: MatSpec | null): { w: number; h: number } => ({
  w: made.w - 2 * frameWidth - 2 * (mat?.side ?? 0),
  h: made.h - 2 * frameWidth - (mat?.top ?? 0) - (mat?.bottom ?? 0),
});

describe('swapProduct', () => {
  it("there are other products of the Abel 8 × 10's size to swap to", () => {
    expect(sameSize.length).toBeGreaterThan(2);
    expect(other.item.frameColor).not.toBe(abel8x10.item.frameColor);
    expect(other.item.mat).not.toBeNull();
  });

  it('swaps a product frame for another of the same outer size, in one undo step', () => {
    const { store, frame, item } = wall();
    expect(swapProduct(store, frame.id, other)).toBe(true);
    expect(item()).toMatchObject({
      rect: frame.rect,
      label: frame.label,
      rotation: 0,
      frameWidth: other.item.frameWidth,
      frameColor: other.item.frameColor,
      productRef: { id: other.id, product: other.row.product },
    });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Add Frame 1', `Swap Frame 1 for ${other.row.product}`]);
    expect(parseDoc(store.getState().doc)).toMatchObject({ ok: true });
    store.getState().undo();
    expect(item()).toEqual(frame);
    expect(item().productRef?.id).toBe(abel8x10.id);
    store.getState().redo();
    expect(item().productRef?.id).toBe(other.id);
  });

  it('refuses a product of another size, and a piece that is not a frame, without a commit', () => {
    const { store, frame, item } = wall();
    expect(swapProduct(store, frame.id, abel11x14)).toBe(false);
    expect(store.getState().undoStack.length).toBe(1);
    expect(item()).toEqual(frame);
    const canvas = createCanvas({ x: sx(0), y: sx(0), w: abel8x10.item.rect.w, h: abel8x10.item.rect.h }, { label: 'Canvas 1' });
    addItem(store, canvas);
    expect(swapProduct(store, canvas.id, other)).toBe(false);
    expect(swapProduct(store, 'nope' as ItemId, other)).toBe(false);
    expect(store.getState().undoStack.length).toBe(2);
  });

  it('swapping for the product it already is changes nothing', () => {
    const { store, frame } = wall();
    expect(swapProduct(store, frame.id, abel8x10)).toBe(false);
    expect(store.getState().undoStack.length).toBe(1);
  });

  it('keeps owned and locked, and the place', () => {
    const { store, frame, item } = wall();
    setOwned(store, [frame.id], true);
    setItemsLocked(store, [frame.id], true);
    expect(swapProduct(store, frame.id, other)).toBe(true);
    expect(item()).toMatchObject({ owned: true, locked: true, rect: frame.rect, productRef: { id: other.id } });
  });

  it('a frame turned a quarter keeps its turn and its hung size, and its mat is the listed opening made for the way it is turned', () => {
    const { store, frame, item } = wall();
    rotatePieces(store, [frame.id]);
    const turned = item();
    expect(turned.rotation).toBe(90);
    expect(swapProduct(store, frame.id, other)).toBe(true);
    const now = item();
    expect(now).toMatchObject({ rotation: 90, rect: turned.rect, productRef: { id: other.id } });
    // As made: the hung size with width and height swapped. The opening it shows is the listed one, turned if listed the other way.
    const made = { w: now.rect.h, h: now.rect.w };
    const listed = opening(other.item.rect, other.item.frameWidth, other.item.mat);
    const same = other.item.rect.w === made.w;
    const want = same ? listed : { w: listed.h, h: listed.w };
    const got = opening(made, now.frameWidth, now.mat);
    expect(Math.abs(got.w - want.w)).toBeLessThanOrEqual(1);
    expect(Math.abs(got.h - want.h)).toBeLessThanOrEqual(1);
  });

  it('a landscape frame swapped for a product listed portrait gets its mat turned with it', () => {
    const { store, frame, item } = wall('landscape');
    expect(swapProduct(store, frame.id, other)).toBe(true);
    const now = item();
    expect(now.rect).toEqual(frame.rect);
    const listed = opening(other.item.rect, other.item.frameWidth, other.item.mat);
    const same = other.item.rect.w === now.rect.w;
    const want = same ? listed : { w: listed.h, h: listed.w };
    const got = opening(now.rect, now.frameWidth, now.mat);
    expect(Math.abs(got.w - want.w)).toBeLessThanOrEqual(1);
    expect(Math.abs(got.h - want.h)).toBeLessThanOrEqual(1);
  });

  it('takes the shared-listing flag with the product, and drops it for one that has its own listing', () => {
    const wood = (finish: string): CatalogEntry => entry(`pottery barn|wood gallery frames|${finish}|6x8`);
    const store = createDocStore(createEmptyDoc());
    const frame = productFrameItem(store.getState().doc, wood('natural'), 'portrait', at(0, 0));
    addItem(store, frame);
    expect(swapProduct(store, frame.id, wood('dark-walnut'))).toBe(true);
    expect((store.getState().doc.items[frame.id] as FrameItem).productRef?.sharedListing).toBe(true);
    expect(swapProduct(store, frame.id, wood('natural'))).toBe(true);
    expect((store.getState().doc.items[frame.id] as FrameItem).productRef).not.toHaveProperty('sharedListing');
  });

  it('names the finish in the undo label when the product is the same name in another finish', () => {
    const wood = (finish: string): CatalogEntry => entry(`pottery barn|wood gallery frames|${finish}|6x8`);
    const store = createDocStore(createEmptyDoc());
    const frame = productFrameItem(store.getState().doc, wood('natural'), 'portrait', at(0, 0));
    addItem(store, frame);
    swapProduct(store, frame.id, wood('dark-walnut'));
    expect(store.getState().undoStack.at(-1)?.label).toBe('Swap Frame 1 for Wood Gallery Frames, dark walnut');
  });

  it('keeps its group, its place in the stacking order and its neighbours', () => {
    const store = createDocStore(createEmptyDoc());
    const ui = createUiStore();
    const frames = [0, 1, 2].map((i) => productFrameItem(store.getState().doc, abel8x10, 'portrait', at(40 * i, 640)));
    for (const f of frames) addItem(store, f);
    const [a, b, c] = frames as [FrameItem, FrameItem, FrameItem];
    ui.getState().setSelection([a.id, b.id]);
    expect(groupSelection(store, ui, () => 'g1').ok).toBe(true);
    const before = store.getState().doc;
    expect(swapProduct(store, a.id, other)).toBe(true);
    const after = store.getState().doc;
    expect(after.itemOrder).toEqual(before.itemOrder);
    expect(after.groups).toEqual(before.groups);
    expect((after.items[a.id] as FrameItem).groupId).toBe((before.items[a.id] as FrameItem).groupId);
    expect(after.items[b.id]).toBe(before.items[b.id]);
    expect(after.items[c.id]).toBe(before.items[c.id]);
    expect(parseDoc(after)).toMatchObject({ ok: true });
  });

  it('keeps a frame on its shelf', () => {
    const wall = shelfWall();
    const [first, second] = entriesOfSize(catalog.entries, sizeKey(sx(80), sx(112))).slice(0, 2) as [CatalogEntry, CatalogEntry];
    const a = wall.items['a' as ItemId] as FrameItem;
    const store = createDocStore({ ...wall, items: { ...wall.items, [a.id]: { ...a, productRef: productRefOf(first) } } });
    const shelfBefore = parentShelf(store.getState().doc, a.id);
    expect(shelfBefore).toBeDefined();
    const order = store.getState().doc.itemOrder;
    expect(swapProduct(store, a.id, second)).toBe(true);
    const doc = store.getState().doc;
    expect(parentShelf(doc, a.id)?.id).toBe(shelfBefore?.id);
    expect(doc.items[shelfBefore?.id as ItemId]).toEqual(shelfBefore);
    expect(doc.itemOrder).toEqual(order);
    expect((doc.items[a.id] as FrameItem).rect).toEqual(a.rect);
    expect((doc.items[a.id] as FrameItem).productRef?.id).toBe(second.id);
  });
});
