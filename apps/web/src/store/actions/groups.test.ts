import { inches, rect, type Rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../../doc/defaults';
import { GROUP_REFUSALS, groupBounds, isEffectivelyLocked } from '../../doc/groups';
import { newGroupId, newItemId, sequentialIds } from '../../doc/ids';
import { parseDoc } from '../../doc/schema';
import type { GroupId, ItemId, WallDoc } from '../../doc/types';
import { IDLE, reduce, type InteractionEffect, type InteractionEvent } from '../../interaction/machine';
import { sceneOf } from '../../interaction/scene';
import { PLANNING } from '../../interaction/selection';
import { createWallEditStore } from '../../wallEdit/wallEditStore';
import { runCommand } from '../commands';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore, type UiStore } from '../uiStore';
import { alignSelection, distributeSelection } from './arrange';
import { groupSelection, moveGroupTo, removeGroup, renameGroup, ungroupSelection } from './groups';
import { bulkEdit, moveItem, removeItem, updateItem } from './items';
import { setPositionRef } from './position';
import {
  bringSelectionToFront,
  deleteSelection,
  duplicatePieces,
  duplicateSelection,
  moveItemToLayerRow,
  movePieces,
  nudgeSelection,
  rotatePieces,
  rotateSelection,
  selectAll,
  sendSelectionToBack,
  setItemsLocked,
  toggleLockSelection,
} from './selection';

const id = (raw: string): ItemId => newItemId(() => raw);
const gid = (raw: string): GroupId => newGroupId(() => raw);

/** Five 8" x 10" frames `a`..`e` in a row at y = 40", 12" apart from x = 20". Nothing is grouped or locked. */
function setup(): { store: DocStore; ui: UiStore } {
  const doc = createEmptyDoc();
  ['a', 'b', 'c', 'd', 'e'].forEach((name, i) => {
    const frame = createFrame(rect(inches(20 + i * 12), inches(40), inches(8), inches(10)), { id: id(name), label: `Frame ${name}`, frameColor: 'black' });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  });
  return { store: createDocStore(doc), ui: createUiStore() };
}

const docOf = (store: DocStore): WallDoc => store.getState().doc;
const select = (ui: UiStore, ...ids: string[]): void => ui.getState().setSelection(ids as ItemId[]);
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const valid = (store: DocStore): void => expect(parseDoc(docOf(store))).toMatchObject({ ok: true });
const rects = (store: DocStore): Record<string, Rect> => Object.fromEntries(Object.values(docOf(store).items).map((item) => [item.id, item.rect]));
const x = (store: DocStore, name: string): number => docOf(store).items[id(name)]?.rect.x ?? NaN;

/** `a`, `b` and `c` grouped as `g1` ("Group 1") and selected. */
function withGroup(): { store: DocStore; ui: UiStore } {
  const stores = setup();
  select(stores.ui, 'a', 'b', 'c');
  groupSelection(stores.store, stores.ui, sequentialIds('g'));
  return stores;
}

/** Runs a drag through the machine and applies its effects the way the canvas does. */
function drag(store: DocStore, ui: UiStore, pressed: string, dx: number, alt = false): InteractionEffect[] {
  const events: InteractionEvent[] = [
    {
      type: 'down',
      screen: { x: 0, y: 0 },
      wall: { x: 0, y: 0 },
      target: { kind: 'piece', id: pressed },
      mods: { shift: false, toggle: false, alt },
      selection: ui.getState().selection,
      scene: sceneOf(docOf(store), PLANNING, ui.getState().enteredGroupId),
    },
    { type: 'move', screen: { x: dx, y: 0 }, wall: { x: dx, y: 0 } },
    { type: 'up' },
  ];
  let state = IDLE;
  const all: InteractionEffect[] = [];
  for (const event of events) {
    const next = reduce(state, event);
    state = next.state;
    for (const effect of next.effects) {
      all.push(effect);
      if (effect.type === 'select') ui.getState().setSelection(effect.ids as ItemId[]);
      else if (effect.type === 'move') movePieces(store, effect.ids, effect.delta, PLANNING);
      else if (effect.type === 'duplicate') duplicatePieces(store, ui, effect.ids, effect.delta, sequentialIds('copy'));
    }
  }
  return all;
}

