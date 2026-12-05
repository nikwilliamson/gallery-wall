import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../../doc/defaults';
import { createDoor, createFixtureFromPreset, createWindow } from '../../doc/presets';
import { wallDocSchema } from '../../doc/schema';
import { createSampleDoc } from '../../doc/testing';
import type { FixtureId } from '../../doc/types';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore } from '../uiStore';
import { addFixture, addWallFeature, moveFixture, removeFixture, updateFixture } from './fixtures';

/** The id of a wall feature that was added: null only on a wall that is full of them (L1). */
const added = <T,>(id: T | null): T => {
  if (id === null) throw new Error('the wall feature was not added');
  return id;
};

const fresh = (): DocStore => createDocStore(createEmptyDoc());
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const id = (raw: string): FixtureId => raw as FixtureId;

const door = createDoor(inches(8), { id: 'door' });
const win = createWindow(inches(60), { id: 'win' });
const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(48) }, { id: id('plate') });

function withAll(): DocStore {
  const store = fresh();
  addFixture(store, door);
  addFixture(store, win);
  addFixture(store, plate);
  return store;
}

describe('addFixture', () => {
  it('adds under the fixture id, as one undo step', () => {
    const store = fresh();
    addFixture(store, door);
    expect(store.getState().doc.fixtures).toEqual({ door });
    expect(labels(store)).toEqual(['Add Door']);
    store.getState().undo();
    expect(store.getState().doc.fixtures).toEqual({});
    store.getState().redo();
    expect(store.getState().doc.fixtures).toEqual({ door });
  });

  it('leaves a doc the schema accepts', () => {
    expect(wallDocSchema.safeParse(withAll().getState().doc).success).toBe(true);
  });
});

