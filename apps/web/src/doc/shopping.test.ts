import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createCanvas, createEmptyDoc, createFrame, createMirror, createObject, createShelf, createTv } from './defaults';
import { matForOpening } from './framing';
import { newItemId } from './ids';
import { rotatedItem } from './items';
import { regularPolygonPoints } from './objects';
import { shelfBrackets } from './shelves';
import {
  SHOPPING_CSV_COLUMNS,
  shoppingEmptyMessage,
  shoppingLineText,
  shoppingList,
  shoppingListCsv,
  shoppingListFileName,
  shoppingListText,
  shoppingPriceNote,
  shoppingPriceTotal,
  shoppingTotals,
  type ShoppingList,
} from './shopping';
import { createSampleDoc } from './testing';
import { tvOuterSize } from './tv';
import type { FrameItem, GalleryItem, ItemId, ObjectItem, ProductRef, UnitSystem, WallDoc } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);
const box = (w: number, h: number) => rect(inches(10), inches(40), inches(w), inches(h));

function docWith(items: readonly GalleryItem[], unit: UnitSystem = 'imperial'): WallDoc {
  const doc = createEmptyDoc({ displayUnit: unit });
  for (const item of items) {
    doc.items[item.id] = item;
    doc.itemOrder.push(item.id);
  }
  return doc;
}

const listOf = (items: readonly GalleryItem[], unit: UnitSystem = 'imperial'): ShoppingList => shoppingList(docWith(items, unit));
/** Each line as `3 × Frame, …`. */
const texts = (list: ShoppingList): string[] => list.lines.map(shoppingLineText);

/** An 11 × 14 frame with a 1" black moulding, matted for 8 × 10, as the library makes it. */
function frame11x14(name: string, overrides: Partial<FrameItem> = {}): FrameItem {
  const size = { w: inches(11), h: inches(14) };
  return createFrame(box(11, 14), {
    id: id(name),
    label: name,
    sizePreset: '11x14',
    mat: matForOpening(size, inches(1), { w: inches(8), h: inches(10) }, 'bright-white'),
    ...overrides,
  });
}

/** A generic piece's CSV row: the product columns are blank, and so is the note. */
const csvRow = (quantity: string, type: string, size: string, details: string, pieces: string): string[] => [quantity, type, size, details, '', '', '', '', '', '', '', pieces, ''];

