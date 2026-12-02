import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from './defaults';
import {
  flattenOrder,
  GROUP_REFUSALS,
  groupBounds,
  groupChain,
  groupItems,
  groupOf,
  isEffectivelyLocked,
  isGroupId,
  isGroupLocked,
  leafItemIds,
  leafItems,
  lockingGroup,
  memberUnits,
  moveUnitToRow,
  nextGroupName,
  orderTree,
  outermostGroup,
  parentGroupId,
  piecesName,
  renamedGroup,
  reorderUnits,
  selectionLeaves,
  selectionUnits,
  siblingsOf,
  ungroup,
  unitOf,
  wallUnits,
  withEffectiveLocks,
} from './groups';
import { newGroupId, newItemId, sequentialIds } from './ids';
import { parseDoc } from './schema';
import { createSampleDoc } from './testing';
import type { Group, GroupId, ItemId, WallDoc } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);
const gid = (raw: string): GroupId => newGroupId(() => raw);

/** Six 8" x 10" frames a..f in a row at y = 40", 12" apart from x = 20", back to front in that order. */
function sixFrames(): WallDoc {
  const doc = createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' });
  ['a', 'b', 'c', 'd', 'e', 'f'].forEach((name, i) => {
    const frame = createFrame(rect(inches(20 + i * 12), inches(40), inches(8), inches(10)), { id: id(name), label: `Frame ${name}` });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  });
  return doc;
}

/** Groups `ids`, with the new group called `as`. Throws when it is refused. */
function grouped(doc: WallDoc, ids: readonly string[], as: string): WallDoc {
  const result = groupItems(doc, ids, () => as);
  if (!result.ok) throw new Error(result.message);
  return result.doc;
}

const valid = (doc: WallDoc): void => {
  expect(parseDoc(doc)).toEqual({ ok: true, doc });
};

const withGroup = (doc: WallDoc, groupId: string, change: Partial<Group>): WallDoc => {
  const group = doc.groups[gid(groupId)];
  if (group === undefined) throw new Error(`no group ${groupId}`);
  return { ...doc, groups: { ...doc.groups, [groupId]: { ...group, ...change } } };
};

// The sample doc: group1 Outer = [item1, group2]; group2 Inner = [item2, item3].
const sample = createSampleDoc();

describe('reading groups', () => {
  it('finds a group, its parent and the chain of groups around a piece', () => {
    expect(groupOf(sample, 'group1')?.name).toBe('Outer');
    expect(groupOf(sample, 'item1')).toBeUndefined();
    expect(groupOf(sample, 'constructor')).toBeUndefined();
    expect(isGroupId(sample, 'group2')).toBe(true);
    expect(isGroupId(sample, 'item2')).toBe(false);
    expect(parentGroupId(sample, 'item1')).toBe('group1');
    expect(parentGroupId(sample, 'item2')).toBe('group2');
    expect(parentGroupId(sample, 'group2')).toBe('group1');
    expect(parentGroupId(sample, 'group1')).toBeNull();
    expect(parentGroupId(sample, 'item7')).toBeNull();
    expect(parentGroupId(sample, 'gone')).toBeNull();
    expect(groupChain(sample, 'item3').map((g) => g.id)).toEqual(['group1', 'group2']);
    expect(groupChain(sample, 'group2').map((g) => g.id)).toEqual(['group1']);
    expect(groupChain(sample, 'item7')).toEqual([]);
  });

  it('outermostGroup is the top of that chain, or null for a loose piece', () => {
    expect(outermostGroup(sample, 'item3')?.id).toBe('group1');
    expect(outermostGroup(sample, 'item1')?.id).toBe('group1');
    expect(outermostGroup(sample, 'item7')).toBeNull();
    expect(outermostGroup(sample, 'gone')).toBeNull();
  });

  it('leafItems are every piece in the group at any depth, back to front', () => {
    expect(leafItemIds(sample, 'group1')).toEqual(['item1', 'item2', 'item3']);
    expect(leafItems(sample, 'group2').map((item) => item.id)).toEqual(['item2', 'item3']);
    expect(leafItemIds(sample, 'gone')).toEqual([]);
  });

  it('groupBounds is the box round all of them', () => {
    // item1 60..76 x 48..68; item2 80..92 x 48..60; item3 80..92 x 62..74.
    expect(groupBounds(sample, 'group1')).toEqual(rect(inches(60), inches(48), inches(32), inches(26)));
    expect(groupBounds(sample, 'group2')).toEqual(rect(inches(80), inches(48), inches(12), inches(26)));
    expect(groupBounds(sample, 'gone')).toBeNull();
  });

  it('survives a doc whose groups point at each other in a circle', () => {
    const loop = withGroup(withGroup(sample, 'group1', { parentGroupId: gid('group2') }), 'group2', { memberIds: [id('item2'), gid('group1')] });
    expect(groupChain(loop, 'item2').length).toBeLessThanOrEqual(3);
    expect(leafItemIds(loop, 'group1').length).toBeLessThanOrEqual(3);
  });
});