describe('updateFixture', () => {
  it('changes the fields the fixture has', () => {
    const store = withAll();
    updateFixture(store, id('door'), { x: inches(10), width: inches(30), height: inches(78), casingWidth: inches(2) });
    updateFixture(store, id('win'), { sillHeight: inches(30) });
    updateFixture(store, id('plate'), { rect: rect(10, 20, 44, 72) });
    const { fixtures } = store.getState().doc;
    expect(fixtures[id('door')]).toEqual({ ...door, x: inches(10), width: inches(30), height: inches(78), casingWidth: inches(2) });
    expect(fixtures[id('win')]).toEqual({ ...win, sillHeight: inches(30) });
    expect(fixtures[id('plate')]).toEqual({ ...plate, rect: rect(10, 20, 44, 72) });
  });

  it('ignores fields that belong to another kind of fixture', () => {
    const store = withAll();
    const before = store.getState().doc;
    updateFixture(store, id('door'), { sillHeight: inches(30), rect: rect(0, 0, 1, 1) });
    updateFixture(store, id('plate'), { x: inches(1), casingWidth: inches(1) });
    expect(store.getState().doc).toBe(before);
    expect(wallDocSchema.safeParse(store.getState().doc).success).toBe(true);
  });

  it('labels a rename as a rename, and undoes in one step', () => {
    const store = withAll();
    updateFixture(store, id('plate'), { label: 'Hall light' });
    updateFixture(store, id('plate'), { label: 'Hall', rect: rect(10, 20, 44, 72) });
    expect(labels(store).slice(-2)).toEqual(['Rename Single switch', 'Change Hall light']);
    store.getState().undo();
    expect(store.getState().doc.fixtures[id('plate')]).toEqual({ ...plate, label: 'Hall light' });
  });

  it('does nothing for an id that is not there', () => {
    const store = fresh();
    updateFixture(store, id('ghost'), { label: 'Boo' });
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('removeFixture', () => {
  it('removes it, and undo puts it back', () => {
    const store = withAll();
    removeFixture(store, id('win'));
    expect(Object.keys(store.getState().doc.fixtures)).toEqual(['door', 'plate']);
    expect(labels(store).at(-1)).toBe('Remove Window');
    store.getState().undo();
    expect(store.getState().doc.fixtures[id('win')]).toEqual(win);
  });

  it('drops hang-guide references to its casing in the same step', () => {
    // The sample doc measures from fixture1's casing and overrides one item to the wall.
    const store = createDocStore(createSampleDoc());
    const before = store.getState().doc;
    store.getState().commit('Override', (d) => {
      d.hangGuide.overrides['item2' as keyof typeof d.hangGuide.overrides] = 'fixture1:casing-left' as never;
    });
    removeFixture(store, id('fixture1'));
    const { hangGuide } = store.getState().doc;
    expect(hangGuide.reference).toBe('auto');
    expect(hangGuide.overrides).toEqual(before.hangGuide.overrides);
    expect(wallDocSchema.safeParse(store.getState().doc).success).toBe(true);

    store.getState().undo();
    expect(store.getState().doc.hangGuide.reference).toBe('fixture1:casing-right');
    expect(store.getState().doc.fixtures[id('fixture1')]).toEqual(before.fixtures[id('fixture1')]);
  });

  it('does nothing for an id that is not there', () => {
    const store = fresh();
    removeFixture(store, id('ghost'));
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('moveFixture', () => {
  it('moves a small fixture and a window in x and y, as one undo step each', () => {
    const store = withAll();
    moveFixture(store, id('plate'), { x: inches(100), y: inches(60) });
    moveFixture(store, id('win'), { x: inches(70), y: inches(40) });
    const { fixtures } = store.getState().doc;
    expect(fixtures[id('plate')]).toEqual({ ...plate, rect: { ...plate.rect, x: inches(100), y: inches(60) } });
    expect(fixtures[id('win')]).toEqual({ ...win, x: inches(70), sillHeight: inches(40) });
    expect(labels(store).slice(-2)).toEqual(['Move Single switch', 'Move Window']);

    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc.fixtures).toEqual({ door, win, plate });
  });

  it('keeps a door on the floor', () => {
    const store = withAll();
    moveFixture(store, id('door'), { x: inches(20), y: inches(30) });
    expect(store.getState().doc.fixtures[id('door')]).toEqual({ ...door, x: inches(20) });
  });

  it('lets a fixture go anywhere, even onto another (A-7)', () => {
    const store = withAll();
    moveFixture(store, id('plate'), { x: inches(20), y: inches(40) });
    expect(store.getState().doc.fixtures[id('plate')]).toMatchObject({ rect: { x: inches(20), y: inches(40) } });
  });

  it('is not an undo step when nothing moves, or the id is not there', () => {
    const store = withAll();
    const steps = labels(store).length;
    moveFixture(store, id('plate'), { x: plate.rect.x, y: plate.rect.y });
    moveFixture(store, id('door'), { x: door.x, y: inches(50) });
    moveFixture(store, id('ghost'), { x: inches(1), y: inches(1) });
    expect(labels(store)).toHaveLength(steps);
  });
});

describe('addWallFeature', () => {
  it('adds at the default position, selects it, and is one undo step', () => {
    const store = fresh();
    const ui = createUiStore();
    const doorId = added(addWallFeature(store, ui, 'door'));
    const plateId = added(addWallFeature(store, ui, 'switch-single'));

    const { fixtures } = store.getState().doc;
    expect(fixtures[doorId]).toMatchObject({ type: 'door', x: inches(7.5), label: 'Door' });
    expect(fixtures[plateId]).toMatchObject({ type: 'fixture', preset: 'switch-single' });
    expect(ui.getState().selection).toEqual([plateId]);
    expect(labels(store)).toEqual(['Add Door', 'Add Single switch']);

    store.getState().undo();
    expect(Object.keys(store.getState().doc.fixtures)).toEqual([doorId]);
  });

  it('numbers a second fixture of the same kind and moves it clear of the first', () => {
    const store = fresh();
    const ui = createUiStore();
    const a = added(addWallFeature(store, ui, 'outlet'));
    const b = added(addWallFeature(store, ui, 'outlet'));
    const { fixtures } = store.getState().doc;
    const first = fixtures[a];
    const second = fixtures[b];
    expect(second?.label).toBe('Outlet 2');
    expect(first?.type === 'fixture' && second?.type === 'fixture' && second.rect.x >= first.rect.x + first.rect.w + inches(2)).toBe(true);
  });
});

describe('a door style', () => {
  it('changes in one undo step, leaving the size, position and name alone', () => {
    const store = withAll();
    const steps = labels(store).length;
    updateFixture(store, id('door'), { style: 'folding' });
    expect(store.getState().doc.fixtures[id('door')]).toEqual({ ...door, style: 'folding' });
    expect(labels(store).slice(steps)).toEqual(['Change Door']);
    expect(wallDocSchema.safeParse(store.getState().doc).success).toBe(true);

    updateFixture(store, id('door'), { style: 'double-folding' });
    expect(store.getState().doc.fixtures[id('door')]).toEqual({ ...door, style: 'double-folding' });

    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc.fixtures[id('door')]).toEqual(door);
    expect(store.getState().doc.fixtures[id('door')]).not.toHaveProperty('style');
  });

  it('is ignored on a window or a small fixture', () => {
    const store = withAll();
    updateFixture(store, id('win'), { style: 'folding', x: inches(70) });
    updateFixture(store, id('plate'), { style: 'folding', label: 'Dimmer' });
    expect(store.getState().doc.fixtures[id('win')]).toEqual({ ...win, x: inches(70) });
    expect(store.getState().doc.fixtures[id('plate')]).toEqual({ ...plate, label: 'Dimmer' });
  });

  it('comes from the library entry: folding doors are added, selected and named', () => {
    const store = fresh();
    const ui = createUiStore();
    const single = added(addWallFeature(store, ui, 'folding-door'));
    const pair = added(addWallFeature(store, ui, 'double-folding-door'));
    const { fixtures } = store.getState().doc;
    expect(fixtures[single]).toMatchObject({ type: 'door', style: 'folding', x: inches(6.25), width: inches(30) });
    // The single's casing ends at 38 1/2"; 4" on, plus the pair's own 2 1/4" casing.
    expect(fixtures[pair]).toMatchObject({ type: 'door', style: 'double-folding', x: inches(44.75), width: inches(60) });
    expect(ui.getState().selection).toEqual([pair]);
    expect(labels(store)).toEqual(['Add Folding door', 'Add Folding doors']);
    expect(wallDocSchema.safeParse(store.getState().doc).success).toBe(true);
  });
});

describe('stairs', () => {
  it('adds stairs a third of the way along with the defaults, selected', () => {
    const store = createDocStore(createEmptyDoc({ height: inches(120) }));
    const ui = createUiStore();
    const stairsId = added(addWallFeature(store, ui, 'stairs'));
    expect(store.getState().doc.fixtures[stairsId]).toMatchObject({
      type: 'stairs',
      label: 'Stairs',
      rises: 'right',
      x: inches(48),
      baseHeight: 0,
      riserHeight: inches(7.5),
      treadDepth: inches(10),
      nosing: inches(1),
      steps: 13,
      landings: [],
      skirt: { height: inches(9.25) },
      rail: { height: inches(34) },
    });
    expect(ui.getState().selection).toEqual([stairsId]);
  });

  it('fits a new flight under the ceiling of a shorter wall', () => {
    const store = fresh();
    const stairsId = added(addWallFeature(store, createUiStore(), 'stairs'));
    expect(store.getState().doc.fixtures[stairsId]).toMatchObject({ steps: 11 });
  });

  it('refuses a second flight, changes nothing, and says why', () => {
    const store = fresh();
    const ui = createUiStore();
    added(addWallFeature(store, ui, 'stairs'));
    const before = store.getState().doc;
    expect(addWallFeature(store, ui, 'stairs')).toBeNull();
    expect(store.getState().doc).toBe(before);
    expect(ui.getState().notice).toBe('This wall already has stairs.');
  });
});
