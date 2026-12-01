import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame, createMirror } from './defaults';
import { duplicateItems } from './duplicate';
import { newItemId, sequentialIds } from './ids';
import { parseDoc } from './schema';
import { createSampleDoc } from './testing';
import type { ItemId, WallDoc } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);

function twoFrames(): WallDoc {
  const doc = createEmptyDoc();
  const a = createFrame(rect(inches(20), inches(40), inches(16), inches(20)), {
    id: id('a'),
    label: 'Frame 1',
    frameColor: 'walnut',
    mat: { color: 'cream', top: inches(2), side: inches(2), bottom: inches(3) },
    sizePreset: '16x20',
  });
  const b = createMirror(rect(inches(50), inches(40), inches(24), inches(24)), { id: id('b'), label: 'Mirror 1', shape: 'round' });
  doc.items[a.id] = a;
  doc.items[b.id] = b;
  doc.itemOrder.push(a.id, b.id);
  return doc;
}

describe('duplicateItems', () => {
  it('copies an item with a new id, the next numbered label and the same style, moved by the offset', () => {
    const doc = twoFrames();
    const { doc: next, copies } = duplicateItems(doc, ['a'], { x: inches(18), y: -32 }, sequentialIds('copy'));
    expect(copies).toEqual(['copy1']);
    const original = doc.items[id('a')];
    const copy = next.items[id('copy1')];
    expect(copy).toEqual({
      ...original,
      id: 'copy1',
      label: 'Frame 2',
      rect: rect(inches(38), inches(38), inches(16), inches(20)),
    });
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  it('measures a copy the way its original is measured', () => {
    const doc: WallDoc = { ...twoFrames(), positionRefs: { a: { x: 'right', y: 'center' } } };
    const { doc: next } = duplicateItems(doc, ['a', 'b'], { x: 32, y: 0 }, sequentialIds('copy'));
    expect(next.positionRefs).toEqual({ a: { x: 'right', y: 'center' }, copy1: { x: 'right', y: 'center' } });
    expect(doc.positionRefs).toEqual({ a: { x: 'right', y: 'center' } });
    expect(parseDoc(next)).toMatchObject({ ok: true });
    // Nothing to copy: no table appears.
    expect(Object.hasOwn(duplicateItems(twoFrames(), ['a'], { x: 32, y: 0 }).doc, 'positionRefs')).toBe(false);
  });

  it('puts each copy directly above its original in the z-order', () => {
    const { doc: next, copies } = duplicateItems(twoFrames(), ['b', 'a'], { x: 32, y: 0 }, sequentialIds('copy'));
    // Copies are made back to front, whatever order the ids came in.
    expect(copies).toEqual(['copy1', 'copy2']);
    expect(next.itemOrder).toEqual(['a', 'copy1', 'b', 'copy2']);
    expect(next.items[id('copy1')]?.label).toBe('Frame 2');
    expect(next.items[id('copy2')]?.label).toBe('Mirror 2');
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  it('numbers several copies of the same type one after another', () => {
    const doc = twoFrames();
    const c = createFrame(rect(0, 0, 160, 160), { id: id('c'), label: 'Frame 2' });
    doc.items[c.id] = c;
    doc.itemOrder.push(c.id);
    const { doc: next } = duplicateItems(doc, ['a', 'c'], { x: 2, y: 2 }, sequentialIds('copy'));
    expect(next.items[id('copy1')]?.label).toBe('Frame 3');
    expect(next.items[id('copy2')]?.label).toBe('Frame 4');
  });

  it('gives a renamed piece a fresh numbered label, not its own name again', () => {
    const doc = twoFrames();
    const print = doc.items[id('a')];
    if (print !== undefined) print.label = 'Seascape';
    const { doc: next } = duplicateItems(doc, ['a'], { x: 2, y: 0 }, sequentialIds('copy'));
    expect(next.items[id('copy1')]?.label).toBe('Frame 1');
  });

  it('leaves the doc it was given alone, and shares nothing mutable with it', () => {
    const doc = twoFrames();
    const before = structuredClone(doc);
    const { doc: next } = duplicateItems(doc, ['a'], { x: 2, y: 0 }, sequentialIds('copy'));
    expect(doc).toEqual(before);
    const original = next.items[id('a')];
    const copy = next.items[id('copy1')];
    expect(copy?.type === 'frame' && original?.type === 'frame' && copy.mat !== original.mat).toBe(true);
    expect(copy?.hangPoints).not.toBe(original?.hangPoints);
  });

  it('unlocks the copy of a locked, fixed-mount piece and leaves the original locked', () => {
    const doc = createSampleDoc();
    // item4 is the locked TV.
    const { doc: next, copies } = duplicateItems(doc, ['item4'], { x: 0, y: inches(30) }, sequentialIds('copy'));
    const copy = next.items[copies[0] as ItemId];
    expect(copy).toMatchObject({ type: 'tv', locked: false, mountFixed: false, label: 'TV 1' });
    expect(next.items[id('item4')]).toMatchObject({ locked: true, mountFixed: true });
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  it('copies a grouped piece, a shelf and a piece on a shelf as loose pieces, keeping the doc valid', () => {
    const doc = createSampleDoc();
    // item1 is in a group, item5 is the shelf, item6 sits on it.
    const { doc: next, copies } = duplicateItems(doc, ['item1', 'item5', 'item6'], { x: 16, y: 16 }, sequentialIds('copy'));
    expect(copies).toHaveLength(3);
    for (const copyId of copies) expect(next.items[copyId]).toMatchObject({ groupId: null, parentId: null });
    expect(Object.values(next.items).find((item) => item.type === 'shelf' && item.id !== 'item5')).toMatchObject({ childIds: [] });
    expect(next.groups).toEqual(doc.groups);
    expect(next.hangGuide).toEqual(doc.hangGuide);
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  it('skips fixtures, unknown ids and repeats', () => {
    const doc = createSampleDoc();
    const { doc: next, copies } = duplicateItems(doc, ['fixture1', 'nope', 'item7', 'item7'], { x: 16, y: 0 }, sequentialIds('copy'));
    expect(copies).toEqual(['copy1']);
    expect(Object.keys(next.fixtures)).toEqual(Object.keys(doc.fixtures));
    expect(next.itemOrder).toHaveLength(doc.itemOrder.length + 1);
    expect(duplicateItems(doc, [], { x: 16, y: 0 })).toEqual({ doc, copies: [] });
  });

  it('copies an item that is missing from the z-order, at the front', () => {
    const doc = twoFrames();
    doc.itemOrder = [id('b')];
    const { doc: next } = duplicateItems(doc, ['a'], { x: 2, y: 0 }, sequentialIds('copy'));
    expect(next.itemOrder).toEqual(['b', 'copy1']);
  });

  it('makes real ids when no generator is given', () => {
    const { copies } = duplicateItems(twoFrames(), ['a'], { x: 2, y: 0 });
    expect(copies[0]).toMatch(/.{8,}/);
  });
});