describe('locks', () => {
  it('an item is effectively locked by its own lock or by any group around it', () => {
    expect(isEffectivelyLocked(sample, 'item1')).toBe(false);
    expect(isEffectivelyLocked(sample, 'item4')).toBe(true);
    expect(isEffectivelyLocked(sample, 'gone')).toBe(false);
    const outer = withGroup(sample, 'group1', { locked: true });
    for (const piece of ['item1', 'item2', 'item3']) expect(isEffectivelyLocked(outer, piece)).toBe(true);
    expect(isEffectivelyLocked(outer, 'item7')).toBe(false);
    const inner = withGroup(sample, 'group2', { locked: true });
    expect(isEffectivelyLocked(inner, 'item1')).toBe(false);
    expect(isEffectivelyLocked(inner, 'item2')).toBe(true);
    expect(lockingGroup(inner, 'item2')?.id).toBe('group2');
    expect(lockingGroup(outer, 'item2')?.id).toBe('group1');
    expect(lockingGroup(sample, 'item2')).toBeNull();
  });

  it('a group is locked by its own lock or its parent’s', () => {
    expect(isGroupLocked(sample, 'group2')).toBe(false);
    expect(isGroupLocked(withGroup(sample, 'group1', { locked: true }), 'group2')).toBe(true);
    expect(isGroupLocked(withGroup(sample, 'group2', { locked: true }), 'group1')).toBe(false);
    expect(isGroupLocked(sample, 'gone')).toBe(false);
  });

  it('withEffectiveLocks shows a piece its group holds as locked, and passes the rest through', () => {
    const outer = withGroup(sample, 'group1', { locked: true });
    const items = [outer.items[id('item1')]!, outer.items[id('item7')]!, outer.items[id('item4')]!];
    const seen = withEffectiveLocks(outer, items);
    expect(seen.map((item) => item.locked)).toEqual([true, false, true]);
    expect(seen[1]).toBe(items[1]);
    expect(seen[2]).toBe(items[2]);
    expect(items[0]?.locked).toBe(false);
  });
});