/** A minimal RFC 4180 reader, for checking what `shoppingListCsv` writes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else field += ch;
  }
  if (field !== '' || row.length > 0) rows.push([...row, field]);
  return rows;
}

describe('shoppingList: what is on it', () => {
  it('an empty wall has nothing on it', () => {
    const list = listOf([]);
    expect(list).toEqual({
      lines: [],
      prints: [],
      toBuy: 0,
      owned: 0,
      byType: { frame: 0, canvas: 0, mirror: 0, tv: 0, shelf: 0, object: 0 },
      totalCents: 0,
      unpricedLines: 0,
      pricedFrames: 0,
      unpricedFrames: 0,
      sharedPieces: 0,
    });
  });

  it('lists every piece that is not owned: a piece with no answer, or false, is one to buy', () => {
    const list = listOf([frame11x14('Frame 1'), frame11x14('Frame 2', { owned: false }), frame11x14('Frame 3', { owned: true })]);
    expect(list.lines).toHaveLength(1);
    expect(list.lines[0]).toMatchObject({ quantity: 2, labels: ['Frame 1', 'Frame 2'], itemIds: ['Frame 1', 'Frame 2'] });
    expect(list).toMatchObject({ toBuy: 2, owned: 1 });
  });

  it('counts pieces in groups and on shelves, each by its own answer', () => {
    // The sample doc: a frame and a nested group of a canvas and a mirror; a locked TV; a shelf with an object on it; a loose frame.
    const doc = createSampleDoc();
    expect(shoppingList(doc)).toMatchObject({ toBuy: 7, owned: 0, byType: { frame: 2, canvas: 1, mirror: 1, tv: 1, shelf: 1, object: 1 } });
    // The shelf is owned, the vase on it is not; the canvas in the inner group is, the mirror beside it is not.
    for (const owned of ['item5', 'item2']) Reflect.set(doc.items[id(owned)] ?? {}, 'owned', true);
    const list = shoppingList(doc);
    expect(list).toMatchObject({ toBuy: 5, owned: 2, byType: { frame: 2, canvas: 0, mirror: 1, tv: 1, shelf: 0, object: 1 } });
    expect(list.lines.map((line) => line.type)).toEqual(['frame', 'frame', 'mirror', 'object', 'tv']);
  });

  it('being locked or already on the wall does not take a piece off the list: only owned does', () => {
    const list = listOf([frame11x14('Frame 1', { locked: true, mountFixed: true })]);
    expect(list.toBuy).toBe(1);
  });

  it('does not change the doc', () => {
    const doc = createSampleDoc();
    const before = structuredClone(doc);
    shoppingList(doc);
    expect(doc).toEqual(before);
  });
});

describe('shoppingList: frames', () => {
  it('describes a frame by its size, colour, moulding and mat', () => {
    const list = listOf([frame11x14('Frame 1')]);
    expect(list.lines[0]).toMatchObject({
      type: 'frame',
      quantity: 1,
      size: '11" × 14"',
      details: 'black, 1" moulding, bright white mat with 8" × 10" opening',
      description: 'Frame, 11" × 14", black, 1" moulding, bright white mat with 8" × 10" opening',
    });
  });

  it('merges identical frames and counts them, with the pieces named in order', () => {
    const list = listOf([frame11x14('Frame 7'), frame11x14('Frame 10'), frame11x14('Frame 2')]);
    expect(texts(list)).toEqual(['3 × Frame, 11" × 14", black, 1" moulding, bright white mat with 8" × 10" opening']);
    // By name, numbers as numbers: 2, 7, 10.
    expect(list.lines[0]?.labels).toEqual(['Frame 2', 'Frame 7', 'Frame 10']);
    expect(list.lines[0]?.itemIds).toEqual(['Frame 2', 'Frame 7', 'Frame 10']);
  });

  it('a frame on its side is the same product, shown smaller × larger', () => {
    const upright = frame11x14('Frame 1');
    // Turned with R: the rect swaps and the mat turns with it.
    const turned = rotatedItem(frame11x14('Frame 2'));
    expect(turned.rect).toMatchObject({ w: inches(14), h: inches(11) });
    // Made landscape by the library: unrotated, with the mat fitted that way round.
    const landscape = createFrame(box(14, 11), {
      id: id('Frame 3'),
      label: 'Frame 3',
      sizePreset: '11x14',
      mat: matForOpening({ w: inches(14), h: inches(11) }, inches(1), { w: inches(10), h: inches(8) }, 'bright-white'),
    });
    const list = listOf([upright, turned, landscape]);
    expect(texts(list)).toEqual(['3 × Frame, 11" × 14", black, 1" moulding, bright white mat with 8" × 10" opening']);
  });

  it('a mat with a weighted bottom is described by its opening, and matches a centred mat with the same opening', () => {
    const weighted = createFrame(box(16, 20), { id: id('a'), label: 'a', mat: { color: 'off-white', top: inches(2), side: inches(2), bottom: inches(3) } });
    const centred = createFrame(box(16, 20), { id: id('b'), label: 'b', mat: { color: 'off-white', top: inches(2.5), side: inches(2), bottom: inches(2.5) } });
    // The weighted one turned on its side still matches.
    const turned = rotatedItem({ ...weighted, id: id('c'), label: 'c' });
    expect(texts(listOf([weighted, centred, turned]))).toEqual(['3 × Frame, 16" × 20", black, 1" moulding, off-white mat with 10" × 13" opening']);
  });

  it('a landscape window in a portrait frame is not the same as a portrait window', () => {
    // 20 × 24 with a 1" moulding leaves 18 × 22: room for 8 × 10 either way round.
    const outer = { w: inches(20), h: inches(24) };
    const portrait = createFrame(box(20, 24), { id: id('a'), label: 'a', mat: matForOpening(outer, inches(1), { w: inches(8), h: inches(10) }) });
    const landscape = createFrame(box(20, 24), { id: id('b'), label: 'b', mat: matForOpening(outer, inches(1), { w: inches(10), h: inches(8) }) });
    expect(texts(listOf([portrait, landscape]))).toEqual([
      '1 × Frame, 20" × 24", black, 1" moulding, bright white mat with 10" × 8" opening',
      '1 × Frame, 20" × 24", black, 1" moulding, bright white mat with 8" × 10" opening',
    ]);
    // Each still matches itself turned on its side.
    const list = listOf([portrait, rotatedItem({ ...portrait, id: id('c'), label: 'c' }), landscape, rotatedItem({ ...landscape, id: id('d'), label: 'd' })]);
    expect(list.lines.map((line) => line.labels)).toEqual([
      ['b', 'd'],
      ['a', 'c'],
    ]);
  });

  it('a square frame has no way up: its opening is read short side first', () => {
    const outer = { w: inches(12), h: inches(12) };
    const a = createFrame(box(12, 12), { id: id('a'), label: 'a', mat: matForOpening(outer, inches(1), { w: inches(6), h: inches(8) }) });
    const b = createFrame(box(12, 12), { id: id('b'), label: 'b', mat: matForOpening(outer, inches(1), { w: inches(8), h: inches(6) }) });
    expect(texts(listOf([a, b]))).toEqual(['2 × Frame, 12" × 12", black, 1" moulding, bright white mat with 6" × 8" opening']);
  });

  it('keeps apart frames that differ in size, moulding, colour, mat or mat colour', () => {
    const list = listOf([
      frame11x14('base'),
      frame11x14('no mat', { mat: null }),
      frame11x14('oak', { frameColor: 'natural-oak' }),
      frame11x14('thin', { frameWidth: inches(0.5) }),
      frame11x14('black mat', { mat: { color: 'black', top: inches(1), side: inches(0.5), bottom: inches(1) } }),
      frame11x14('small window', { mat: { color: 'bright-white', top: inches(2), side: inches(1.5), bottom: inches(2) } }),
      createFrame(box(8, 10), { id: id('small'), label: 'small' }),
    ]);
    expect(list.lines).toHaveLength(7);
    expect(list.lines.every((line) => line.quantity === 1)).toBe(true);
    expect(list.lines.find((line) => line.labels[0] === 'no mat')?.details).toBe('black, 1" moulding');
    expect(list.lines.find((line) => line.labels[0] === 'oak')?.details).toBe('natural oak, 1" moulding, bright white mat with 8" × 10" opening');
    // The same mat on a thinner moulding leaves a bigger window.
    expect(list.lines.find((line) => line.labels[0] === 'thin')?.details).toBe('black, 1/2" moulding, bright white mat with 9" × 11" opening');
    expect(list.lines.find((line) => line.labels[0] === 'black mat')?.details).toBe('black, 1" moulding, black mat with 8" × 10" opening');
    expect(list.lines.find((line) => line.labels[0] === 'small window')?.details).toBe('black, 1" moulding, bright white mat with 6" × 8" opening');
  });

  it('names a custom colour by its hex, in one spelling', () => {
    const list = listOf([frame11x14('a', { frameColor: '#AABBCC', mat: null }), frame11x14('b', { frameColor: '#aabbcc', mat: null }), frame11x14('c', { frameColor: 'abc', mat: null })]);
    expect(texts(list)).toEqual(['3 × Frame, 11" × 14", #aabbcc, 1" moulding']);
    // A stored colour that is neither a palette name nor a hex is shown as it is.
    expect(listOf([frame11x14('d', { frameColor: 'cream', mat: null })]).lines[0]?.details).toBe('cream, 1" moulding');
  });

  it('a mat that leaves no opening (a damaged doc) is still a line', () => {
    const list = listOf([createFrame(box(5, 7), { id: id('a'), label: 'a', mat: { color: 'black', top: inches(4), side: inches(4), bottom: inches(4) } })]);
    expect(texts(list)).toEqual(['1 × Frame, 5" × 7", black, 1" moulding, black mat']);
  });

  it('the label and where the piece hangs make no difference', () => {
    const a = frame11x14('Print');
    const b = { ...frame11x14('Photo'), rect: rect(inches(90), inches(12), inches(11), inches(14)), locked: true };
    expect(listOf([a, b]).lines).toHaveLength(1);
  });
});

describe('shoppingList: the other types', () => {
  it('canvas: size either way up, depth if set, floater frame if any', () => {
    const plain = createCanvas(box(12, 16), { id: id('Canvas 1'), label: 'Canvas 1' });
    const onSide = createCanvas(box(16, 12), { id: id('Canvas 2'), label: 'Canvas 2' });
    const floated = createCanvas(box(12, 16), { id: id('Canvas 3'), label: 'Canvas 3', floater: { width: inches(0.25), color: 'walnut' } });
    const deep = createCanvas(box(12, 16), { id: id('Canvas 4'), label: 'Canvas 4', depth: inches(2.5) });
    const noDepth = createCanvas(box(12, 16), { id: id('Canvas 5'), label: 'Canvas 5', depth: null });
    const widerFloater = createCanvas(box(12, 16), { id: id('Canvas 6'), label: 'Canvas 6', floater: { width: inches(0.5), color: 'walnut' } });
    expect(texts(listOf([plain, onSide, floated, deep, noDepth, widerFloater]))).toEqual([
      '1 × Canvas, 12" × 16"',
      '2 × Canvas, 12" × 16", 1 1/2" deep',
      '1 × Canvas, 12" × 16", 1 1/2" deep, 1/2" walnut floater frame',
      '1 × Canvas, 12" × 16", 1 1/2" deep, 1/4" walnut floater frame',
      '1 × Canvas, 12" × 16", 2 1/2" deep',
    ]);
  });

  it('mirror: shape, size or diameter, frame width and colour', () => {
    const round = createMirror(box(24, 24), { id: id('a'), label: 'a', shape: 'round' });
    const round2 = createMirror(box(24, 24), { id: id('b'), label: 'b', shape: 'round' });
    const square = createMirror(box(24, 24), { id: id('c'), label: 'c' });
    const oval = createMirror(box(20, 30), { id: id('d'), label: 'd', shape: 'oval', frameColor: 'gold', frameWidth: inches(1.5) });
    const ovalOnSide = createMirror(box(30, 20), { id: id('e'), label: 'e', shape: 'oval', frameColor: 'gold', frameWidth: inches(1.5) });
    const bare = createMirror(box(18, 24), { id: id('f'), label: 'f', frameWidth: sx(0), frameColor: 'gold' });
    const bare2 = createMirror(box(18, 24), { id: id('g'), label: 'g', frameWidth: sx(0), frameColor: 'black' });
    expect(texts(listOf([round, round2, square, oval, ovalOnSide, bare, bare2]))).toEqual([
      '2 × Mirror, 20" × 30", oval, 1 1/2" gold frame',
      '2 × Mirror, 24" dia., round, 1" black frame',
      '1 × Mirror, 24" × 24", rectangular, 1" black frame',
      '2 × Mirror, 18" × 24", rectangular, no frame',
    ]);
  });

  it('tv: the diagonal and the mount; the bezel and where it hangs do not count', () => {
    const size = tvOuterSize(65, inches(0.5));
    const tv = (name: string, overrides: Parameters<typeof createTv>[1] = {}) =>
      createTv(rect(inches(10), inches(40), size.w, size.h), { id: id(name), label: name, diagonalInches: 65, ...overrides });
    const list = listOf([tv('TV 1'), tv('TV 2', { mount: 'tilt' }), tv('TV 3', { bezel: inches(1) }), tv('TV 4', { diagonalInches: 54.5 })]);
    // All four are drawn the same size here, so they come in order of description.
    expect(texts(list)).toEqual(['1 × TV, 54.5", flat mount', '2 × TV, 65", flat mount', '1 × TV, 65", tilt mount']);
    expect(list.lines[1]).toMatchObject({ size: '65"', details: 'flat mount', labels: ['TV 1', 'TV 3'] });
  });

  it('shelf: length × thickness, depth and bracket count', () => {
    const shelf = (name: string, length: number, overrides: Parameters<typeof createShelf>[1] = {}) =>
      createShelf(rect(inches(10), inches(40), inches(length), sx(12)), { id: id(name), label: name, ...overrides });
    const list = listOf([
      shelf('Shelf 1', 36),
      shelf('Shelf 2', 36),
      shelf('Shelf 3', 36, { hangPoints: shelfBrackets(inches(36), 12, 3, 64) }),
      shelf('Shelf 4', 36, { depth: inches(8) }),
      shelf('Shelf 5', 48),
      shelf('Shelf 6', 36, { depth: null, hangPoints: [] }),
    ]);
    expect(texts(list)).toEqual([
      '1 × Shelf, 48" × 3/4", 5 1/2" deep, 3 brackets',
      '1 × Shelf, 36" × 3/4"',
      '2 × Shelf, 36" × 3/4", 5 1/2" deep, 2 brackets',
      '1 × Shelf, 36" × 3/4", 5 1/2" deep, 3 brackets',
      '1 × Shelf, 36" × 3/4", 8" deep, 2 brackets',
    ]);
  });

  it('object: shape, size either way up, depth if set', () => {
    const list = listOf([
      createObject(box(5, 9), { id: id('a'), label: 'a' }),
      createObject(box(9, 5), { id: id('b'), label: 'b' }),
      createObject(box(5, 9), { id: id('c'), label: 'c', depth: inches(4) }),
      createObject(box(12, 12), { id: id('d'), label: 'd', shape: 'circle' }),
      createObject(box(12, 12), { id: id('e'), label: 'e', shape: 'polygon', points: regularPolygonPoints(6) }),
      createObject(box(12, 12), { id: id('f'), label: 'f', shape: 'polygon', points: regularPolygonPoints(3) }),
      createObject(box(12, 12), { id: id('g'), label: 'g', shape: 'roundedRect' }),
      createObject(box(10, 14), { id: id('h'), label: 'h', shape: 'ellipse' }),
    ]);
    expect(texts(list)).toEqual([
      '1 × Object, 12" dia., circle',
      '1 × Object, 12" × 12", 3-sided polygon',
      '1 × Object, 12" × 12", 6-sided polygon',
      '1 × Object, 12" × 12", rounded rectangle',
      '1 × Object, 10" × 14", ellipse',
      '2 × Object, 5" × 9", rectangle',
      '1 × Object, 5" × 9", rectangle, 4" deep',
    ]);
  });

  describe('catalogue pieces', () => {
    const ref = { id: 'mirror-brass-sunburst-30', category: 'mirror', name: 'Brass sunburst mirror', coreRatio: 0.5 } as const;
    const sunburst = (name: string, w = 30, h = 30, extra: Partial<ObjectItem> = {}): ObjectItem =>
      createObject(box(w, h), { id: id(name), label: name, shape: 'radial', depth: inches(3), catalogRef: ref, ...extra });

    it('two copies are one line, named by the catalogue piece', () => {
      const list = listOf([sunburst('a'), sunburst('Brass sunburst mirror 2')]);
      expect(list.lines).toHaveLength(1);
      const [line] = list.lines;
      expect(line?.quantity).toBe(2);
      expect(line?.name).toBe('Brass sunburst mirror');
      expect(line?.product).toBeNull();
      expect(line?.description).toBe('Brass sunburst mirror, 30" × 30", 3" deep');
      expect(list.unpricedLines).toBe(1);
      expect(list.totalCents).toBe(0);
    });

    it('a renamed copy still merges, a resized one is its own line', () => {
      expect(listOf([sunburst('a'), sunburst('Over the sofa')]).lines).toHaveLength(1);
      expect(listOf([sunburst('a'), sunburst('b', 24, 24)]).lines).toHaveLength(2);
      expect(listOf([sunburst('a', 24, 30), sunburst('b', 30, 24)]).lines).toHaveLength(1);
    });

    it('a catalogue circle and a generic circle of one size are two lines', () => {
      const list = listOf([sunburst('a', 12, 12, { shape: 'circle' }), createObject(box(12, 12), { id: id('b'), label: 'b', shape: 'circle', depth: inches(3) })]);
      expect(list.lines).toHaveLength(2);
      expect(texts(list)).toContain('1 × Brass sunburst mirror, 12" dia., 3" deep');
      expect(texts(list)).toContain('1 × Object, 12" dia., circle, 3" deep');
    });

    it('the text and the CSV carry the name', () => {
      const list = listOf([sunburst('a'), sunburst('b')]);
      expect(shoppingListText(list)).toBe('2 × Brass sunburst mirror, 30" × 30", 3" deep\n2 to buy · 0 already have\n');
      expect(parseCsv(shoppingListCsv(list))[1]).toEqual(csvRow('2', 'Object', '30" × 30"', 'Brass sunburst mirror, 3" deep', 'a, b'));
    });
  });

  it('pieces of different types never merge, whatever their size', () => {
    const list = listOf([createCanvas(box(12, 12), { id: id('a'), label: 'a', depth: null }), createObject(box(12, 12), { id: id('b'), label: 'b' })]);
    expect(list.lines).toHaveLength(2);
  });
});

describe('shoppingList: order and totals', () => {
  const mixed = (): GalleryItem[] => [
    createTv(box(49, 28), { id: id('TV 1'), label: 'TV 1', diagonalInches: 55 }),
    createObject(box(5, 9), { id: id('Object 1'), label: 'Object 1' }),
    createShelf(rect(0, 0, inches(36), sx(12)), { id: id('Shelf 1'), label: 'Shelf 1' }),
    createMirror(box(24, 24), { id: id('Mirror 1'), label: 'Mirror 1', shape: 'round' }),
    createCanvas(box(12, 16), { id: id('Canvas 1'), label: 'Canvas 1' }),
    createFrame(box(8, 10), { id: id('Frame 1'), label: 'Frame 1' }),
    createFrame(box(16, 20), { id: id('Frame 2'), label: 'Frame 2' }),
    createFrame(box(8, 10), { id: id('Frame 3'), label: 'Frame 3', frameColor: 'white' }),
    createFrame(box(16, 20), { id: id('Frame 4'), label: 'Frame 4', owned: true }),
    createFrame(box(10, 8), { id: id('Frame 5'), label: 'Frame 5' }),
  ];

  it('frames, canvases, mirrors, shelves, objects, TVs; bigger first; then by description', () => {
    expect(texts(listOf(mixed()))).toEqual([
      '1 × Frame, 16" × 20", black, 1" moulding',
      '2 × Frame, 8" × 10", black, 1" moulding',
      '1 × Frame, 8" × 10", white, 1" moulding',
      '1 × Canvas, 12" × 16", 1 1/2" deep',
      '1 × Mirror, 24" dia., round, 1" black frame',
      '1 × Shelf, 36" × 3/4", 5 1/2" deep, 2 brackets',
      '1 × Object, 5" × 9", rectangle',
      '1 × TV, 55", flat mount',
    ]);
  });

  it('is the same list whatever order the pieces are in on the wall', () => {
    const forwards = listOf(mixed());
    const backwards = listOf(mixed().reverse());
    expect(texts(backwards)).toEqual(texts(forwards));
    expect(backwards.lines.map((line) => line.labels)).toEqual(forwards.lines.map((line) => line.labels));
    expect(backwards.lines.map((line) => line.key)).toEqual(forwards.lines.map((line) => line.key));
  });

  it('totals: to buy, already owned, and to buy by type', () => {
    const list = listOf(mixed());
    expect(list.toBuy).toBe(9);
    expect(list.owned).toBe(1);
    expect(list.byType).toEqual({ frame: 4, canvas: 1, mirror: 1, shelf: 1, object: 1, tv: 1 });
    expect(list.lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(list.toBuy);
    expect(shoppingTotals(list)).toBe('9 to buy · 1 already have');
  });

  it('every line has a key of its own', () => {
    const list = listOf(mixed());
    expect(new Set(list.lines.map((line) => line.key)).size).toBe(list.lines.length);
  });

  it('a piece with no label goes by its type', () => {
    expect(listOf([createFrame(box(8, 10), { id: id('a') })]).lines[0]?.labels).toEqual(['Frame']);
  });
});

describe('shoppingList: the display unit', () => {
  it('writes every length in millimetres on a metric wall', () => {
    const list = listOf(
      [
        frame11x14('Frame 1'),
        createCanvas(box(12, 16), { id: id('Canvas 1'), label: 'Canvas 1', floater: { width: inches(0.25), color: 'black' } }),
        createMirror(box(24, 24), { id: id('Mirror 1'), label: 'Mirror 1', shape: 'round' }),
        createShelf(rect(0, 0, inches(36), sx(12)), { id: id('Shelf 1'), label: 'Shelf 1' }),
        createObject(box(12, 12), { id: id('Object 1'), label: 'Object 1', shape: 'circle', depth: inches(4) }),
      ],
      'metric',
    );
    expect(texts(list)).toEqual([
      '1 × Frame, 279 mm × 356 mm, black, 25 mm moulding, bright white mat with 203 mm × 254 mm opening',
      '1 × Canvas, 305 mm × 406 mm, 38 mm deep, 6 mm black floater frame',
      '1 × Mirror, 610 mm dia., round, 25 mm black frame',
      '1 × Shelf, 914 mm × 19 mm, 140 mm deep, 2 brackets',
      '1 × Object, 305 mm dia., circle, 102 mm deep',
    ]);
  });

  it('a TV is sold by its diagonal in inches, whatever the unit', () => {
    expect(texts(listOf([createTv(box(49, 28), { id: id('TV 1'), label: 'TV 1', diagonalInches: 55 })], 'metric'))).toEqual(['1 × TV, 55", flat mount']);
  });

  it('merges by the stored size, not by how it is written', () => {
    // 1/16" apart: both round to 25 mm, and they are still two different mouldings.
    const list = listOf([frame11x14('a', { mat: null }), frame11x14('b', { mat: null, frameWidth: sx(15) })], 'metric');
    expect(list.lines).toHaveLength(2);
  });
});

describe('shoppingListText', () => {
  it('one line per thing to buy, then the totals', () => {
    const list = listOf([frame11x14('Frame 1'), frame11x14('Frame 2'), frame11x14('Frame 3', { owned: true }), createFrame(box(8, 10), { id: id('Frame 4'), label: 'Frame 4' })]);
    expect(shoppingListText(list)).toBe(
      ['2 × Frame, 11" × 14", black, 1" moulding, bright white mat with 8" × 10" opening', '1 × Frame, 8" × 10", black, 1" moulding', '3 to buy · 1 already have', ''].join('\n'),
    );
  });

  it('says so when there is nothing to buy', () => {
    const none = listOf([]);
    expect(shoppingEmptyMessage(none)).toBe('No pieces on this wall yet.');
    expect(shoppingListText(none)).toBe('No pieces on this wall yet.\n');
    const allOwned = listOf([frame11x14('Frame 1', { owned: true })]);
    expect(shoppingEmptyMessage(allOwned)).toBe('Nothing to buy: you have every piece.');
    expect(shoppingListText(allOwned)).toBe('Nothing to buy: you have every piece.\n');
    expect(shoppingEmptyMessage(listOf([frame11x14('Frame 1')]))).toBeNull();
  });
});

describe('shoppingListCsv', () => {
  it('a header row and a row per line, with CRLF line ends', () => {
    const list = listOf([frame11x14('Frame 1'), frame11x14('Frame 2'), createTv(box(49, 28), { id: id('TV 1'), label: 'TV 1', diagonalInches: 55 })]);
    const csv = shoppingListCsv(list);
    expect(csv).toBe(
      [
        'Quantity,Type,Size,Details,Retailer,Product,Finish,Size label,Unit price,Line total,Link,Pieces,Note',
        '2,Frame,"11"" × 14""","black, 1"" moulding, bright white mat with 8"" × 10"" opening",,,,,,,,"Frame 1, Frame 2",',
        '1,TV,"55""",flat mount,,,,,,,,TV 1,',
        '',
      ].join('\r\n'),
    );
    expect(parseCsv(csv)).toEqual([
      [...SHOPPING_CSV_COLUMNS],
      csvRow('2', 'Frame', '11" × 14"', 'black, 1" moulding, bright white mat with 8" × 10" opening', 'Frame 1, Frame 2'),
      csvRow('1', 'TV', '55"', 'flat mount', 'TV 1'),
    ]);
  });

  it('quotes a label with a comma, a quote or a line break, so it reads back as it was', () => {
    const label = 'Nan\'s "Sunday, 1962" print';
    const list = listOf([
      createFrame(box(8, 10), { id: id('a'), label }),
      createFrame(box(8, 10), { id: id('b'), label: 'Two\nlines' }),
      createFrame(box(8, 10), { id: id('c'), label: 'Plain' }),
    ]);
    const csv = shoppingListCsv(list);
    expect(csv).toContain('"Nan\'s ""Sunday, 1962"" print, Plain, Two\nlines"');
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual(csvRow('3', 'Frame', '8" × 10"', 'black, 1" moulding', `${label}, Plain, Two\nlines`));
    // The text keeps the label out of it: it lists what to buy.
    expect(shoppingListText(list)).toBe('3 × Frame, 8" × 10", black, 1" moulding\n3 to buy · 0 already have\n');
  });

  it('matches the list row for row', () => {
    const list = shoppingList(createSampleDoc());
    const rows = parseCsv(shoppingListCsv(list)).slice(1);
    expect(rows).toEqual(
      list.lines.map((line) => csvRow(String(line.quantity), line.type === 'tv' ? 'TV' : line.type[0]?.toUpperCase() + line.type.slice(1), line.size, line.details, line.labels.join(', '))),
    );
  });

  it('a label a spreadsheet would run as a formula is written as text', () => {
    const list = listOf([createFrame(box(8, 10), { id: id('a'), label: '=HYPERLINK("http://x","y")' }), createFrame(box(5, 7), { id: id('b'), label: '-1' }), createFrame(box(16, 20), { id: id('c'), label: 'A = B' })]);
    const rows = parseCsv(shoppingListCsv(list));
    expect(rows.map((row) => row[11])).toEqual(['Pieces', 'A = B', '\'=HYPERLINK("http://x","y")', "'-1"]);
  });

  it('with nothing to buy it is the header alone', () => {
    expect(shoppingListCsv(listOf([]))).toBe(`${SHOPPING_CSV_COLUMNS.join(',')}\r\n`);
  });
});

const ABEL: ProductRef = {
  id: 'cb2|abel black picture frame|black|8x10',
  retailer: 'CB2',
  product: 'Abel Black Picture Frame',
  finish: 'black',
  sizeLabel: '8x10',
  priceCents: 6300,
  url: 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702',
};
const ABEL_5X7: ProductRef = { ...ABEL, id: 'cb2|abel black picture frame|black|5x7', sizeLabel: '5x7', priceCents: null, url: 'https://www.cb2.com/abel-black-picture-frame-5x7/s453728' };
/** A frame as a product makes it: 9 × 11 outside, no mat. */
const productFrame = (name: string, ref: ProductRef, overrides: Partial<FrameItem> = {}): FrameItem =>
  createFrame(box(9, 11), { id: id(name), label: name, productRef: ref, ...overrides });

