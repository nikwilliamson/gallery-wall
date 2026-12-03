import { inches, rect } from '@salon/geometry';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog, type Catalog, type CatalogEntry } from './catalog';
import { selectCollisions } from './collisions';
import { createDefaultWall } from './defaultRoom';
import { createEmptyDoc } from './defaults';
import {
  addCustomRow,
  clampQuantity,
  createPickedItems,
  describeTotal,
  EMPTY_PICKER,
  orientationOfRow,
  parseQuantity,
  PICKER_MAX_PIECES,
  PICKER_MAX_QUANTITY,
  PICKER_SECTIONS,
  pickedEntries,
  pickerProblem,
  pickerTotal,
  productQuantityOf,
  quantityOf,
  removeCustomRow,
  setCustomQuantity,
  setOrientation,
  setProductQuantity,
  setQuantity,
  type PickerState,
} from './framePicker';
import { FRAME_SIZES } from './framing';
import { LIBRARY_PIECES } from './library';
import { parseDoc } from './schema';
import type { GalleryItem, WallDoc } from './types';

const withItems = (doc: WallDoc, items: readonly GalleryItem[]): WallDoc => ({
  ...doc,
  items: { ...doc.items, ...Object.fromEntries(items.map((item) => [item.id, item])) },
  itemOrder: [...doc.itemOrder, ...items.map((item) => item.id)],
});

/** 3 × 8×10, 2 × 11×14 landscape and one custom 13" × 19". */
const six = (): PickerState =>
  addCustomRow(setOrientation(setQuantity(setQuantity(EMPTY_PICKER, 'frame:8x10', 3), 'frame:11x14', 2), 'frame:11x14', 'landscape'), inches(13), inches(19));

describe('picker sections', () => {
  it('list every library piece once: every standard frame size first, the rest under "More pieces"', () => {
    const [frames, ...rest] = PICKER_SECTIONS;
    expect(frames).toMatchObject({ id: 'frames', title: 'Frames', more: false, turnable: true });
    expect(frames?.pieces.map((p) => p.sizeId)).toEqual(FRAME_SIZES.map((s) => s.id));
    expect(rest.map((s) => s.title)).toEqual(['Canvases', 'Mirrors', 'TV', 'Shelves', 'Objects']);
    expect(rest.every((s) => s.more && !s.turnable)).toBe(true);
    const listed = PICKER_SECTIONS.flatMap((s) => s.pieces.map((p) => p.id));
    expect([...listed].sort()).toEqual(LIBRARY_PIECES.map((p) => p.id).sort());
    expect(new Set(listed).size).toBe(listed.length);
  });
});

describe('quantities', () => {
  it('are whole numbers from 0 to 20', () => {
    expect([clampQuantity(-3), clampQuantity(0), clampQuantity(7.9), clampQuantity(20), clampQuantity(21), clampQuantity(Number.NaN)]).toEqual([0, 0, 7, 20, 20, 0]);
    expect(PICKER_MAX_QUANTITY).toBe(20);
  });

  it('are read from what is typed: digits only, an empty box is none, too many is the most', () => {
    expect(parseQuantity('3')).toBe(3);
    expect(parseQuantity(' 12 ')).toBe(12);
    expect(parseQuantity('')).toBe(0);
    expect(parseQuantity('03')).toBe(3);
    expect(parseQuantity('99')).toBe(20);
    expect(parseQuantity('2.5')).toBeNull();
    expect(parseQuantity('-1')).toBeNull();
    expect(parseQuantity('two')).toBeNull();
  });

  it('are set per piece, and a piece back at zero leaves no trace', () => {
    const one = setQuantity(EMPTY_PICKER, 'frame:8x10', 3);
    expect(quantityOf(one, 'frame:8x10')).toBe(3);
    expect(quantityOf(one, 'frame:5x7')).toBe(0);
    expect(setQuantity(one, 'frame:8x10', 3)).toBe(one);
    expect(setQuantity(one, 'frame:8x10', 99).quantities).toEqual({ 'frame:8x10': 20 });
    expect(setQuantity(one, 'frame:8x10', 0)).toEqual(EMPTY_PICKER);
    // The state given is never changed.
    expect(EMPTY_PICKER.quantities).toEqual({});
  });

  it('each frame row turns on its own, and portrait is the default', () => {
    const turned = setOrientation(EMPTY_PICKER, 'frame:11x14', 'landscape');
    expect(orientationOfRow(turned, 'frame:11x14')).toBe('landscape');
    expect(orientationOfRow(turned, 'frame:8x10')).toBe('portrait');
    expect(setOrientation(turned, 'frame:11x14', 'landscape')).toBe(turned);
    expect(setOrientation(turned, 'frame:11x14', 'portrait')).toEqual(EMPTY_PICKER);
  });
});

