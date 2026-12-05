import { describe, expect, it } from 'vitest';
import { createSampleDoc } from '../doc/testing';
import type { AreaId, Group, GroupId, ItemId, WallDoc } from '../doc/types';
import { sceneOf, unitPieces } from './scene';
import {
  addIds,
  areaClickSelection,
  canEditFixtures,
  isAreaId,
  selectedAreaIds,
  withoutAreaIds,
  clickSelection,
  isPieceMovable,
  liveSelection,
  lockedFixtureIds,
  marqueeIds,
  movableIds,
  PLANNING,
  removableIds,
  EDITING_WALL,
  layerClick,
  liveEnteredGroup,
  resolveClick,
  resolveClickTarget,
  resolveDoubleClick,
  selectAllIds,
  selectedLeafItems,
  selectionCount,
  selectedFixtureIds,
  selectedItems,
  toggleId,
  touches,
} from './selection';

// item1 frame, item2 canvas, item3 mirror, item4 tv (locked), item5 shelf, item6 object, item7 frame;
// fixture1 door, fixture2 window, fixture3 switch.
const doc = createSampleDoc();
const ui = { enteredGroupId: null };
const areaId = (raw: string): AreaId => raw as AreaId;

const withGroup = (base: WallDoc, groupId: string, change: Partial<Group>): WallDoc => {
  const group = base.groups[groupId as GroupId];
  if (group === undefined) throw new Error(`no group ${groupId}`);
  return { ...base, groups: { ...base.groups, [groupId]: { ...group, ...change } } };
};
const withItem = (base: WallDoc, itemId: string, change: { locked: boolean }): WallDoc => {
  const item = base.items[itemId as ItemId];
  if (item === undefined) throw new Error(`no item ${itemId}`);
  return { ...base, items: { ...base.items, [itemId]: { ...item, ...change } } };
};

// group1 Outer = [item1, group2]; group2 Inner = [item2, item3]. item4..item7 are in no group.
describe('resolveClick', () => {
  it('resolves a loose item or a fixture to itself, and anything else to nothing', () => {
    expect(resolveClickTarget(doc, ui, 'item7')).toBe('item7');
    expect(resolveClickTarget(doc, ui, 'fixture3')).toBe('fixture3');
    // A click lands on a piece, never on a group as such.
    expect(resolveClickTarget(doc, ui, 'group1')).toBeNull();
    expect(resolveClickTarget(doc, ui, 'gone')).toBeNull();
    expect(resolveClickTarget(doc, ui, 'constructor')).toBeNull();
  });

  it('at wall level an item in a group, however deep, is its outermost group', () => {
    expect(resolveClick(doc, ui, 'item1')).toEqual({ target: 'group1', enteredGroupId: null });
    expect(resolveClick(doc, ui, 'item2')).toEqual({ target: 'group1', enteredGroupId: null });
    expect(resolveClick(doc, ui, 'item3')).toEqual({ target: 'group1', enteredGroupId: null });
  });

  it('inside the entered group it is that group’s direct member: the item, or the nested group it is in', () => {
    const entered = { enteredGroupId: 'group1' };
    expect(resolveClick(doc, entered, 'item1')).toEqual({ target: 'item1', enteredGroupId: 'group1' });
    expect(resolveClick(doc, entered, 'item2')).toEqual({ target: 'group2', enteredGroupId: 'group1' });
    expect(resolveClick(doc, { enteredGroupId: 'group2' }, 'item3')).toEqual({ target: 'item3', enteredGroupId: 'group2' });
  });

  it('outside the entered group it leaves it: one level inside the group around it, otherwise to the wall', () => {
    // In the nested group, a click on a piece of the outer group steps out one level.
    expect(resolveClick(doc, { enteredGroupId: 'group2' }, 'item1')).toEqual({ target: 'item1', enteredGroupId: 'group1' });
    // A click on a loose piece, or a fixture, goes all the way out.
    expect(resolveClick(doc, { enteredGroupId: 'group2' }, 'item7')).toEqual({ target: 'item7', enteredGroupId: null });
    expect(resolveClick(doc, { enteredGroupId: 'group1' }, 'item7')).toEqual({ target: 'item7', enteredGroupId: null });
    expect(resolveClick(doc, { enteredGroupId: 'group1' }, 'fixture3')).toEqual({ target: 'fixture3', enteredGroupId: null });
  });

  it('an entered group the doc no longer has counts as none', () => {
    expect(liveEnteredGroup(doc, 'gone')).toBeNull();
    expect(liveEnteredGroup(doc, 'group2')).toBe('group2');
    expect(liveEnteredGroup(doc, null)).toBeNull();
    expect(resolveClick(doc, { enteredGroupId: 'gone' }, 'item2')).toEqual({ target: 'group1', enteredGroupId: null });
  });
});