describe('shoppingList: product frames', () => {
  const wall = (): WallDoc =>
    docWith([
      productFrame('Frame 1', ABEL),
      // On its side, still the same product.
      productFrame('Frame 2', ABEL, { rect: rect(inches(30), inches(40), inches(11), inches(9)) }),
      createFrame(box(9, 11), { id: id('Frame 3'), label: 'Frame 3' }),
      productFrame('Frame 4', ABEL_5X7, { rect: box(6, 8) }),
    ]);

  it('identical products merge with their price and total; a generic frame of the size is its own line; an unpriced product has no total', () => {
    const list = shoppingList(wall());
    const abel = list.lines.find((l) => l.product?.sizeLabel === '8 × 10')!;
    expect([abel.quantity, abel.product!.unitPriceCents, abel.lineTotalCents]).toEqual([2, 6300, 12600]);
    expect([abel.size, abel.details, abel.description]).toEqual(['9" × 11"', 'Black, sold as 8 × 10', 'Frame, 9" × 11", CB2 Abel Black Picture Frame, Black, sold as 8 × 10']);
    expect(list.lines.filter((l) => l.size === '9" × 11"').length).toBe(2);
    const five = list.lines.find((l) => l.product?.sizeLabel === '5 × 7')!;
    expect([five.lineTotalCents, five.product!.unitPriceCents]).toEqual([null, null]);
    expect([list.totalCents, list.unpricedLines, list.pricedFrames, list.unpricedFrames]).toEqual([12600, 2, 2, 2]);
    expect(shoppingPriceTotal(list)).toBe('At least $126');
    expect(shoppingPriceNote(list)).toBe('2 frames have no listed price.');
  });

  it('the text and the CSV give each product its price, link and the total', () => {
    const list = shoppingList(wall());
    expect(shoppingListText(list)).toBe(
      [
        '2 × Frame, 9" × 11", CB2 Abel Black Picture Frame, Black, sold as 8 × 10, $63 each, $126',
        `  ${ABEL.url}`,
        '1 × Frame, 9" × 11", black, 1" moulding',
        '1 × Frame, 6" × 8", CB2 Abel Black Picture Frame, Black, sold as 5 × 7, no price',
        `  ${ABEL_5X7.url}`,
        'At least $126',
        '2 frames have no listed price.',
        '4 to buy · 0 already have',
        '',
      ].join('\n'),
    );
    const rows = parseCsv(shoppingListCsv(list));
    expect(rows[0]).toEqual([...SHOPPING_CSV_COLUMNS]);
    expect(rows[1]).toEqual(['2', 'Frame', '9" × 11"', 'Black, sold as 8 × 10', 'CB2', 'Abel Black Picture Frame', 'Black', '8 × 10', '63.00', '126.00', ABEL.url, 'Frame 1, Frame 2', '']);
    expect(rows[2]).toEqual(csvRow('1', 'Frame', '9" × 11"', 'black, 1" moulding', 'Frame 3'));
    expect(rows[3]?.slice(4, 11)).toEqual(['CB2', 'Abel Black Picture Frame', 'Black', '5 × 7', '', '', ABEL_5X7.url]);
    // The wording and why in Details, the number in Line total.
    expect(rows.at(-1)).toEqual(['', '', '', 'At least $126. 2 frames have no listed price.', '', '', '', '', '', '126.00', '', '', '']);
  });

  it('the total says what it is: Total, About, At least, About … so far; only frames count as unpriced; singular forms', () => {
    const shared: ProductRef = { ...ABEL, id: 'x', finish: 'dark-walnut', sharedListing: true };
    const words = (...items: GalleryItem[]): Array<string | null> => {
      const list = listOf(items);
      return [shoppingPriceTotal(list), shoppingPriceNote(list)];
    };
    const tv = createTv(box(49, 28), { id: id('TV 1'), label: 'TV 1' });
    // Every frame priced, none shared; a TV with no price changes nothing.
    expect(words(productFrame('Frame 1', ABEL))).toEqual(['Total $63', null]);
    expect(words(productFrame('Frame 1', ABEL), tv)).toEqual(['Total $63', null]);
    // A shared listing and no unpriced frame.
    expect(words(productFrame('Frame 1', shared))).toEqual(['About $63', '1 frame is listed with other finishes and may cost more or less.']);
    expect(words(productFrame('Frame 1', shared), productFrame('Frame 2', shared))[1]).toBe('2 frames are listed with other finishes and may cost more or less.');
    // An unpriced frame, generic or a product the list does not price, and nothing shared.
    expect(words(productFrame('Frame 1', ABEL), frame11x14('Frame 2'))).toEqual(['At least $63', '1 frame has no listed price.']);
    // Both.
    expect(words(productFrame('Frame 1', shared), frame11x14('Frame 2'), frame11x14('Frame 3', { rect: box(5, 7) }), tv)).toEqual([
      'About $63 so far',
      '2 frames have no listed price; 1 is listed with other finishes and may cost more or less.',
    ]);
    // No frame priced: no total, whatever else is on the wall.
    expect(words(frame11x14('Frame 1'), tv)).toEqual([null, null]);
  });

  it('a shared listing carries its note under its link; no https, no link; a metric wall says inches', () => {
    const shared: ProductRef = { ...ABEL, id: 'x', finish: 'dark-walnut', sharedListing: true, url: 'http://www.cb2.com/x' };
    const list = shoppingList(docWith([productFrame('Frame 1', shared), productFrame('Frame 2', shared)]));
    const line = list.lines[0]!;
    expect([line.product!.url, line.product!.finish, line.details]).toEqual([null, 'Dark walnut', 'Dark walnut, sold as 8 × 10']);
    expect(line.product!.note).toBe("Listed with other finishes. Choose dark walnut on the retailer's page; the price may differ.");
    expect(shoppingLineText(line)).toBe(`2 × ${line.description}, $63 each, $126\n  ${line.product!.note}`);
    const withLink = shoppingList(docWith([productFrame('Frame 1', { ...shared, url: 'https://www.cb2.com/x' })])).lines[0]!;
    expect(shoppingLineText(withLink)).toBe(`1 × ${withLink.description}, $63\n  https://www.cb2.com/x\n  ${withLink.product!.note}`);
    const metric = shoppingList(docWith([productFrame('Frame 1', ABEL)], 'metric')).lines[0]!;
    expect([metric.details, metric.product!.sizeLabel]).toEqual(['Black, sold as 8 × 10 in', '8 × 10 in']);
    // A product with no finish says only how it is sold.
    const bare = shoppingList(docWith([productFrame('Frame 1', { ...ABEL, finish: '' })])).lines[0]!;
    expect([bare.details, bare.description]).toEqual(['Sold as 8 × 10', 'Frame, 9" × 11", CB2 Abel Black Picture Frame, sold as 8 × 10']);
    // Nothing priced: no total at all.
    expect(shoppingPriceTotal(listOf([frame11x14('Frame 1')]))).toBeNull();
  });
});

describe('shoppingListFileName', () => {
  it('is the wall’s name with "shopping list.csv"', () => {
    expect(shoppingListFileName('Living room')).toBe('Living room shopping list.csv');
  });
});