describe('custom sizes', () => {
  it('are added as rows of their own, one piece to begin with, and can be counted up or removed', () => {
    const one = addCustomRow(EMPTY_PICKER, inches(13), inches(19));
    expect(one.custom).toEqual([{ key: 'custom-1', w: inches(13), h: inches(19), quantity: 1 }]);
    const two = addCustomRow(one, inches(13), inches(19), 4);
    expect(two.custom.map((row) => [row.key, row.quantity])).toEqual([
      ['custom-1', 1],
      ['custom-2', 4],
    ]);
    expect(setCustomQuantity(two, 'custom-1', 30).custom[0]?.quantity).toBe(20);
    expect(setCustomQuantity(two, 'custom-2', 0).custom[1]?.quantity).toBe(0);
    const less = removeCustomRow(two, 'custom-1');
    expect(less.custom.map((row) => row.key)).toEqual(['custom-2']);
    // A key is never used twice, even after a removal.
    expect(addCustomRow(less, inches(4), inches(4)).custom.map((row) => row.key)).toEqual(['custom-2', 'custom-3']);
  });

  it('need a size above zero each way', () => {
    expect(addCustomRow(EMPTY_PICKER, inches(0), inches(19))).toBe(EMPTY_PICKER);
    expect(addCustomRow(EMPTY_PICKER, inches(13), inches(-1))).toBe(EMPTY_PICKER);
    // Asked for with none, it is still one piece.
    expect(addCustomRow(EMPTY_PICKER, inches(13), inches(19), 0).custom[0]?.quantity).toBe(1);
  });
});

describe('the total and its cap', () => {
  it('counts every row', () => {
    expect(pickerTotal(EMPTY_PICKER)).toBe(0);
    expect(pickerTotal(six())).toBe(6);
    expect(describeTotal(0)).toBe('No pieces yet');
    expect(describeTotal(1)).toBe('1 piece');
    expect(describeTotal(14)).toBe('14 pieces');
  });

  it('allows up to 60 pieces at once, and says how many to take off beyond that', () => {
    const sixty = setQuantity(setQuantity(setQuantity(EMPTY_PICKER, 'frame:5x7', 20), 'frame:8x10', 20), 'frame:11x14', 20);
    expect(pickerTotal(sixty)).toBe(PICKER_MAX_PIECES);
    expect(pickerProblem(sixty)).toBeNull();
    const over = setQuantity(sixty, 'frame:16x20', 4);
    expect(pickerProblem(over)).toBe('That is 64 pieces. Up to 60 can be added at once: take 4 off, and add the rest from the library afterwards.');
    expect(createPickedItems(createEmptyDoc(), over)).toEqual([]);
    expect(pickerProblem(EMPTY_PICKER)).toBeNull();
  });
});

describe('pickedEntries', () => {
  it('lists what was asked for in row order, each frame row its own way up, then the custom sizes', () => {
    const picker = setQuantity(setQuantity(six(), 'mirror:round', 1), 'canvas:12x16', 2);
    expect(pickedEntries(picker).map((e) => (e.kind === 'library' ? [e.piece.id, e.orientation, e.quantity] : e.kind === 'custom' ? ['custom', e.w, e.h, e.quantity] : ['product']))).toEqual([
      ['frame:8x10', 'portrait', 3],
      ['frame:11x14', 'landscape', 2],
      ['canvas:12x16', 'portrait', 2],
      ['mirror:round', 'portrait', 1],
      ['custom', inches(13), inches(19), 1],
    ]);
    expect(pickedEntries(setCustomQuantity(six(), 'custom-1', 0)).some((e) => e.kind === 'custom')).toBe(false);
  });

  it('only a frame row turns: an orientation left on another kind of piece is ignored', () => {
    const picker = setOrientation(setQuantity(EMPTY_PICKER, 'canvas:12x16', 1), 'canvas:12x16', 'landscape');
    expect(pickedEntries(picker)).toMatchObject([{ orientation: 'portrait' }]);
  });
});