describe('resolveDoubleClick', () => {
  it('enters the group a click selects, and selects its member under the pointer', () => {
    expect(resolveDoubleClick(doc, ui, 'item1')).toEqual({ target: 'item1', enteredGroupId: 'group1' });
    // One level at a time: the first double-click on a nested piece gets as far as the nested group.
    expect(resolveDoubleClick(doc, ui, 'item2')).toEqual({ target: 'group2', enteredGroupId: 'group1' });
    expect(resolveDoubleClick(doc, { enteredGroupId: 'group1' }, 'item2')).toEqual({ target: 'item2', enteredGroupId: 'group2' });
  });

  it('is nothing where a click selects a plain piece or a fixture', () => {
    expect(resolveDoubleClick(doc, ui, 'item7')).toBeNull();
    expect(resolveDoubleClick(doc, { enteredGroupId: 'group1' }, 'item1')).toBeNull();
    expect(resolveDoubleClick(doc, ui, 'fixture1')).toBeNull();
    expect(resolveDoubleClick(doc, ui, 'gone')).toBeNull();
  });
});

describe('layerClick', () => {
  it('selects exactly the row and enters the group the row is inside', () => {
    expect(layerClick(doc, { enteredGroupId: null, selection: [] }, 'group1', false)).toEqual({ selection: ['group1'], enteredGroupId: null });
    expect(layerClick(doc, { enteredGroupId: null, selection: [] }, 'item1', false)).toEqual({ selection: ['item1'], enteredGroupId: 'group1' });
    expect(layerClick(doc, { enteredGroupId: null, selection: [] }, 'group2', false)).toEqual({ selection: ['group2'], enteredGroupId: 'group1' });
    expect(layerClick(doc, { enteredGroupId: 'group1', selection: ['item1'] }, 'item3', false)).toEqual({ selection: ['item3'], enteredGroupId: 'group2' });
    expect(layerClick(doc, { enteredGroupId: 'group2', selection: ['item3'] }, 'item7', false)).toEqual({ selection: ['item7'], enteredGroupId: null });
  });

  it('toggles with Shift at the same level, and starts again from another level', () => {
    expect(layerClick(doc, { enteredGroupId: 'group1', selection: ['item1'] }, 'group2', true)).toEqual({ selection: ['item1', 'group2'], enteredGroupId: 'group1' });
    expect(layerClick(doc, { enteredGroupId: 'group1', selection: ['item1', 'group2'] }, 'item1', true)).toEqual({ selection: ['group2'], enteredGroupId: 'group1' });
    expect(layerClick(doc, { enteredGroupId: 'group1', selection: ['item1'] }, 'item7', true)).toEqual({ selection: ['item7'], enteredGroupId: null });
  });

  it('is nothing for a fixture or an unknown id', () => {
    expect(layerClick(doc, { enteredGroupId: null, selection: [] }, 'fixture1', false)).toBeNull();
    expect(layerClick(doc, { enteredGroupId: null, selection: [] }, 'gone', false)).toBeNull();
  });
});