describe('groupSelection and ungroupSelection', () => {
  it('Cmd/Ctrl+G makes Group 1 of the selection, selects it, and is one undo step', () => {
    const { store, ui } = withGroup();
    expect(docOf(store).groups[gid('g1')]).toMatchObject({ name: 'Group 1', memberIds: ['a', 'b', 'c'] });
    expect(ui.getState().selection).toEqual(['g1']);
    expect(labels(store)).toEqual(['Group 3 pieces as Group 1']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).groups).toEqual({});
    expect(Object.values(docOf(store).items).every((item) => item.groupId === null)).toBe(true);
    store.getState().redo();
    expect(docOf(store).groups[gid('g1')]?.memberIds).toEqual(['a', 'b', 'c']);
  });

  it('a refusal changes nothing and leaves its sentence as the notice, which the next selection clears', () => {
    const { store, ui } = setup();
    select(ui, 'a');
    expect(groupSelection(store, ui)).toEqual({ ok: false, reason: 'too-few', message: GROUP_REFUSALS['too-few'] });
    expect(ui.getState().notice).toBe(GROUP_REFUSALS['too-few']);
    expect(store.getState().canUndo).toBe(false);
    select(ui, 'a', 'b');
    expect(ui.getState().notice).toBeNull();
  });

  it('a group inside a group works; a third level is refused with the message', () => {
    const { store, ui } = withGroup();
    select(ui, 'g1', 'd');
    expect(groupSelection(store, ui, () => 'g2')).toEqual({ ok: true, groupId: 'g2' });
    expect(docOf(store).groups[gid('g2')]).toMatchObject({ name: 'Group 2', memberIds: ['g1', 'd'] });
    expect(docOf(store).groups[gid('g1')]?.parentGroupId).toBe('g2');
    valid(store);
    select(ui, 'g2', 'e');
    expect(groupSelection(store, ui)).toMatchObject({ ok: false, reason: 'too-deep' });
    expect(ui.getState().notice).toBe('Groups nest one level deep: a group inside a group can’t hold another group.');
    expect(Object.keys(docOf(store).groups)).toEqual(['g1', 'g2']);
    // Inside the nested group, too.
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a', 'b');
    expect(groupSelection(store, ui)).toMatchObject({ ok: false, reason: 'too-deep' });
    expect(labels(store)).toHaveLength(2);
  });

  it('Shift+Cmd/Ctrl+G dissolves the group, keeps every piece where it is, and selects the pieces', () => {
    const { store, ui } = withGroup();
    const before = rects(store);
    expect(ungroupSelection(store, ui)).toBe(true);
    expect(docOf(store).groups).toEqual({});
    expect(rects(store)).toEqual(before);
    expect(ui.getState().selection).toEqual(['a', 'b', 'c']);
    expect(labels(store)).toEqual(['Group 3 pieces as Group 1', 'Ungroup Group 1']);
    valid(store);
    // Nothing to ungroup: not a step.
    expect(ungroupSelection(store, ui)).toBe(false);
    expect(labels(store)).toHaveLength(2);
  });

  it('ungrouping the entered group steps out to the group around it', () => {
    const { store, ui } = withGroup();
    select(ui, 'g1', 'd');
    groupSelection(store, ui, () => 'g2');
    ui.getState().setEnteredGroup(gid('g2'));
    select(ui, 'g1');
    ungroupSelection(store, ui);
    expect(ui.getState().enteredGroupId).toBe('g2');
    expect(ui.getState().selection).toEqual(['a', 'b', 'c']);
    expect(docOf(store).groups[gid('g2')]?.memberIds).toEqual(['a', 'b', 'c', 'd']);
    // And ungrouping a group from inside it leaves it.
    ui.getState().setEnteredGroup(gid('g2'));
    select(ui, 'g2');
    ungroupSelection(store, ui);
    expect(ui.getState().enteredGroupId).toBeNull();
    valid(store);
  });

  it('the keyboard commands group and ungroup, and are always the planner’s', () => {
    const { store, ui } = setup();
    const stores = { doc: store, ui, wallEdit: createWallEditStore() };
    select(ui, 'a', 'b');
    expect(runCommand('group', stores)).toBe(true);
    expect(Object.values(docOf(store).groups).map((g) => g.name)).toEqual(['Group 1']);
    expect(runCommand('ungroup', stores)).toBe(true);
    expect(docOf(store).groups).toEqual({});
    select(ui);
    expect(runCommand('group', stores)).toBe(true);
    expect(runCommand('ungroup', stores)).toBe(true);
  });

  it('renames a group as one step', () => {
    const { store } = withGroup();
    renameGroup(store, gid('g1'), 'Sofa cluster');
    expect(docOf(store).groups[gid('g1')]?.name).toBe('Sofa cluster');
    expect(labels(store).at(-1)).toBe('Rename Group 1');
    renameGroup(store, gid('g1'), ' ');
    renameGroup(store, gid('gone'), 'x');
    expect(labels(store)).toHaveLength(2);
  });
});