describe('units', () => {
  it('an item or a group as one thing: its box, its pieces, and whether a lock holds it', () => {
    expect(unitOf(sample, 'item7')).toMatchObject({ kind: 'item', id: 'item7', pinned: false, locked: false, name: 'Frame' });
    expect(unitOf(sample, 'item4')).toMatchObject({ kind: 'item', pinned: true, locked: true });
    const outer = unitOf(sample, 'group1');
    expect(outer).toMatchObject({ kind: 'group', id: 'group1', name: 'Outer', pinned: false, locked: false, rect: groupBounds(sample, 'group1') });
    expect(outer?.leaves.map((leaf) => leaf.id)).toEqual(['item1', 'item2', 'item3']);
    expect(unitOf(sample, 'fixture1')).toBeNull();
    expect(unitOf(sample, 'gone')).toBeNull();
    // One locked piece pins the group, though the group's own lock is off.
    const one = { ...sample, items: { ...sample.items, [id('item3')]: { ...sample.items[id('item3')]!, locked: true } } };
    expect(unitOf(one, 'group1')).toMatchObject({ pinned: true, locked: false });
    expect(unitOf(one, 'item1')).toMatchObject({ pinned: false });
  });

  it('selectionUnits skips fixtures, stale ids, repeats and anything inside a selected group', () => {
    expect(selectionUnits(sample, ['item7', 'fixture1', 'gone', 'group1', 'item7', 'item2', 'group2']).map((unit) => unit.id)).toEqual(['item7', 'group1']);
    expect(selectionLeaves(sample, ['group2', 'item1']).map((leaf) => leaf.id)).toEqual(['item2', 'item3', 'item1']);
  });

  it('lists the wall’s units and a group’s members, back to front', () => {
    expect(wallUnits(sample).map((unit) => unit.id)).toEqual(['group1', 'item4', 'item5', 'item6', 'item7']);
    expect(memberUnits(sample, 'group1').map((unit) => unit.id)).toEqual(['item1', 'group2']);
    expect(memberUnits(sample, 'group2').map((unit) => unit.id)).toEqual(['item2', 'item3']);
    expect(memberUnits(sample, 'gone')).toEqual([]);
  });

  it('names a set of pieces for an undo label', () => {
    expect(piecesName(sample, ['item7'])).toBe('Frame');
    expect(piecesName(sample, ['item2', 'item3'])).toBe('Inner');
    expect(piecesName(sample, ['item3', 'item1', 'item2'])).toBe('Outer');
    expect(piecesName(sample, ['item1', 'item2'])).toBe('2 pieces');
    expect(piecesName(sample, ['item1', 'item7'])).toBe('2 pieces');
    expect(piecesName(sample, ['gone'])).toBe('1 piece');
    expect(piecesName(sample, [])).toBe('0 pieces');
  });
});