describe('toggleId, addIds and clickSelection', () => {
  it('toggles an id in at the end, or out', () => {
    expect(toggleId(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleId(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(toggleId([], 'a')).toEqual(['a']);
  });

  it('adds ids in order, once each', () => {
    expect(addIds(['a'], ['b', 'a', 'c', 'b'])).toEqual(['a', 'b', 'c']);
    expect(addIds(['a'], [])).toEqual(['a']);
  });

  it('a plain click selects one; an additive click toggles', () => {
    expect(clickSelection(['a', 'b'], 'c', false)).toEqual(['c']);
    expect(clickSelection(['a', 'b'], 'a', false)).toEqual(['a']);
    expect(clickSelection(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
    expect(clickSelection(['a', 'b'], 'a', true)).toEqual(['b']);
  });

  it('never changes the selection it is given', () => {
    const selection = ['a', 'b'];
    toggleId(selection, 'a');
    addIds(selection, ['c']);
    clickSelection(selection, 'c', true);
    expect(selection).toEqual(['a', 'b']);
  });
});

describe('touches', () => {
  const box = { x: 10, y: 10, w: 10, h: 10 };
  it('is true for an overlap, a shared edge or a shared corner, and false across a gap', () => {
    expect(touches(box, { x: 15, y: 15, w: 20, h: 20 })).toBe(true);
    expect(touches(box, { x: 12, y: 12, w: 2, h: 2 })).toBe(true);
    expect(touches(box, { x: 20, y: 0, w: 5, h: 50 })).toBe(true);
    expect(touches(box, { x: 20, y: 20, w: 5, h: 5 })).toBe(true);
    expect(touches(box, { x: 21, y: 10, w: 5, h: 5 })).toBe(false);
    expect(touches(box, { x: 10, y: 0, w: 10, h: 9 })).toBe(false);
  });
});

describe('marqueeIds', () => {
  const scene = sceneOf(doc);
  it('picks the items a marquee touches, back to front, a group whole, and never a fixture', () => {
    // The whole wall: the group once, every loose item, none of the three fixtures.
    expect(marqueeIds(scene, scene.wall)).toEqual(['group1', 'item4', 'item5', 'item6', 'item7']);
    // Touching one member of a group is enough to pick the whole group: the mirror at (80", 62").
    expect(marqueeIds(scene, { x: 85 * 16, y: 70 * 16, w: 16, h: 16 })).toEqual(['group1']);
    // Round the switch (40", 46") and the loose frame above it (40", 60").
    expect(marqueeIds(scene, { x: 39 * 16, y: 45 * 16, w: 4 * 16, h: 20 * 16 })).toEqual(['item7']);
    expect(marqueeIds(scene, { x: 0, y: 0, w: 16, h: 16 })).toEqual([]);
  });

  it('with a group entered, picks that group’s direct members and nothing outside it', () => {
    const inOuter = sceneOf(doc, PLANNING, 'group1');
    expect(marqueeIds(inOuter, inOuter.wall)).toEqual(['item1', 'group2']);
    const inInner = sceneOf(doc, PLANNING, 'group2');
    expect(marqueeIds(inInner, inInner.wall)).toEqual(['item2', 'item3']);
  });
});

describe('selectAllIds', () => {
  it('is every outermost group and loose unlocked item, back to front, and no fixtures', () => {
    // item4, the TV, is locked.
    expect(selectAllIds(doc)).toEqual(['group1', 'item5', 'item6', 'item7']);
  });

  it('with a group entered, is that group’s direct members', () => {
    expect(selectAllIds(doc, 'group1')).toEqual(['item1', 'group2']);
    expect(selectAllIds(doc, 'group2')).toEqual(['item2', 'item3']);
    expect(selectAllIds(doc, 'gone')).toEqual(['group1', 'item5', 'item6', 'item7']);
  });

  it('leaves out a group that a lock holds, and a locked member', () => {
    const lockedGroup = withGroup(doc, 'group1', { locked: true });
    expect(selectAllIds(lockedGroup)).toEqual(['item5', 'item6', 'item7']);
    expect(selectAllIds(lockedGroup, 'group1')).toEqual([]);
    const lockedMember = withItem(doc, 'item2', { locked: true });
    // One locked piece pins the group it is in, and the groups around that.
    expect(selectAllIds(lockedMember)).toEqual(['item5', 'item6', 'item7']);
    expect(selectAllIds(lockedMember, 'group1')).toEqual(['item1']);
    expect(selectAllIds(lockedMember, 'group2')).toEqual(['item3']);
  });
});

describe('reading a selection against the doc', () => {
  const selection = ['fixture3', 'item7', 'gone', 'item4', 'fixture1', 'item1'];

  it('finds the selected items and fixtures, in selection order', () => {
    expect(selectedItems(doc, selection).map((item) => item.id)).toEqual(['item7', 'item4', 'item1']);
    expect(selectedFixtureIds(doc, selection)).toEqual(['fixture3', 'fixture1']);
  });

  it('in Edit wall counts unlocked items and fixtures as movable, and not locked items or stale ids', () => {
    expect(movableIds(doc, selection, EDITING_WALL)).toEqual(['fixture3', 'item7', 'fixture1', 'item1']);
    expect(removableIds(doc, selection, EDITING_WALL)).toEqual(['fixture3', 'item7', 'fixture1', 'item1']);
    expect(lockedFixtureIds(doc, selection, EDITING_WALL)).toEqual([]);
  });

  it('in planning leaves every fixture out of what moves and what Delete removes', () => {
    expect(movableIds(doc, selection, PLANNING)).toEqual(['item7', 'item1']);
    expect(removableIds(doc, selection, PLANNING)).toEqual(['item7', 'item1']);
    expect(movableIds(doc, ['fixture1', 'fixture2', 'fixture3'], PLANNING)).toEqual([]);
    expect(lockedFixtureIds(doc, selection, PLANNING)).toEqual(['fixture3', 'fixture1']);
  });

  it('drops ids the doc no longer has', () => {
    expect(liveSelection(doc, selection)).toEqual(['fixture3', 'item7', 'item4', 'fixture1', 'item1']);
  });
});

describe('canEditFixtures and isPieceMovable', () => {
  it('wall features are editable only while the wall is open for editing', () => {
    expect(canEditFixtures(PLANNING)).toBe(false);
    expect(canEditFixtures(EDITING_WALL)).toBe(true);
    // The wall-edit store's state is one of these.
    expect(canEditFixtures({ open: true, features: true })).toBe(true);
  });

  it('a fixture of any type moves only in Edit wall; an item moves unless it is locked, in either state', () => {
    for (const fixture of ['fixture1', 'fixture2', 'fixture3']) {
      expect(isPieceMovable(doc, PLANNING, fixture)).toBe(false);
      expect(isPieceMovable(doc, EDITING_WALL, fixture)).toBe(true);
    }
    for (const setup of [PLANNING, EDITING_WALL]) {
      expect(isPieceMovable(doc, setup, 'item1')).toBe(true);
      expect(isPieceMovable(doc, setup, 'item4')).toBe(false);
      expect(isPieceMovable(doc, setup, 'gone')).toBe(false);
    }
  });
});

describe('sceneOf', () => {
  it('locks every fixture outside Edit wall, which is also what it does when not told', () => {
    for (const scene of [sceneOf(doc), sceneOf(doc, PLANNING)]) {
      expect(scene.pieces.filter((p) => p.kind === 'fixture').map((p) => p.locked)).toEqual([true, true, true]);
      expect(scene.pieces.find((p) => p.id === 'item1')).toMatchObject({ locked: false });
      expect(scene.pieces.find((p) => p.id === 'item4')).toMatchObject({ locked: true });
    }
    expect(sceneOf(doc, EDITING_WALL).pieces.filter((p) => p.kind === 'fixture').map((p) => p.locked)).toEqual([false, false, false]);
    // Locked or not, a fixture is still something a moving piece snaps to.
    expect(sceneOf(doc, PLANNING).snap).toEqual(sceneOf(doc, EDITING_WALL).snap);
  });

  it('lists items back to front, then fixtures, then areas, with what each may do', () => {
    const scene = sceneOf(doc, EDITING_WALL);
    expect(scene.pieces.map((p) => p.id)).toEqual([...doc.itemOrder, 'fixture1', 'fixture2', 'fixture3', 'area1', 'area2']);
    expect(scene.pieces.find((p) => p.id === 'item4')).toMatchObject({ kind: 'item', locked: true, axes: 'xy' });
    expect(scene.pieces.find((p) => p.id === 'item1')).toMatchObject({ kind: 'item', locked: false, rect: Object.values(doc.items)[0]?.rect });
    // A door's box is its opening, from the floor; it slides along the floor only. With its
    // 3" casing it is `outer`, which is what a drag keeps on the wall (G6).
    expect(scene.pieces.find((p) => p.id === 'fixture1')).toEqual({
      id: 'fixture1',
      kind: 'fixture',
      rect: { x: 64, y: 0, w: 480, h: 1280 },
      locked: false,
      axes: 'x',
      outer: { x: 16, y: 0, w: 576, h: 1328 },
    });
    expect(scene.pieces.find((p) => p.id === 'fixture2')).toMatchObject({ axes: 'xy', rect: { x: 2400, y: 576 } });
    expect(scene.wall).toEqual({ x: 0, y: 0, w: 2880, h: 1536 });
    expect(scene.quantum).toBe(2);
  });

  it('has every area, of either kind, free to move while planning, and gives them to the snap source', () => {
    for (const scene of [sceneOf(doc, PLANNING), sceneOf(doc, EDITING_WALL)]) {
      expect(scene.pieces.find((p) => p.id === 'area1')).toEqual({ id: 'area1', kind: 'area', rect: doc.areas[areaId('area1')]?.rect, locked: false, axes: 'xy' });
      expect(scene.pieces.find((p) => p.id === 'area2')).toMatchObject({ kind: 'area', locked: false });
    }
    expect(sceneOf(doc).snap?.areas?.map((a) => `${a.id}:${a.kind}`)).toEqual(['area1:layout', 'area2:clear']);
  });
});

describe('areas in a selection', () => {
  it('a click on an area selects the area and leaves any group that is entered', () => {
    expect(resolveClick(doc, ui, 'area1')).toEqual({ target: 'area1', enteredGroupId: null });
    expect(resolveClick(doc, { enteredGroupId: 'group1' }, 'area2')).toEqual({ target: 'area2', enteredGroupId: null });
    expect(resolveDoubleClick(doc, ui, 'area1')).toBeNull();
  });

  it('an area is never picked up by a marquee or Select all, even one that covers it', () => {
    const scene = sceneOf(doc);
    expect(marqueeIds(scene, scene.wall)).not.toContain('area1');
    expect(marqueeIds(scene, { x: 0, y: 0, w: 16, h: 16 })).toEqual([]);
    expect(selectAllIds(doc)).not.toContain('area1');
    expect(selectAllIds(doc)).not.toContain('area2');
  });

  it('is kept by liveSelection while the doc has it, and counted once', () => {
    expect(liveSelection(doc, ['area1', 'gone'])).toEqual(['area1']);
    expect(selectionCount(doc, ['area1'])).toBe(1);
    expect(selectedAreaIds(doc, ['item1', 'area2'])).toEqual(['area2']);
    expect(isAreaId(doc, 'area1')).toBe(true);
    expect(isAreaId(doc, 'item1')).toBe(false);
    expect(isAreaId(doc, 'toString')).toBe(false);
  });

  it('is not a piece: nothing moves, removes or locks it through the piece rules', () => {
    expect(movableIds(doc, ['area1'], EDITING_WALL)).toEqual([]);
    expect(removableIds(doc, ['area1'], EDITING_WALL)).toEqual([]);
    expect(isPieceMovable(doc, EDITING_WALL, 'area1')).toBe(false);
    expect(selectedItems(doc, ['area1'])).toEqual([]);
    expect(selectedLeafItems(doc, ['area1'])).toEqual([]);
    expect(layerClick(doc, { enteredGroupId: null, selection: [] }, 'area1', false)).toBeNull();
  });

  it('a Shift-click on a piece’s Layers row while an area is selected replaces the area', () => {
    expect(layerClick(doc, { enteredGroupId: null, selection: ['area1'] }, 'item7', true)).toEqual({ selection: ['item7'], enteredGroupId: null });
    expect(withoutAreaIds(doc, ['area1', 'item7', 'fixture1'])).toEqual(['item7', 'fixture1']);
  });

  it('a Layers click selects an area alone; with Shift it only takes a selected area out', () => {
    expect(areaClickSelection(['item1', 'item7'], 'area1', false)).toEqual(['area1']);
    expect(areaClickSelection(['item1', 'item7'], 'area1', true)).toEqual(['area1']);
    expect(areaClickSelection(['area1'], 'area1', true)).toEqual([]);
    expect(areaClickSelection(['area1'], 'area1', false)).toEqual(['area1']);
    expect(areaClickSelection(['area1'], 'area2', true)).toEqual(['area2']);
  });
});

describe('a selection with groups in it', () => {
  it('a group id stands for all its pieces when it moves, and for none when a lock holds one of them', () => {
    expect(movableIds(doc, ['group1', 'item7'], PLANNING)).toEqual(['item1', 'item2', 'item3', 'item7']);
    // A piece named with the group that holds it comes out once.
    expect(movableIds(doc, ['group1', 'item2'], PLANNING)).toEqual(['item1', 'item2', 'item3']);
    expect(movableIds(withGroup(doc, 'group1', { locked: true }), ['group1', 'item7'], PLANNING)).toEqual(['item7']);
    // The nested group locked: it does not move, and neither does the group around it.
    const innerLocked = withGroup(doc, 'group2', { locked: true });
    expect(movableIds(innerLocked, ['group1'], PLANNING)).toEqual([]);
    expect(movableIds(innerLocked, ['group2'], PLANNING)).toEqual([]);
    // But a piece of the outer group that the lock does not reach still moves alone.
    expect(movableIds(innerLocked, ['item1'], PLANNING)).toEqual(['item1']);
    expect(movableIds(withItem(doc, 'item3', { locked: true }), ['group1'], PLANNING)).toEqual([]);
  });

  it('a piece in a locked group is not movable, whichever group the lock is on (LOCK-2)', () => {
    const outerLocked = withGroup(doc, 'group1', { locked: true });
    for (const piece of ['item1', 'item2', 'item3']) expect(isPieceMovable(outerLocked, PLANNING, piece)).toBe(false);
    expect(isPieceMovable(outerLocked, PLANNING, 'item7')).toBe(true);
    const innerLocked = withGroup(doc, 'group2', { locked: true });
    expect(isPieceMovable(innerLocked, PLANNING, 'item1')).toBe(true);
    expect(isPieceMovable(innerLocked, PLANNING, 'item2')).toBe(false);
  });

  it('reads the pieces a selection stands for, counts it as a person would, and keeps live group ids', () => {
    expect(selectedLeafItems(doc, ['group2', 'item7', 'fixture1']).map((item) => item.id)).toEqual(['item2', 'item3', 'item7']);
    // Named directly, a group's members are not "selected items".
    expect(selectedItems(doc, ['group2', 'item7']).map((item) => item.id)).toEqual(['item7']);
    expect(selectionCount(doc, ['group1', 'item7', 'fixture1', 'gone'])).toBe(3);
    expect(selectionCount(doc, ['group1', 'item2'])).toBe(1);
    expect(liveSelection(doc, ['group1', 'gone', 'item7', 'group9'])).toEqual(['group1', 'item7']);
  });
});

describe('sceneOf with groups', () => {
  it('gives each piece the unit a click on it selects, and the member a double-click would pick', () => {
    const scene = sceneOf(doc);
    expect(scene.entered).toBeUndefined();
    expect(scene.pieces.find((p) => p.id === 'item1')).toMatchObject({ unit: 'group1', inner: 'item1' });
    expect(scene.pieces.find((p) => p.id === 'item2')).toMatchObject({ unit: 'group1', inner: 'group2' });
    const loose = scene.pieces.find((p) => p.id === 'item7');
    expect(loose?.unit).toBeUndefined();
    expect(loose?.outside).toBeUndefined();
    expect(unitPieces(scene, 'group1').map((p) => p.id)).toEqual(['item1', 'item2', 'item3']);
    expect(unitPieces(scene, 'item7').map((p) => p.id)).toEqual(['item7']);
  });

  it('with a group entered, its members are units and the rest of the wall is outside', () => {
    const scene = sceneOf(doc, PLANNING, 'group1');
    expect(scene.entered).toBe('group1');
    expect(scene.pieces.find((p) => p.id === 'item1')).toEqual({ id: 'item1', kind: 'item', rect: doc.items['item1' as ItemId]?.rect, locked: false, axes: 'xy' });
    expect(scene.pieces.find((p) => p.id === 'item3')).toMatchObject({ unit: 'group2', inner: 'item3' });
    expect(scene.pieces.find((p) => p.id === 'item7')).toMatchObject({ outside: true });
    expect(sceneOf(doc, PLANNING, 'gone').entered).toBeUndefined();
  });

  it('a lock anywhere in a unit locks every piece of it', () => {
    const outerLocked = sceneOf(withGroup(doc, 'group1', { locked: true }));
    expect(unitPieces(outerLocked, 'group1').map((p) => p.locked)).toEqual([true, true, true]);
    const oneLocked = withItem(doc, 'item3', { locked: true });
    expect(unitPieces(sceneOf(oneLocked), 'group1').map((p) => p.locked)).toEqual([true, true, true]);
    // Entered, the pieces are picked apart: only the locked one, and the nested group it pins, stay.
    const entered = sceneOf(oneLocked, PLANNING, 'group1');
    expect(entered.pieces.find((p) => p.id === 'item1')?.locked).toBe(false);
    expect(unitPieces(entered, 'group2').map((p) => p.locked)).toEqual([true, true]);
    // A locked group, entered: nothing in it moves.
    const lockedEntered = sceneOf(withGroup(doc, 'group1', { locked: true }), PLANNING, 'group1');
    expect(lockedEntered.pieces.filter((p) => p.kind === 'item' && p.outside !== true).map((p) => p.locked)).toEqual([true, true, true]);
  });
});