describe('a group as a unit (GROUP-4)', () => {
  it('a drag from any member moves all of them by the same amount in one undo step', () => {
    const { store, ui } = withGroup();
    const before = rects(store);
    drag(store, ui, 'g1', 48);
    for (const name of ['a', 'b', 'c']) expect(x(store, name)).toBe((before[name]?.x ?? NaN) + 48);
    expect(x(store, 'd')).toBe(before['d']?.x);
    expect(labels(store).at(-1)).toBe('Move Group 1');
    store.getState().undo();
    expect(rects(store)).toEqual(before);
  });

  it('nudge, a typed position, and removing act on the whole group', () => {
    const { store, ui } = withGroup();
    const before = rects(store);
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, PLANNING)).toBe(true);
    for (const name of ['a', 'b', 'c']) expect(x(store, name)).toBe((before[name]?.x ?? NaN) + 2);
    expect(labels(store).at(-1)).toBe('Nudge Group 1');
    moveGroupTo(store, gid('g1'), { x: inches(30), y: inches(20) });
    expect(groupBounds(docOf(store), 'g1')).toEqual(rect(inches(30), inches(20), inches(32), inches(10)));
    expect(docOf(store).items[id('b')]?.rect).toMatchObject({ x: inches(42), y: inches(20) });
    moveGroupTo(store, gid('gone'), { x: inches(0), y: inches(0) });

    const steps = labels(store).length;
    removeGroup(store, ui, gid('g1'));
    expect(Object.keys(docOf(store).items)).toEqual(['d', 'e']);
    expect(docOf(store).groups).toEqual({});
    expect(ui.getState().selection).toEqual([]);
    expect(labels(store)).toHaveLength(steps + 1);
    expect(labels(store).at(-1)).toBe('Remove Group 1');
    valid(store);
    // One undo brings back the group and all three members.
    store.getState().undo();
    expect(docOf(store).groups[gid('g1')]?.memberIds).toEqual(['a', 'b', 'c']);
    expect(Object.keys(docOf(store).items)).toHaveLength(5);
    valid(store);
  });

  it('removing the group that is entered leaves it', () => {
    const { store, ui } = withGroup();
    ui.getState().setEnteredGroup(gid('g1'));
    removeGroup(store, ui, gid('g1'));
    expect(ui.getState().enteredGroupId).toBeNull();
    removeGroup(store, ui, gid('g1'));
    expect(labels(store)).toHaveLength(2);
  });

  it('Delete removes a selected group with its members; removing the last member removes the group', () => {
    const { store, ui } = withGroup();
    expect(deleteSelection(store, ui, PLANNING)).toBe(true);
    expect(Object.keys(docOf(store).items)).toEqual(['d', 'e']);
    expect(docOf(store).groups).toEqual({});
    expect(labels(store).at(-1)).toBe('Remove Group 1');
    valid(store);

    const again = withGroup();
    setPositionRef(again.store, 'g1', 'x', 'center');
    expect(docOf(again.store).positionRefs).toEqual({ g1: { x: 'center' } });
    removeItem(again.store, id('a'));
    expect(docOf(again.store).groups[gid('g1')]?.memberIds).toEqual(['b', 'c']);
    // m13: a group is two things or more. With one left it is dissolved, and its position reference goes with it.
    const before = rects(again.store);
    const order = docOf(again.store).itemOrder;
    removeItem(again.store, id('b'));
    expect(docOf(again.store).groups).toEqual({});
    expect(docOf(again.store).items[id('c')]).toMatchObject({ groupId: null, locked: false });
    expect(rects(again.store)['c']).toEqual(before['c']);
    expect(docOf(again.store).itemOrder).toEqual(order.filter((other) => other !== 'b'));
    expect(docOf(again.store).positionRefs).toBeUndefined();
    valid(again.store);
    // One undo step: the group is back with both.
    again.store.getState().undo();
    expect(docOf(again.store).groups[gid('g1')]?.memberIds).toEqual(['b', 'c']);
    expect(docOf(again.store).positionRefs).toEqual({ g1: { x: 'center' } });
    valid(again.store);
  });

  it('m13: Delete inside an entered group dissolves it when one member is left, and the survivor is selectable at wall level', () => {
    const { store, ui } = withGroup();
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a', 'b');
    expect(deleteSelection(store, ui, PLANNING)).toBe(true);
    expect(docOf(store).groups).toEqual({});
    expect(docOf(store).items[id('c')]?.groupId).toBeNull();
    expect(docOf(store).itemOrder).toEqual(['c', 'd', 'e']);
    valid(store);
    store.getState().undo();
    expect(docOf(store).groups[gid('g1')]?.memberIds).toEqual(['a', 'b', 'c']);
  });

  it('m13: the survivor of a nested group joins the group around it, where the nested group was; a locked group’s lock stays on its survivor', () => {
    // g2 = [g1 = [a, b, c], d]; then g1 loses a and b.
    const { store, ui } = withGroup();
    select(ui, 'g1', 'd');
    groupSelection(store, ui, () => 'g2');
    removeItem(store, id('a'));
    removeItem(store, id('b'));
    expect(Object.keys(docOf(store).groups)).toEqual(['g2']);
    expect(docOf(store).groups[gid('g2')]?.memberIds).toEqual(['c', 'd']);
    expect(docOf(store).items[id('c')]?.groupId).toBe('g2');
    valid(store);
    // The outer group goes the same way, and a group that held a group hands it up.
    removeItem(store, id('d'));
    expect(docOf(store).groups).toEqual({});
    expect(docOf(store).items[id('c')]?.groupId).toBeNull();
    valid(store);

    const nested = withGroup();
    select(nested.ui, 'g1', 'd');
    groupSelection(nested.store, nested.ui, () => 'g2');
    removeItem(nested.store, id('d'));
    expect(docOf(nested.store).groups[gid('g1')]).toMatchObject({ parentGroupId: null, memberIds: ['a', 'b', 'c'] });
    expect(Object.keys(docOf(nested.store).groups)).toEqual(['g1']);
    valid(nested.store);

    // A locked group's survivor is still held: removing one piece never frees another.
    const held = withGroup();
    removeItem(held.store, id('a'));
    setItemsLocked(held.store, ['g1'], true);
    removeItem(held.store, id('b'));
    expect(docOf(held.store).groups).toEqual({});
    expect(docOf(held.store).items[id('c')]).toMatchObject({ groupId: null, locked: true });
    valid(held.store);
  });

  it('m13: removing a nested group leaves no one-member group behind', () => {
    // g2 = [g1 = [a, b, c], d]: with g1 gone, g2 would hold d alone.
    const { store, ui } = withGroup();
    select(ui, 'g1', 'd');
    groupSelection(store, ui, () => 'g2');
    removeGroup(store, ui, gid('g1'));
    expect(docOf(store).groups).toEqual({});
    expect(Object.keys(docOf(store).items)).toEqual(['d', 'e']);
    expect(docOf(store).items[id('d')]?.groupId).toBeNull();
    valid(store);
  });

  it('m13: grouping every member of the entered group is refused: it would be a group with one thing in it', () => {
    const { store, ui } = withGroup();
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a', 'b', 'c');
    expect(groupSelection(store, ui)).toEqual({ ok: false, reason: 'whole-group', message: GROUP_REFUSALS['whole-group'] });
    expect(ui.getState().notice).toBe(GROUP_REFUSALS['whole-group']);
    expect(Object.keys(docOf(store).groups)).toEqual(['g1']);
    // Some of them is still fine.
    select(ui, 'a', 'b');
    expect(groupSelection(store, ui, () => 'inner')).toEqual({ ok: true, groupId: 'inner' });
    expect(docOf(store).groups[gid('g1')]?.memberIds).toEqual(['inner', 'c']);
    valid(store);
  });

  it('Alt-drag and Cmd/Ctrl+D copy the group as Group 2 with its own members, selected as a group', () => {
    const { store, ui } = withGroup();
    const effects = drag(store, ui, 'g1', 800, true);
    expect(effects.at(-1)).toMatchObject({ type: 'duplicate', ids: ['g1'] });
    const groups = Object.values(docOf(store).groups);
    expect(groups.map((g) => g.name)).toEqual(['Group 1', 'Group 2']);
    const copy = groups[1];
    expect(copy?.memberIds).toHaveLength(3);
    expect(copy?.memberIds.some((member) => ['a', 'b', 'c'].includes(member))).toBe(false);
    expect(ui.getState().selection).toEqual([copy?.id]);
    expect(Object.keys(docOf(store).items)).toHaveLength(8);
    expect(labels(store).at(-1)).toBe('Duplicate Group 1');
    valid(store);
    store.getState().undo();
    expect(Object.keys(docOf(store).groups)).toEqual(['g1']);
    expect(Object.keys(docOf(store).items)).toHaveLength(5);

    select(ui, 'g1');
    ui.getState().setLastDuplicateOffset(null);
    expect(duplicateSelection(store, ui, sequentialIds('dup'))).toHaveLength(3);
    // The default offset clears the whole group: its width plus the gap.
    const made = docOf(store).groups[gid('dup1')];
    expect(made?.name).toBe('Group 2');
    expect(groupBounds(docOf(store), 'dup1')?.x).toBe(inches(20) + inches(32) + inches(2));
    valid(store);
  });

  it('duplicating some members of an entered group puts the copies in that group', () => {
    const { store, ui } = withGroup();
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'b');
    duplicateSelection(store, ui, sequentialIds('copy'));
    expect(docOf(store).groups[gid('g1')]?.memberIds).toEqual(['a', 'b', 'copy1', 'c']);
    expect(docOf(store).items[id('copy1')]?.groupId).toBe('g1');
    expect(ui.getState().selection).toEqual(['copy1']);
    valid(store);
  });

  it('bring to front and send to back move the whole block; a member moves within its group', () => {
    const { store, ui } = withGroup();
    expect(bringSelectionToFront(store, ui)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['d', 'e', 'a', 'b', 'c']);
    expect(labels(store).at(-1)).toBe('Bring Group 1 to front');
    expect(sendSelectionToBack(store, ui)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['a', 'b', 'c', 'd', 'e']);
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a');
    bringSelectionToFront(store, ui);
    expect(docOf(store).itemOrder).toEqual(['b', 'c', 'a', 'd', 'e']);
    // The Layers drag: the group to the front row, a member to the front of its group.
    expect(moveItemToLayerRow(store, gid('g1'), 0)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['d', 'e', 'b', 'c', 'a']);
    expect(labels(store).at(-1)).toBe('Reorder Group 1');
    expect(moveItemToLayerRow(store, id('b'), 0)).toBe(true);
    expect(docOf(store).itemOrder).toEqual(['d', 'e', 'c', 'a', 'b']);
    expect(moveItemToLayerRow(store, id('b'), 0)).toBe(false);
    valid(store);
  });

  it('select all picks outermost groups and loose pieces, or the entered group’s members', () => {
    const { store, ui } = withGroup();
    selectAll(store, ui);
    expect(ui.getState().selection).toEqual(['g1', 'd', 'e']);
    ui.getState().setEnteredGroup(gid('g1'));
    selectAll(store, ui);
    expect(ui.getState().selection).toEqual(['a', 'b', 'c']);
  });

  it('a bulk style edit reaches every piece of a selected group', () => {
    const { store } = withGroup();
    expect(bulkEdit(store, ['g1'], { field: 'frameColor', value: 'walnut' })).toMatchObject({ ok: true, label: 'Set frame colour on 3 pieces' });
    expect(['a', 'b', 'c', 'd'].map((name) => docOf(store).items[id(name)]).map((item) => (item?.type === 'frame' ? item.frameColor : null))).toEqual(['walnut', 'walnut', 'walnut', 'black']);
  });

  it('a group does not rotate, though a piece picked inside it does', () => {
    const { store, ui } = withGroup();
    const before = rects(store);
    expect(rotateSelection(store, ui)).toBe(true);
    expect(rotatePieces(store, ['g1'])).toEqual([]);
    expect(rects(store)).toEqual(before);
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a');
    rotateSelection(store, ui);
    expect(docOf(store).items[id('a')]?.rotation).toBe(90);
  });

  it('measuring a group another way is saved under the group’s id', () => {
    const { store } = withGroup();
    setPositionRef(store, 'g1', 'x', 'right');
    expect(docOf(store).positionRefs).toEqual({ g1: { x: 'right' } });
    expect(labels(store).at(-1)).toBe('Measure Group 1 from the right');
    valid(store);
  });
});