describe('groupItems', () => {
  it('groups loose pieces as Group 1, unlocked, with no layout, and leaves the given doc alone', () => {
    const doc = sixFrames();
    const before = structuredClone(doc);
    const result = groupItems(doc, ['a', 'c', 'e'], sequentialIds('g'));
    if (!result.ok) throw new Error(result.message);
    expect(doc).toEqual(before);
    expect(result.groupId).toBe('g1');
    expect(result.doc.groups[gid('g1')]).toEqual({ id: 'g1', name: 'Group 1', memberIds: ['a', 'c', 'e'], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 });
    for (const name of ['a', 'c', 'e']) expect(result.doc.items[id(name)]?.groupId).toBe('g1');
    expect(result.doc.items[id('b')]?.groupId).toBeNull();
    // Pieces it did not touch are the very same objects.
    expect(result.doc.items[id('b')]).toBe(doc.items[id('b')]);
    valid(result.doc);
  });

  it('makes the group’s pieces neighbours in the z-order, at the place of the top-most one', () => {
    const doc = grouped(sixFrames(), ['a', 'c', 'e'], 'g1');
    expect(doc.itemOrder).toEqual(['b', 'd', 'a', 'c', 'e', 'f']);
    // Members are listed back to front whatever order they were picked in.
    expect(grouped(sixFrames(), ['e', 'a', 'c'], 'g1').groups[gid('g1')]?.memberIds).toEqual(['a', 'c', 'e']);
  });

  it('numbers groups with the lowest free number', () => {
    let doc = grouped(sixFrames(), ['a', 'b'], 'g1');
    expect(nextGroupName(doc)).toBe('Group 2');
    doc = grouped(doc, ['c', 'd'], 'g2');
    expect(doc.groups[gid('g2')]?.name).toBe('Group 2');
    const { doc: without } = ungroup(doc, ['g1']);
    expect(nextGroupName(without)).toBe('Group 1');
    expect(nextGroupName(renamedGroup(doc, 'g1', 'Sofa cluster'))).toBe('Group 1');
  });

  it('never groups a fixture, and needs two things to group', () => {
    expect(groupItems(sample, ['item7', 'fixture1'])).toEqual({ ok: false, reason: 'too-few', message: GROUP_REFUSALS['too-few'] });
    expect(groupItems(sample, ['item7'])).toMatchObject({ ok: false, reason: 'too-few' });
    expect(groupItems(sample, [])).toMatchObject({ ok: false, reason: 'too-few' });
    // item5 is the shelf: it can be grouped, and what is on it (item6) follows it without joining.
    const result = groupItems(sample, ['item7', 'fixture1', 'item5'], () => 'g');
    if (!result.ok) throw new Error(result.message);
    expect(result.doc.groups[gid('g')]?.memberIds).toEqual(['item5', 'item7']);
    expect(result.doc.items['item6' as ItemId]).toBe(sample.items['item6' as ItemId]);
    expect(result.doc.fixtures).toBe(sample.fixtures);
    valid(result.doc);
  });

  it('a group and loose pieces make a group that holds the group (A-13)', () => {
    const doc = grouped(grouped(sixFrames(), ['a', 'b'], 'inner'), ['inner', 'd'], 'outer');
    expect(doc.groups[gid('outer')]).toMatchObject({ memberIds: ['inner', 'd'], parentGroupId: null, name: 'Group 2' });
    expect(doc.groups[gid('inner')]).toMatchObject({ memberIds: ['a', 'b'], parentGroupId: 'outer' });
    expect(doc.items[id('d')]?.groupId).toBe('outer');
    expect(doc.items[id('a')]?.groupId).toBe('inner');
    expect(doc.itemOrder).toEqual(['c', 'a', 'b', 'd', 'e', 'f']);
    valid(doc);
  });

  it('members of one group become a nested group there, in the parent’s list where the first of them was', () => {
    const doc = grouped(grouped(sixFrames(), ['a', 'b', 'c', 'd'], 'outer'), ['b', 'c'], 'inner');
    expect(doc.groups[gid('outer')]?.memberIds).toEqual(['a', 'inner', 'd']);
    expect(doc.groups[gid('inner')]).toMatchObject({ memberIds: ['b', 'c'], parentGroupId: 'outer' });
    expect(doc.itemOrder).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    valid(doc);
    // Split members stay one block inside the parent's block.
    const split = grouped(grouped(sixFrames(), ['a', 'b', 'c', 'd'], 'outer'), ['a', 'c'], 'inner');
    expect(split.itemOrder).toEqual(['b', 'a', 'c', 'd', 'e', 'f']);
    expect(split.groups[gid('outer')]?.memberIds).toEqual(['inner', 'b', 'd']);
    valid(split);
  });

  it('m13: refuses to group every member of a group, which would leave that group with one thing in it', () => {
    const doc = grouped(sixFrames(), ['a', 'b', 'c'], 'outer');
    expect(groupItems(doc, ['a', 'b', 'c'])).toEqual({ ok: false, reason: 'whole-group', message: GROUP_REFUSALS['whole-group'] });
    expect(groupItems(doc, ['c', 'a', 'b', 'a'])).toMatchObject({ ok: false, reason: 'whole-group' });
    expect(groupItems(doc, ['a', 'b'], () => 'inner')).toMatchObject({ ok: true });
    // At wall level there is nothing to leave with one member: everything on the wall can be one group.
    expect(groupItems(sixFrames(), ['a', 'b', 'c', 'd', 'e', 'f'], () => 'all')).toMatchObject({ ok: true });
  });

  it('refuses a third level, every way one could be made', () => {
    const nested = grouped(grouped(sixFrames(), ['a', 'b'], 'inner'), ['inner', 'c'], 'outer');
    const tooDeep = { ok: false, reason: 'too-deep', message: GROUP_REFUSALS['too-deep'] };
    // A group that already holds a group, put into another.
    expect(groupItems(nested, ['outer', 'e'])).toEqual(tooDeep);
    // Pieces inside a nested group, grouped again.
    expect(groupItems(nested, ['a', 'b'])).toEqual(tooDeep);
    // A nested group and its sibling, grouped inside their parent.
    expect(groupItems(nested, ['inner', 'c'])).toEqual(tooDeep);
    // Two top-level groups, one of which holds a group.
    const two = grouped(nested, ['e', 'f'], 'other');
    expect(groupItems(two, ['outer', 'other'])).toEqual(tooDeep);
    // Two plain groups are fine.
    const plain = grouped(grouped(sixFrames(), ['a', 'b'], 'one'), ['c', 'd'], 'two');
    expect(groupItems(plain, ['one', 'two'])).toMatchObject({ ok: true });
  });

  it('refuses pieces that are not in the same place', () => {
    const doc = grouped(sixFrames(), ['a', 'b'], 'g1');
    expect(groupItems(doc, ['a', 'e'])).toEqual({ ok: false, reason: 'different-parents', message: GROUP_REFUSALS['different-parents'] });
    const two = grouped(doc, ['c', 'd'], 'g2');
    expect(groupItems(two, ['a', 'c'])).toMatchObject({ ok: false, reason: 'different-parents' });
  });

  it('makes a real id when no generator is given', () => {
    const result = groupItems(sixFrames(), ['a', 'b']);
    expect(result.ok && result.groupId).toMatch(/.{8,}/);
  });
});

