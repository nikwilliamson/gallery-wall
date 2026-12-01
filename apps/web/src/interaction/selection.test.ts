import { describe, expect, it } from 'vitest';
import { createSampleDoc } from '../doc/testing';
import { sceneOf } from './scene';
import {
  addIds,
  canEditFixtures,
  clickSelection,
  isPieceMovable,
  liveSelection,
  lockedFixtureIds,
  marqueeIds,
  movableIds,
  PLANNING,
  removableIds,
  WALL_SETUP,
  resolveClickTarget,
  selectAllIds,
  selectedFixtureIds,
  selectedItems,
  toggleId,
  touches,
} from './selection';

// item1 frame, item2 canvas, item3 mirror, item4 tv (locked), item5 shelf, item6 object, item7 frame;
// fixture1 door, fixture2 window, fixture3 switch.
const doc = createSampleDoc();
const ui = { enteredGroupId: null };

describe('resolveClickTarget', () => {
  it('resolves an item or a fixture to itself, and anything else to nothing', () => {
    expect(resolveClickTarget(doc, ui, 'item1')).toBe('item1');
    expect(resolveClickTarget(doc, ui, 'fixture3')).toBe('fixture3');
    expect(resolveClickTarget(doc, ui, 'group1')).toBeNull();
    expect(resolveClickTarget(doc, ui, 'gone')).toBeNull();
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
  it('picks the items a marquee touches, back to front, and never a fixture', () => {
    // The whole wall: every item, none of the three fixtures.
    expect(marqueeIds(scene, scene.wall)).toEqual(['item1', 'item2', 'item3', 'item4', 'item5', 'item6', 'item7']);
    // Round the switch (40", 46") and the loose frame above it (40", 60").
    expect(marqueeIds(scene, { x: 39 * 16, y: 45 * 16, w: 4 * 16, h: 20 * 16 })).toEqual(['item7']);
    expect(marqueeIds(scene, { x: 0, y: 0, w: 16, h: 16 })).toEqual([]);
  });
});

describe('selectAllIds', () => {
  it('is every unlocked item, back to front, and no fixtures', () => {
    expect(selectAllIds(doc)).toEqual(['item1', 'item2', 'item3', 'item5', 'item6', 'item7']);
  });
});

describe('reading a selection against the doc', () => {
  const selection = ['fixture3', 'item7', 'gone', 'item4', 'fixture1', 'item1'];

  it('finds the selected items and fixtures, in selection order', () => {
    expect(selectedItems(doc, selection).map((item) => item.id)).toEqual(['item7', 'item4', 'item1']);
    expect(selectedFixtureIds(doc, selection)).toEqual(['fixture3', 'fixture1']);
  });

  it('in wall setup counts unlocked items and fixtures as movable, and not locked items or stale ids', () => {
    expect(movableIds(doc, selection, WALL_SETUP)).toEqual(['fixture3', 'item7', 'fixture1', 'item1']);
    expect(removableIds(doc, selection, WALL_SETUP)).toEqual(['fixture3', 'item7', 'fixture1', 'item1']);
    expect(lockedFixtureIds(doc, selection, WALL_SETUP)).toEqual([]);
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
  it('wall features are editable only while wall setup is open', () => {
    expect(canEditFixtures(PLANNING)).toBe(false);
    expect(canEditFixtures(WALL_SETUP)).toBe(true);
    // The wizard store's state is one of these.
    expect(canEditFixtures({ open: true })).toBe(true);
  });

  it('a fixture of any type moves only in wall setup; an item moves unless it is locked, in either state', () => {
    for (const fixture of ['fixture1', 'fixture2', 'fixture3']) {
      expect(isPieceMovable(doc, PLANNING, fixture)).toBe(false);
      expect(isPieceMovable(doc, WALL_SETUP, fixture)).toBe(true);
    }
    for (const setup of [PLANNING, WALL_SETUP]) {
      expect(isPieceMovable(doc, setup, 'item1')).toBe(true);
      expect(isPieceMovable(doc, setup, 'item4')).toBe(false);
      expect(isPieceMovable(doc, setup, 'gone')).toBe(false);
    }
  });
});

describe('sceneOf', () => {
  it('locks every fixture outside wall setup, which is also what it does when not told', () => {
    for (const scene of [sceneOf(doc), sceneOf(doc, PLANNING)]) {
      expect(scene.pieces.filter((p) => p.kind === 'fixture').map((p) => p.locked)).toEqual([true, true, true]);
      expect(scene.pieces.find((p) => p.id === 'item1')).toMatchObject({ locked: false });
      expect(scene.pieces.find((p) => p.id === 'item4')).toMatchObject({ locked: true });
    }
    expect(sceneOf(doc, WALL_SETUP).pieces.filter((p) => p.kind === 'fixture').map((p) => p.locked)).toEqual([false, false, false]);
    // Locked or not, a fixture is still something a moving piece snaps to.
    expect(sceneOf(doc, PLANNING).snap).toEqual(sceneOf(doc, WALL_SETUP).snap);
  });

  it('lists items back to front and then fixtures, with what each may do', () => {
    const scene = sceneOf(doc, WALL_SETUP);
    expect(scene.pieces.map((p) => p.id)).toEqual([...doc.itemOrder, 'fixture1', 'fixture2', 'fixture3']);
    expect(scene.pieces.find((p) => p.id === 'item4')).toMatchObject({ kind: 'item', locked: true, axes: 'xy' });
    expect(scene.pieces.find((p) => p.id === 'item1')).toMatchObject({ kind: 'item', locked: false, rect: Object.values(doc.items)[0]?.rect });
    // A door's box is its opening, from the floor; it slides along the floor only.
    expect(scene.pieces.find((p) => p.id === 'fixture1')).toEqual({
      id: 'fixture1',
      kind: 'fixture',
      rect: { x: 64, y: 0, w: 480, h: 1280 },
      locked: false,
      axes: 'x',
    });
    expect(scene.pieces.find((p) => p.id === 'fixture2')).toMatchObject({ axes: 'xy', rect: { x: 2400, y: 576 } });
    expect(scene.wall).toEqual({ x: 0, y: 0, w: 2880, h: 1536 });
    expect(scene.quantum).toBe(2);
  });
});