describe('a locked group (LOCK-2): nothing moves it or a piece in it', () => {
  /** Group 1 locked, selected at wall level. */
  function locked(): { store: DocStore; ui: UiStore; before: Record<string, Rect>; steps: number } {
    const { store, ui } = withGroup();
    setItemsLocked(store, ['g1'], true);
    return { store, ui, before: rects(store), steps: labels(store).length };
  }
  const unmoved = ({ store, before, steps }: ReturnType<typeof locked>): void => {
    expect(rects(store)).toEqual(before);
    expect(labels(store)).toHaveLength(steps);
  };

  it('locking is one step on the group alone, and Cmd/Ctrl+L toggles it', () => {
    const { store, ui } = withGroup();
    expect(toggleLockSelection(store, ui)).toBe(true);
    expect(docOf(store).groups[gid('g1')]?.locked).toBe(true);
    // The pieces' own locks are not touched.
    expect(Object.values(docOf(store).items).some((item) => item.locked)).toBe(false);
    expect(labels(store).at(-1)).toBe('Lock Group 1');
    toggleLockSelection(store, ui);
    expect(docOf(store).groups[gid('g1')]?.locked).toBe(false);
    expect(labels(store).at(-1)).toBe('Unlock Group 1');
    // A group and a piece together: locked together, unlocked together.
    select(ui, 'g1', 'd');
    toggleLockSelection(store, ui);
    expect([docOf(store).groups[gid('g1')]?.locked, docOf(store).items[id('d')]?.locked]).toEqual([true, true]);
    expect(labels(store).at(-1)).toBe('Lock 2 pieces');
    select(ui);
    expect(toggleLockSelection(store, ui)).toBe(false);
  });

  it('drag', () => {
    const s = locked();
    expect(drag(s.store, s.ui, 'g1', 48)).toEqual([]);
    unmoved(s);
  });

  it('multi-drag: the locked group stays while a loose piece dragged with it moves', () => {
    const s = locked();
    select(s.ui, 'g1', 'd');
    drag(s.store, s.ui, 'd', 48);
    expect(x(s.store, 'd')).toBe((s.before['d']?.x ?? NaN) + 48);
    for (const name of ['a', 'b', 'c']) expect(x(s.store, name)).toBe(s.before[name]?.x);
    expect(labels(s.store).at(-1)).toBe('Move Frame d');
  });

  it('nudge', () => {
    const s = locked();
    expect(nudgeSelection(s.store, s.ui, { x: 2, y: 0 }, PLANNING)).toBe(false);
    expect(movePieces(s.store, ['g1'], { x: 2, y: 0 }, PLANNING)).toEqual([]);
    expect(movePieces(s.store, ['a', 'b', 'c'], { x: 2, y: 0 }, PLANNING)).toEqual([]);
    unmoved(s);
  });

  it('typed position, on the group and on a member', () => {
    const s = locked();
    moveGroupTo(s.store, gid('g1'), { x: inches(50), y: inches(50) });
    updateItem(s.store, id('a'), { rect: rect(inches(1), inches(1), inches(8), inches(10)) });
    moveItem(s.store, id('b'), { x: inches(1), y: inches(1) });
    unmoved(s);
  });

  it('align and distribute', () => {
    const s = locked();
    select(s.ui, 'g1');
    expect(alignSelection(s.store, s.ui, 'left')).toBe(false);
    select(s.ui, 'g1', 'd', 'e');
    alignSelection(s.store, s.ui, 'top');
    expect(distributeSelection(s.store, s.ui, 'x')).toBe(false);
    for (const name of ['a', 'b', 'c']) expect(docOf(s.store).items[id(name)]?.rect).toEqual(s.before[name]);
  });

  it('resize and rotate of a member', () => {
    const s = locked();
    updateItem(s.store, id('a'), { rect: rect(inches(20), inches(40), inches(16), inches(20)) });
    expect(rotatePieces(s.store, ['a', 'b'])).toEqual([]);
    unmoved(s);
    // The resize handle's press is refused by the scene: the piece is locked there.
    const scene = sceneOf(docOf(s.store), PLANNING, 'g1');
    expect(scene.pieces.filter((p) => ['a', 'b', 'c'].includes(p.id)).map((p) => p.locked)).toEqual([true, true, true]);
  });

  it('entered, its members still do not move: by drag, nudge, align or Delete', () => {
    const s = locked();
    s.ui.getState().setEnteredGroup(gid('g1'));
    select(s.ui, 'a');
    expect(drag(s.store, s.ui, 'a', 48)).toEqual([]);
    expect(nudgeSelection(s.store, s.ui, { x: 2, y: 0 }, PLANNING)).toBe(false);
    expect(alignSelection(s.store, s.ui, 'left')).toBe(false);
    expect(deleteSelection(s.store, s.ui, PLANNING)).toBe(false);
    select(s.ui, 'g1');
    expect(deleteSelection(s.store, s.ui, PLANNING)).toBe(false);
    unmoved(s);
  });

  it('m11: duplicating a member puts the copy outside the locked group, unlocked, where it can be moved and deleted', () => {
    const s = locked();
    const group = docOf(s.store).groups[gid('g1')];
    s.ui.getState().setEnteredGroup(gid('g1'));
    select(s.ui, 'b');
    expect(duplicateSelection(s.store, s.ui, sequentialIds('copy'))).toEqual(['copy1']);
    const doc = docOf(s.store);
    expect(doc.items[id('copy1')]).toMatchObject({ groupId: null, locked: false });
    expect(isEffectivelyLocked(doc, 'copy1')).toBe(false);
    // The locked group is as it was: same members, same places, still locked.
    expect(doc.groups[gid('g1')]).toEqual(group);
    expect(rects(s.store)).toMatchObject(s.before);
    // The copy sits straight above the group's block, and is what is selected, at wall level.
    expect(doc.itemOrder).toEqual(['a', 'b', 'c', 'copy1', 'd', 'e']);
    expect(s.ui.getState().selection).toEqual(['copy1']);
    expect(s.ui.getState().enteredGroupId).toBeNull();
    valid(s.store);
    // It moves, and Cmd/Ctrl+D again copies the copy, not the group's piece.
    const at = x(s.store, 'copy1');
    expect(nudgeSelection(s.store, s.ui, { x: 2, y: 0 }, PLANNING)).toBe(true);
    expect(x(s.store, 'copy1')).toBe(at + 2);
    expect(duplicateSelection(s.store, s.ui, sequentialIds('again'))).toEqual(['again1']);
    expect(docOf(s.store).groups[gid('g1')]).toEqual(group);
    // And it can be deleted.
    select(s.ui, 'copy1');
    expect(deleteSelection(s.store, s.ui, PLANNING)).toBe(true);
    expect(docOf(s.store).items[id('copy1')]).toBeUndefined();
    expect(docOf(s.store).groups[gid('g1')]).toEqual(group);
    expect(rects(s.store)).toMatchObject(s.before);
    valid(s.store);
  });

  it('style edits still go through, one piece at a time and in bulk', () => {
    const s = locked();
    updateItem(s.store, id('a'), { frameColor: 'gold', rect: rect(0, 0, 160, 160) });
    expect(docOf(s.store).items[id('a')]).toMatchObject({ frameColor: 'gold', rect: s.before['a'] });
    expect(bulkEdit(s.store, ['g1'], { field: 'frameColor', value: 'white' })).toMatchObject({ ok: true });
    expect(docOf(s.store).items[id('c')]).toMatchObject({ frameColor: 'white' });
    expect(rects(s.store)).toEqual(s.before);
  });

  it('a group with one locked piece in it is held whole, though its other pieces move when picked alone', () => {
    const { store, ui } = withGroup();
    setItemsLocked(store, ['b'], true);
    const before = rects(store);
    expect(drag(store, ui, 'g1', 48)).toEqual([]);
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, PLANNING)).toBe(false);
    expect(rects(store)).toEqual(before);
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a');
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, PLANNING)).toBe(true);
    expect(x(store, 'a')).toBe((before['a']?.x ?? NaN) + 2);
    expect(x(store, 'b')).toBe(before['b']?.x);
  });

  it('a lock on the outer group holds a piece of the group nested in it', () => {
    const { store, ui } = withGroup();
    select(ui, 'g1', 'd');
    groupSelection(store, ui, () => 'g2');
    setItemsLocked(store, ['g2'], true);
    const before = rects(store);
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a');
    expect(nudgeSelection(store, ui, { x: 2, y: 0 }, PLANNING)).toBe(false);
    moveGroupTo(store, gid('g1'), { x: inches(0), y: inches(0) });
    expect(rects(store)).toEqual(before);
  });
});