describe('ungroup', () => {
  it('sends the members back to the wall where they are, and forgets the group’s position reference', () => {
    const base = grouped(sixFrames(), ['a', 'c', 'e'], 'g1');
    const doc: WallDoc = { ...base, positionRefs: { g1: { x: 'center' }, a: { y: 'ceiling' } } };
    const { doc: next, released, dissolved } = ungroup(doc, ['g1']);
    expect(released).toEqual(['a', 'c', 'e']);
    expect(dissolved).toEqual(['g1']);
    expect(next.groups).toEqual({});
    for (const item of Object.values(next.items)) expect(item.groupId).toBeNull();
    // Nothing moves, on the wall or in the z-order.
    expect(Object.values(next.items).map((item) => item.rect)).toEqual(Object.values(doc.items).map((item) => item.rect));
    expect(next.itemOrder).toEqual(doc.itemOrder);
    expect(next.positionRefs).toEqual({ a: { y: 'ceiling' } });
    valid(next);
    // The last reference going takes the table with it.
    expect(Object.hasOwn(ungroup({ ...base, positionRefs: { g1: { x: 'center' } } }, ['g1']).doc, 'positionRefs')).toBe(false);
  });

  it('dissolves one level: a nested group’s members go to the parent, an outer group’s nested group goes to the wall', () => {
    const inner = ungroup(sample, ['group2']);
    expect(inner.released).toEqual(['item2', 'item3']);
    expect(inner.doc.groups[gid('group1')]?.memberIds).toEqual(['item1', 'item2', 'item3']);
    expect(inner.doc.items[id('item2')]?.groupId).toBe('group1');
    valid(inner.doc);

    const outer = ungroup(sample, ['group1']);
    expect(outer.released).toEqual(['item1', 'group2']);
    expect(outer.doc.groups[gid('group2')]).toMatchObject({ parentGroupId: null, memberIds: ['item2', 'item3'] });
    expect(outer.doc.items[id('item1')]?.groupId).toBeNull();
    expect(Object.keys(outer.doc.groups)).toEqual(['group2']);
    valid(outer.doc);
  });

  it('dissolves a group and the group inside it together, and ignores ids that are not groups', () => {
    const both = ungroup(sample, ['group1', 'item7', 'gone', 'group2']);
    expect(both.dissolved).toEqual(['group1', 'group2']);
    // group2 was released by group1 and then dissolved itself: what is left to select is the pieces.
    expect(both.released).toEqual(['item1', 'item2', 'item3']);
    expect(both.doc.groups).toEqual({});
    valid(both.doc);
    expect(ungroup(sample, ['item7']).doc).toBe(sample);
  });

  it('group then ungroup gives back the doc, but for the z-order the grouping tidied', () => {
    const doc = sixFrames();
    const { doc: back } = ungroup(grouped(doc, ['a', 'c'], 'g1'), ['g1']);
    expect(back.items).toEqual(doc.items);
    expect(back.groups).toEqual(doc.groups);
    expect(back.itemOrder).toEqual(['b', 'a', 'c', 'd', 'e', 'f']);
  });
});

describe('renamedGroup', () => {
  it('renames, trims, and ignores an empty name, the same name or an unknown group', () => {
    expect(renamedGroup(sample, 'group1', '  Sofa cluster ').groups[gid('group1')]?.name).toBe('Sofa cluster');
    expect(renamedGroup(sample, 'group1', '   ')).toBe(sample);
    expect(renamedGroup(sample, 'group1', 'Outer')).toBe(sample);
    expect(renamedGroup(sample, 'gone', 'x')).toBe(sample);
    valid(renamedGroup(sample, 'group2', 'Pair'));
  });
});

