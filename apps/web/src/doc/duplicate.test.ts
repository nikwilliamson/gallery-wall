import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame, createMirror } from './defaults';
import { duplicateItems } from './duplicate';
import { newGroupId, newItemId, sequentialIds } from './ids';
import { parseDoc } from './schema';
import { createSampleDoc } from './testing';
import type { GroupId, ItemId, WallDoc } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);
const gid = (raw: string): GroupId => newGroupId(() => raw);

function twoFrames(): WallDoc {
  const doc = createEmptyDoc();
  const a = createFrame(rect(inches(20), inches(40), inches(16), inches(20)), {
    id: id('a'),
    label: 'Frame 1',
    frameColor: 'walnut',
    mat: { color: 'off-white', top: inches(2), side: inches(2), bottom: inches(3) },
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

  it('copies a shelf with what is on it, once, however the piece on it was named (A-12)', () => {
    const doc = createSampleDoc();
    // item5 is the shelf, item6 sits on it.
    for (const ids of [['item5'], ['item5', 'item6'], ['item6', 'item5']]) {
      const { doc: next, copies, units } = duplicateItems(doc, ids, { x: 16, y: 16 }, sequentialIds('copy'));
      expect(copies).toEqual(['copy1', 'copy2']);
      // What to select afterwards is the shelf: its piece goes with it.
      expect(units).toEqual(['copy1']);
      expect(next.items[id('copy1')]).toMatchObject({ type: 'shelf', childIds: ['copy2'], parentId: null, groupId: null });
      expect(next.items[id('copy2')]).toMatchObject({ type: 'object', parentId: 'copy1', groupId: null });
      // The copy stands on the copied shelf exactly as its original stands on the original.
      const [shelf, piece, shelfCopy, pieceCopy] = ['item5', 'item6', 'copy1', 'copy2'].map((key) => next.items[id(key)]?.rect);
      expect((pieceCopy?.x ?? 0) - (shelfCopy?.x ?? 0)).toBe((piece?.x ?? 0) - (shelf?.x ?? 0));
      expect(pieceCopy?.y).toBe((shelfCopy?.y ?? 0) + (shelfCopy?.h ?? 0));
      // Each copy is directly above its own original in the z-order.
      expect(next.itemOrder.slice(4, 8)).toEqual(['item5', 'copy1', 'item6', 'copy2']);
      expect(next.items[id('item5')]).toBe(doc.items[id('item5')]);
      expect(parseDoc(next)).toMatchObject({ ok: true });
    }
  });

  it('copies a piece on a shelf alone as a piece of its own: on the shelf if the copy lands on it, on the wall if not', () => {
    const doc = createSampleDoc();
    // Slid 6" along the shelf: still on it, to the right of its original.
    const along = duplicateItems(doc, ['item6'], { x: 96, y: 0 }, sequentialIds('copy'));
    expect(along.doc.items[id('copy1')]).toMatchObject({ parentId: 'item5' });
    expect(along.doc.items[id('item5')]).toMatchObject({ childIds: ['item6', 'copy1'] });
    expect(parseDoc(along.doc)).toMatchObject({ ok: true });
    // Lifted off it: a loose piece, and the shelf is as it was.
    const off = duplicateItems(doc, ['item6'], { x: 16, y: 16 }, sequentialIds('copy'));
    expect(off.doc.items[id('copy1')]).toMatchObject({ parentId: null });
    expect(off.doc.items[id('item5')]).toBe(doc.items[id('item5')]);
    expect(parseDoc(off.doc)).toMatchObject({ ok: true });
  });

  it('leaves groups and the hang guide alone when a shelf is copied', () => {
    const doc = createSampleDoc();
    const { doc: next } = duplicateItems(doc, ['item5'], { x: 16, y: 16 }, sequentialIds('copy'));
    expect(next.groups).toEqual(doc.groups);
    expect(next.hangGuide).toEqual(doc.hangGuide);
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  // group1 Outer = [item1, group2]; group2 Inner = [item2, item3]. Z-order: item1, item2, item3, …
  it('puts the copy of a piece that is in a group into the same group, directly above it', () => {
    const doc = createSampleDoc();
    const { doc: next, copies, units } = duplicateItems(doc, ['item1', 'item3'], { x: 16, y: 16 }, sequentialIds('copy'));
    expect(copies).toEqual(['copy1', 'copy2']);
    expect(units).toEqual(['copy1', 'copy2']);
    expect(next.items[id('copy1')]).toMatchObject({ groupId: 'group1' });
    expect(next.items[id('copy2')]).toMatchObject({ groupId: 'group2' });
    expect(next.groups[gid('group1')]?.memberIds).toEqual(['item1', 'copy1', 'group2']);
    expect(next.groups[gid('group2')]?.memberIds).toEqual(['item2', 'item3', 'copy2']);
    expect(next.itemOrder.slice(0, 5)).toEqual(['item1', 'copy1', 'item2', 'item3', 'copy2']);
    expect(Object.keys(next.groups)).toEqual(Object.keys(doc.groups));
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  it('copies a whole group as a new group with its own members, as one block above the original', () => {
    const doc = createSampleDoc();
    const { doc: next, copies, units } = duplicateItems(doc, ['group2'], { x: 16, y: 0 }, sequentialIds('copy'));
    // The first id made is the new group's; then its two members.
    expect(units).toEqual(['copy1']);
    expect(copies).toEqual(['copy2', 'copy3']);
    expect(next.groups[gid('copy1')]).toEqual({ ...doc.groups[gid('group2')], id: 'copy1', name: 'Group 1', memberIds: ['copy2', 'copy3'], locked: false });
    // A nested group's copy is nested in the same place.
    expect(next.groups[gid('group1')]?.memberIds).toEqual(['item1', 'group2', 'copy1']);
    expect(next.items[id('copy2')]).toMatchObject({ groupId: 'copy1', type: 'canvas', rect: { x: inches(81) } });
    expect(next.itemOrder.slice(0, 5)).toEqual(['item1', 'item2', 'item3', 'copy2', 'copy3']);
    // The originals are untouched.
    expect(next.groups[gid('group2')]).toEqual(doc.groups[gid('group2')]);
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  it('copies a group that holds a group, the nested one included, and names them like any new group', () => {
    const base = createSampleDoc();
    const doc: WallDoc = { ...base, groups: { ...base.groups, [gid('group1')]: { ...base.groups[gid('group1')]!, name: 'Group 1', locked: true } }, positionRefs: { group1: { x: 'center' } } };
    const { doc: next, copies, units } = duplicateItems(doc, ['group1', 'item2'], { x: 0, y: inches(40) }, sequentialIds('copy'));
    // item2 is inside the group being copied, so it is not copied a second time on its own.
    expect(copies).toHaveLength(3);
    expect(units).toEqual(['copy1']);
    const outer = next.groups[gid('copy1')];
    expect(outer).toMatchObject({ name: 'Group 2', parentGroupId: null, locked: false, layoutMode: 'organic', layoutSeed: 7 });
    const innerId = outer?.memberIds.find((m) => next.groups[m as GroupId] !== undefined) as GroupId;
    expect(next.groups[innerId]).toMatchObject({ name: 'Group 3', parentGroupId: 'copy1' });
    expect(next.groups[innerId]?.memberIds).toHaveLength(2);
    // One block, in the original's order, straight after the original's block.
    expect(next.itemOrder.slice(0, 6)).toEqual(['item1', 'item2', 'item3', ...copies]);
    expect(next.positionRefs).toEqual({ group1: { x: 'center' }, copy1: { x: 'center' } });
    expect(parseDoc(next)).toMatchObject({ ok: true });
  });

  describe('out of a locked group (m11)', () => {
    const lockGroup = (doc: WallDoc, groupId: string): WallDoc => ({ ...doc, groups: { ...doc.groups, [gid(groupId)]: { ...doc.groups[gid(groupId)]!, locked: true } } });

    it('a copy of a member of a locked group goes to the wall, after the group’s block, each in order', () => {
      // group1 = [item1, group2 = [item2, item3]], locked: everything in it is held.
      const doc = lockGroup(createSampleDoc(), 'group1');
      const { doc: next, copies, units } = duplicateItems(doc, ['item1', 'item3'], { x: 16, y: 16 }, sequentialIds('copy'));
      expect(copies).toEqual(['copy1', 'copy2']);
      expect(units).toEqual(['copy1', 'copy2']);
      expect(next.items[id('copy1')]).toMatchObject({ groupId: null, locked: false });
      expect(next.items[id('copy2')]).toMatchObject({ groupId: null, locked: false });
      expect(next.groups).toEqual(doc.groups);
      expect(next.itemOrder.slice(0, 5)).toEqual(['item1', 'item2', 'item3', 'copy1', 'copy2']);
      expect(parseDoc(next)).toMatchObject({ ok: true });
    });

    it('a copy of a member of a locked nested group goes into the unlocked group around it', () => {
      const doc = lockGroup(createSampleDoc(), 'group2');
      const { doc: next } = duplicateItems(doc, ['item2', 'item3', 'item1'], { x: 16, y: 16 }, sequentialIds('copy'));
      // item1 is in the unlocked outer group and stays there; item2 and item3 leave the locked inner one.
      expect(next.items[id('copy1')]).toMatchObject({ groupId: 'group1' });
      expect(next.items[id('copy2')]).toMatchObject({ groupId: 'group1', locked: false });
      expect(next.items[id('copy3')]).toMatchObject({ groupId: 'group1', locked: false });
      expect(next.groups[gid('group2')]).toEqual(doc.groups[gid('group2')]);
      expect(next.groups[gid('group1')]?.memberIds).toEqual(['item1', 'copy1', 'group2', 'copy2', 'copy3']);
      expect(next.itemOrder.slice(0, 6)).toEqual(['item1', 'copy1', 'item2', 'item3', 'copy2', 'copy3']);
      expect(parseDoc(next)).toMatchObject({ ok: true });
    });

    it('a copy of a group nested in a locked group goes to the wall; a locked group itself is copied beside it, unlocked', () => {
      const doc = lockGroup(createSampleDoc(), 'group1');
      const nested = duplicateItems(doc, ['group2'], { x: 16, y: 0 }, sequentialIds('copy'));
      expect(nested.doc.groups[gid('copy1')]).toMatchObject({ parentGroupId: null, locked: false, memberIds: ['copy2', 'copy3'] });
      expect(nested.doc.groups[gid('group1')]).toEqual(doc.groups[gid('group1')]);
      expect(nested.doc.itemOrder.slice(0, 5)).toEqual(['item1', 'item2', 'item3', 'copy2', 'copy3']);
      expect(parseDoc(nested.doc)).toMatchObject({ ok: true });

      const inner = lockGroup(createSampleDoc(), 'group2');
      const beside = duplicateItems(inner, ['group2'], { x: 16, y: 0 }, sequentialIds('copy'));
      expect(beside.doc.groups[gid('copy1')]).toMatchObject({ parentGroupId: 'group1', locked: false });
      expect(beside.doc.groups[gid('group1')]?.memberIds).toEqual(['item1', 'group2', 'copy1']);
      expect(parseDoc(beside.doc)).toMatchObject({ ok: true });
    });
  });

  it('skips fixtures, unknown ids and repeats', () => {
    const doc = createSampleDoc();
    const { doc: next, copies } = duplicateItems(doc, ['fixture1', 'nope', 'item7', 'item7'], { x: 16, y: 0 }, sequentialIds('copy'));
    expect(copies).toEqual(['copy1']);
    expect(Object.keys(next.fixtures)).toEqual(Object.keys(doc.fixtures));
    expect(next.itemOrder).toHaveLength(doc.itemOrder.length + 1);
    expect(duplicateItems(doc, [], { x: 16, y: 0 })).toEqual({ doc, copies: [], units: [] });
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