describe('Escape, one thing per press', () => {
  it('clears the selection, then leaves the entered group a level at a time, then closes Edit wall', () => {
    const { store, ui } = withGroup();
    select(ui, 'g1', 'd');
    groupSelection(store, ui, () => 'g2');
    const wallEdit = createWallEditStore();
    wallEdit.getState().openEdit('features');
    const stores = { doc: store, ui, wallEdit };
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui, 'a');

    expect(runCommand('escape', stores)).toBe(true);
    expect([ui.getState().selection, ui.getState().enteredGroupId]).toEqual([[], 'g1']);
    expect(runCommand('escape', stores)).toBe(true);
    expect(ui.getState().enteredGroupId).toBe('g2');
    expect(runCommand('escape', stores)).toBe(true);
    expect(ui.getState().enteredGroupId).toBeNull();
    expect(wallEdit.getState().open).toBe(true);
    expect(runCommand('escape', stores)).toBe(true);
    expect(wallEdit.getState().open).toBe(false);
    expect(runCommand('escape', stores)).toBe(false);
  });

  it('an entered group the doc no longer has is dropped without using up the key', () => {
    const { store, ui } = withGroup();
    ui.getState().setEnteredGroup(gid('g1'));
    select(ui);
    store.getState().undo();
    expect(runCommand('escape', { doc: store, ui, wallEdit: createWallEditStore() })).toBe(false);
    expect(ui.getState().enteredGroupId).toBeNull();
  });
});