describe('the z-order as a tree', () => {
  it('reads itemOrder as groups and pieces, back to front, and writes it back', () => {
    const tree = orderTree(sample);
    expect(tree.map((node) => node.id)).toEqual(['group1', 'item4', 'item5', 'item6', 'item7']);
    expect(siblingsOf(tree, 'group1').map((node) => node.id)).toEqual(['item1', 'group2']);
    expect(siblingsOf(tree, 'group2').map((node) => node.id)).toEqual(['item2', 'item3']);
    expect(siblingsOf(tree, null)).toBe(tree);
    expect(siblingsOf(tree, 'gone')).toEqual([]);
    expect(flattenOrder(tree)).toEqual(sample.itemOrder);
  });

  it('puts a group whose pieces are scattered where its top-most piece is', () => {
    const scattered: WallDoc = { ...sample, itemOrder: ['item2', 'item7', 'item1', 'item4', 'item3', 'item5', 'item6'].map(id) };
    const tree = orderTree(scattered);
    expect(tree.map((node) => node.id)).toEqual(['item7', 'item4', 'group1', 'item5', 'item6']);
    expect(flattenOrder(tree)).toEqual(['item7', 'item4', 'item1', 'item2', 'item3', 'item5', 'item6']);
    // An id in the order with no item behind it is passed over.
    expect(flattenOrder(orderTree({ ...sample, itemOrder: [id('ghost'), ...sample.itemOrder] }))).toEqual(sample.itemOrder);
  });

  it('brings a group to the front or sends it to the back as one block', () => {
    expect(reorderUnits(sample, ['group1'], 'front')).toEqual(['item4', 'item5', 'item6', 'item7', 'item1', 'item2', 'item3']);
    expect(reorderUnits(sample, ['item7', 'item5'], 'back')).toEqual(['item5', 'item7', 'item1', 'item2', 'item3', 'item4', 'item6']);
    expect(reorderUnits(sample, ['gone'], 'front')).toEqual(sample.itemOrder);
  });

  it('moves a member within its group, never out of it', () => {
    expect(reorderUnits(sample, ['item1'], 'front')).toEqual(['item2', 'item3', 'item1', 'item4', 'item5', 'item6', 'item7']);
    expect(reorderUnits(sample, ['group2'], 'back')).toEqual(['item2', 'item3', 'item1', 'item4', 'item5', 'item6', 'item7']);
    expect(reorderUnits(sample, ['item3'], 'back')).toEqual(['item1', 'item3', 'item2', 'item4', 'item5', 'item6', 'item7']);
    // Every result is still a z-order the schema accepts.
    valid({ ...sample, itemOrder: reorderUnits(sample, ['item3'], 'back') });
  });

  it('moves a unit to a row among its siblings, counted from the front', () => {
    // Top level, front first: item7, item6, item5, item4, group1.
    expect(moveUnitToRow(sample, 'group1', 0)).toEqual(['item4', 'item5', 'item6', 'item7', 'item1', 'item2', 'item3']);
    expect(moveUnitToRow(sample, 'group1', 2)).toEqual(['item4', 'item5', 'item1', 'item2', 'item3', 'item6', 'item7']);
    expect(moveUnitToRow(sample, 'item7', 99)).toEqual(['item7', 'item1', 'item2', 'item3', 'item4', 'item5', 'item6']);
    expect(moveUnitToRow(sample, 'item7', -3)).toEqual(sample.itemOrder);
    // In group1, front first: group2, item1.
    expect(moveUnitToRow(sample, 'item1', 0)).toEqual(['item2', 'item3', 'item1', 'item4', 'item5', 'item6', 'item7']);
    expect(moveUnitToRow(sample, 'item2', 0)).toEqual(['item1', 'item3', 'item2', 'item4', 'item5', 'item6', 'item7']);
    expect(moveUnitToRow(sample, 'gone', 0)).toEqual(sample.itemOrder);
  });
});