describe('createPickedItems', () => {
  it('makes one item per piece asked for, at its size and way up, labelled on from the wall’s', () => {
    const doc = createEmptyDoc();
    const items = createPickedItems(doc, six());
    expect(items.map((item) => [item.type, item.label, item.rect.w, item.rect.h])).toEqual([
      ['frame', 'Frame 1', inches(8), inches(10)],
      ['frame', 'Frame 2', inches(8), inches(10)],
      ['frame', 'Frame 3', inches(8), inches(10)],
      ['frame', 'Frame 4', inches(14), inches(11)],
      ['frame', 'Frame 5', inches(14), inches(11)],
      ['frame', 'Frame 6', inches(13), inches(19)],
    ]);
    expect(items.map((item) => (item.type === 'frame' ? item.sizePreset : null))).toEqual(['8x10', '8x10', '8x10', '11x14', '11x14', null]);
    expect(new Set(items.map((item) => item.id)).size).toBe(6);
    expect(items.every((item) => !item.locked && item.groupId === null && item.parentId === null)).toBe(true);
    // A custom size is matted like any frame of no standard size: a mat that leaves an opening.
    const custom = items[5];
    expect(custom?.type === 'frame' && custom.mat !== null && custom.mat.side > 0).toBe(true);
    // The doc they are for is left alone, and takes them as it is.
    expect(doc.items).toEqual({});
    expect(parseDoc(withItems(doc, items)).ok).toBe(true);
  });

  it('puts each where a click on the library would, one after another, so they tile outward at the minimum gap (L2)', () => {
    const doc = createEmptyDoc();
    const items = createPickedItems(doc, setQuantity(EMPTY_PICKER, 'frame:8x10', 4));
    // Centred on the 144" wall and the 58" centerline, then right, left, right of it, 2" apart.
    expect(items.map((item) => item.rect)).toEqual([68, 78, 58, 88].map((x) => rect(inches(x), inches(53), inches(8), inches(10))));
    // Twelve of mixed sizes: not one collision warning between them.
    const dozen = createPickedItems(doc, setQuantity(setQuantity(setQuantity(EMPTY_PICKER, 'frame:8x10', 5), 'frame:11x14', 4), 'frame:16x20', 3));
    expect(dozen).toHaveLength(12);
    expect(selectCollisions(withItems(createEmptyDoc(), dozen))).toEqual([]);
    const corners = createPickedItems(doc, six()).map((item) => `${item.rect.x},${item.rect.y + item.rect.h}`);
    expect(new Set(corners).size).toBe(6);
    const centres = createPickedItems(doc, six()).map((item) => `${2 * item.rect.x + item.rect.w},${2 * item.rect.y + item.rect.h}`);
    expect(new Set(centres).size).toBe(6);
  });

  it('keeps clear of the wall features and of the locked TV, and numbers on from the pieces already there', () => {
    const room = createDefaultWall();
    const items = createPickedItems(room, setQuantity(setQuantity(EMPTY_PICKER, 'frame:8x10', 2), 'tv:43', 1));
    expect(items.map((item) => item.label)).toEqual(['Frame 1', 'Frame 2', 'TV 2']);
    // None touches a door, a fixture, the trim, the TV or another new piece (L2).
    expect(selectCollisions(withItems(room, items))).toEqual([]);
  });

  it('makes every kind of piece the library has, and nothing for an empty picker', () => {
    expect(createPickedItems(createEmptyDoc(), EMPTY_PICKER)).toEqual([]);
    const picker = ['canvas:16x20', 'mirror:oval', 'tv:43', 'shelf:36', 'object:polygon'].reduce((p, id) => setQuantity(p, id, 1), EMPTY_PICKER);
    const items = createPickedItems(createEmptyDoc(), picker);
    expect(items.map((item) => item.type)).toEqual(['canvas', 'mirror', 'tv', 'shelf', 'object']);
    expect(parseDoc(withItems(createEmptyDoc(), items)).ok).toBe(true);
  });

  it('makes all 60 of a full picker', () => {
    const sixty = setQuantity(setQuantity(setQuantity(EMPTY_PICKER, 'frame:5x7', 20), 'frame:8x10', 20), 'frame:11x14', 20);
    const items = createPickedItems(createEmptyDoc(), sixty);
    expect(items).toHaveLength(60);
    expect(new Set(items.map((item) => item.label)).size).toBe(60);
  });
});

describe('real frames in the picker', () => {
  let catalog: Catalog;
  let abel: CatalogEntry;
  beforeAll(async () => {
    catalog = await loadCatalog();
    abel = catalog.byId.get('cb2|abel black picture frame|black|8x10') as CatalogEntry;
  });

  it('count in the total, list after the generic frame sizes, and make frames that carry their product, turned with their own row', () => {
    let p = setProductQuantity(EMPTY_PICKER, abel.id, 2);
    p = setQuantity(p, 'frame:8x10', 1);
    expect(pickerTotal(p)).toBe(3);
    expect(pickedEntries(setQuantity(p, 'canvas:12x16', 1), catalog).map((e) => e.kind)).toEqual(['library', 'product', 'library']);
    const items = createPickedItems(createEmptyDoc(), setOrientation(p, `product:${abel.id}`, 'landscape'), catalog);
    const product = items.filter((i) => i.type === 'frame' && i.productRef?.id === abel.id);
    expect(product.map((i) => [i.rect.w, i.rect.h])).toEqual([[176, 144], [176, 144]]);
    expect(items).toHaveLength(3);
    expect(parseDoc(withItems(createEmptyDoc(), items)).ok).toBe(true);
    // Held to the range; none removes the row and its way up, the others keep their order.
    expect(productQuantityOf(setProductQuantity(p, abel.id, 99), abel.id)).toBe(20);
    const gone = setProductQuantity(setOrientation(p, `product:${abel.id}`, 'landscape'), abel.id, 0);
    expect(gone.products).toEqual({});
    expect(gone.orientations).toEqual({});
  });

  it('skip an id the catalogue lacks, and wait for a catalogue that is not there yet', () => {
    const p = setProductQuantity(setProductQuantity(EMPTY_PICKER, 'nobody|no such frame||1x1', 1), abel.id, 1);
    expect(pickedEntries(p, catalog).map((e) => e.kind)).toEqual(['product']);
    expect(pickedEntries(p, null)).toEqual([]);
    expect(createPickedItems(createEmptyDoc(), p)).toEqual([]);
  });
});
