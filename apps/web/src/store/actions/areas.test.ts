import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { areaList, MIN_AREA_SIDE } from '../../doc/areas';
import { createEmptyDoc } from '../../doc/defaults';
import { createDefaultWall } from '../../doc/defaultRoom';
import { suggestAreas } from '../../doc/suggestAreas';
import { MAX_AREAS } from '../../doc/limits';
import { wallDocSchema } from '../../doc/schema';
import { createSampleDoc } from '../../doc/testing';
import type { AreaId, GroupId, ItemId } from '../../doc/types';
import { createDocStore, type DocStore } from '../docStore';
import { createUiStore } from '../uiStore';
import { addArea, addAreaAndSelect, addSuggestedAreas, moveArea, moveAreasBy, removeArea, removeAreaAndDeselect, resizeArea, updateArea } from './areas';
import { movePieces } from './selection';
import { PLANNING } from '../../interaction/selection';
import { setPositionRef } from './position';

const fresh = (): DocStore => createDocStore(createEmptyDoc());
const AREAS_NOTICE = 'A wall can hold up to 20 areas. Remove some before adding more.';
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
const valid = (store: DocStore): boolean => wallDocSchema.safeParse(store.getState().doc).success;
const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
const area = (store: DocStore, id: AreaId) => store.getState().doc.areas[id];

describe('addArea', () => {
  it('adds a layout area at the default rect, as one undo step', () => {
    const store = fresh();
    const id = addArea(store, 'layout');
    if (id === null) throw new Error('expected an id');
    expect(area(store, id)).toMatchObject({ id, name: 'Area 1', kind: 'layout', rect: r(48, 40, 48, 36), layoutMode: null, gap: null });
    expect(store.getState().doc.areaOrder).toEqual([id]);
    expect(labels(store)).toEqual(['Add layout area']);
    expect(valid(store)).toBe(true);
    store.getState().undo();
    expect(store.getState().doc.areas).toEqual({});
    expect(store.getState().doc.areaOrder).toEqual([]);
    store.getState().redo();
    expect(area(store, id)?.name).toBe('Area 1');
    expect(store.getState().doc.areaOrder).toEqual([id]);
  });

  it('adds a keep-clear area, numbered on its own, and a given rect', () => {
    const store = fresh();
    addArea(store, 'layout');
    const id = addArea(store, 'clear', r(10, 10, 30, 20));
    if (id === null) throw new Error('expected an id');
    expect(area(store, id)).toMatchObject({ name: 'Keep clear 1', kind: 'clear', rect: r(10, 10, 30, 20) });
    expect(labels(store)).toEqual(['Add layout area', 'Add keep-clear area']);
    expect(areaList(store.getState().doc).map((a) => a.name)).toEqual(['Area 1', 'Keep clear 1']);
    expect(valid(store)).toBe(true);
  });

  it('refuses a twenty-first area and leaves the undo stack alone', () => {
    const store = fresh();
    for (let i = 0; i < MAX_AREAS; i++) expect(addArea(store, 'layout')).not.toBeNull();
    expect(addArea(store, 'layout')).toBeNull();
    expect(Object.keys(store.getState().doc.areas)).toHaveLength(MAX_AREAS);
    expect(store.getState().undoStack).toHaveLength(MAX_AREAS);
    expect(valid(store)).toBe(true);
  });
});

describe('addSuggestedAreas', () => {
  /** The default room as it was before its areas were added: the TV, the doors, and no areas. */
  const bareRoom = (): DocStore => {
    const room = createDefaultWall();
    return createDocStore({ ...room, areas: {}, areaOrder: [] });
  };

  it('adds every suggestion as a layout area, in one undo step', () => {
    const store = bareRoom();
    const expected = suggestAreas(store.getState().doc);
    const ids = addSuggestedAreas(store);
    expect(ids).toHaveLength(2);
    expect(store.getState().doc.areaOrder).toEqual(ids);
    expect(areaList(store.getState().doc).map((a) => ({ name: a.name, kind: a.kind, rect: a.rect }))).toEqual(expected.map((a) => ({ name: a.name, kind: 'layout', rect: a.rect })));
    expect(labels(store)).toEqual(['Add 2 layout areas']);
    expect(valid(store)).toBe(true);
    store.getState().undo();
    expect(store.getState().doc.areas).toEqual({});
    expect(store.getState().doc.areaOrder).toEqual([]);
    store.getState().redo();
    expect(store.getState().doc.areaOrder).toEqual(ids);
  });

  it('says "area" for one', () => {
    const store = fresh();
    expect(addSuggestedAreas(store)).toHaveLength(1);
    expect(labels(store)).toEqual(['Add 1 layout area']);
    expect(areaList(store.getState().doc)[0]).toMatchObject({ name: 'Wall', kind: 'layout' });
  });

  it('changes nothing, and returns [], when there is nothing to suggest', () => {
    const store = createDocStore(createDefaultWall());
    const before = store.getState().doc;
    expect(addSuggestedAreas(store)).toEqual([]);
    expect(store.getState().doc).toBe(before);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('adds only as many as the area limit leaves room for', () => {
    const store = bareRoom();
    // Keep-clear areas count too: 19 of them leave room for one more.
    for (let i = 0; i < MAX_AREAS - 1; i++) addArea(store, 'clear', r(5 + i, 20, 12, 12));
    const ids = addSuggestedAreas(store);
    expect(ids).toHaveLength(1);
    expect(Object.keys(store.getState().doc.areas)).toHaveLength(MAX_AREAS);
    expect(labels(store).at(-1)).toBe('Add 1 layout area');
    expect(area(store, ids[0] as AreaId)?.name).toBe('Between the doors');
    expect(valid(store)).toBe(true);
    // Full: nothing more.
    expect(addSuggestedAreas(store)).toEqual([]);
  });

  it('tells the user, as adding anything past a limit does, when the limit leaves suggestions out (L1)', () => {
    const store = bareRoom();
    const ui = createUiStore();
    for (let i = 0; i < MAX_AREAS - 1; i++) addArea(store, 'clear', r(5 + i, 20, 12, 12));
    expect(addSuggestedAreas(store, ui)).toHaveLength(1);
    expect(ui.getState().notice).toBe(AREAS_NOTICE);
    // With room for all of them, nothing is said.
    const roomy = bareRoom();
    const quiet = createUiStore();
    expect(addSuggestedAreas(roomy, quiet)).toHaveLength(2);
    expect(quiet.getState().notice).toBeNull();
  });
});

describe('the area limit (L1)', () => {
  it('"Add layout area" past 20 adds nothing, keeps the selection and gives the same kind of notice as a piece or wall feature', () => {
    const store = fresh();
    const ui = createUiStore();
    for (let i = 0; i < MAX_AREAS - 1; i++) addArea(store, 'layout');
    expect(addAreaAndSelect(store, ui, 'clear')).not.toBeNull();
    const selection = ui.getState().selection;
    const steps = store.getState().undoStack.length;
    expect(addAreaAndSelect(store, ui, 'layout')).toBeNull();
    expect(ui.getState().notice).toBe(AREAS_NOTICE);
    expect(ui.getState().selection).toEqual(selection);
    expect(store.getState().undoStack).toHaveLength(steps);
    expect(Object.keys(store.getState().doc.areas)).toHaveLength(MAX_AREAS);
    expect(valid(store)).toBe(true);
  });
});

describe('updateArea', () => {
  it('renames, with the old name in the label', () => {
    const store = createDocStore(createSampleDoc());
    updateArea(store, 'area1' as AreaId, { name: 'Over the sofa' });
    expect(area(store, 'area1' as AreaId)?.name).toBe('Over the sofa');
    expect(labels(store)).toEqual(['Rename Area 1']);
    store.getState().undo();
    expect(area(store, 'area1' as AreaId)?.name).toBe('Area 1');
    expect(valid(store)).toBe(true);
  });

  it('changes kind, mode, seed and gap together as one step', () => {
    const store = createDocStore(createSampleDoc());
    updateArea(store, 'area1' as AreaId, { kind: 'clear', mode: 'salon', seed: 12, gap: inches(3) });
    expect(area(store, 'area1' as AreaId)).toMatchObject({ kind: 'clear', layoutMode: 'salon', layoutSeed: 12, gap: inches(3) });
    expect(labels(store)).toEqual(['Change Area 1']);
    updateArea(store, 'area1' as AreaId, { mode: null, gap: null });
    expect(area(store, 'area1' as AreaId)).toMatchObject({ layoutMode: null, gap: null });
    expect(valid(store)).toBe(true);
    store.getState().undo();
    store.getState().undo();
    expect(area(store, 'area1' as AreaId)).toMatchObject({ kind: 'layout', layoutMode: 'grid', layoutSeed: 4, gap: inches(2) });
  });

  it('does nothing for an unchanged value, a blank name or an unknown id', () => {
    const store = createDocStore(createSampleDoc());
    updateArea(store, 'area1' as AreaId, { name: 'Area 1' });
    updateArea(store, 'area1' as AreaId, { name: '   ' });
    updateArea(store, 'area1' as AreaId, { mode: 'grid', seed: 4 });
    updateArea(store, 'area1' as AreaId, {});
    updateArea(store, 'nope' as AreaId, { name: 'x' });
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('moveArea and resizeArea', () => {
  it('moves the corner, keeping the size and the pieces where they are', () => {
    const store = createDocStore(createSampleDoc());
    const items = store.getState().doc.items;
    moveArea(store, 'area1' as AreaId, { x: inches(10), y: inches(20) });
    expect(area(store, 'area1' as AreaId)?.rect).toEqual(r(10, 20, 80, 60));
    expect(store.getState().doc.items).toBe(items);
    expect(labels(store)).toEqual(['Move Area 1']);
    expect(valid(store)).toBe(true);
    store.getState().undo();
    expect(area(store, 'area1' as AreaId)?.rect).toEqual(r(30, 24, 80, 60));
    store.getState().redo();
    expect(area(store, 'area1' as AreaId)?.rect).toEqual(r(10, 20, 80, 60));
  });

  it('keeps a moved area on the wall', () => {
    const store = createDocStore(createSampleDoc());
    moveArea(store, 'area2' as AreaId, { x: inches(900), y: inches(-40) });
    expect(area(store, 'area2' as AreaId)?.rect).toEqual(r(156, 0, 24, 30));
    expect(valid(store)).toBe(true);
  });

  it('resizes, holding the minimum side and the wall', () => {
    const store = createDocStore(createSampleDoc());
    resizeArea(store, 'area2' as AreaId, r(120, 20, 2, 2));
    expect(area(store, 'area2' as AreaId)?.rect).toEqual(rect(inches(120), inches(20), MIN_AREA_SIDE, MIN_AREA_SIDE));
    resizeArea(store, 'area1' as AreaId, r(-5, -5, 500, 500));
    expect(area(store, 'area1' as AreaId)?.rect).toEqual(r(0, 0, 180, 96));
    expect(labels(store)).toEqual(['Resize Keep clear 1', 'Resize Area 1']);
    expect(valid(store)).toBe(true);
    store.getState().undo();
    store.getState().undo();
    expect(area(store, 'area2' as AreaId)?.rect).toEqual(r(120, 20, 24, 30));
  });

  it('a move or resize that changes nothing is not an undo step', () => {
    const store = createDocStore(createSampleDoc());
    moveArea(store, 'area1' as AreaId, { x: inches(30), y: inches(24) });
    resizeArea(store, 'area1' as AreaId, r(30, 24, 80, 60));
    moveArea(store, 'nope' as AreaId, { x: sx(0), y: sx(0) });
    resizeArea(store, 'nope' as AreaId, r(0, 0, 50, 50));
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('removeArea', () => {
  it('removes the area and its position reference, and undo brings both back', () => {
    const store = createDocStore(createSampleDoc());
    setPositionRef(store, 'area1', 'x', 'right');
    const before = store.getState().doc;
    expect(before.positionRefs).toEqual({ area1: { x: 'right' } });
    removeArea(store, 'area1' as AreaId);
    expect(store.getState().doc.areas['area1' as AreaId]).toBeUndefined();
    expect(store.getState().doc.areaOrder).toEqual(['area2']);
    expect(labels(store).at(-1)).toBe('Remove Area 1');
    expect(store.getState().doc.positionRefs).toBeUndefined();
    expect(valid(store)).toBe(true);
    store.getState().undo();
    expect(store.getState().doc.positionRefs).toEqual({ area1: { x: 'right' } });
    expect(store.getState().doc.areas).toEqual(before.areas);
    expect(store.getState().doc.areaOrder).toEqual(['area1', 'area2']);
    store.getState().redo();
    expect(store.getState().doc.areaOrder).toEqual(['area2']);
  });

  it('labels a keep-clear area by its name, leaves the pieces, and ignores an unknown id', () => {
    const store = createDocStore(createSampleDoc());
    const items = store.getState().doc.items;
    removeArea(store, 'nope' as AreaId);
    expect(store.getState().canUndo).toBe(false);
    removeArea(store, 'area2' as AreaId);
    expect(labels(store)).toEqual(['Remove Keep clear 1']);
    expect(store.getState().doc.items).toBe(items);
  });
});

describe('adding, moving and removing an area from the canvas and the panels', () => {
  it('"Add layout area" adds one and selects it alone, leaving any entered group', () => {
    const store = createDocStore(createSampleDoc());
    const ui = createUiStore();
    ui.getState().setEnteredGroup('group1' as GroupId);
    ui.getState().setSelection(['item1' as ItemId]);
    const id = addAreaAndSelect(store, ui, 'clear');
    if (id === null) throw new Error('expected an id');
    expect(area(store, id)).toMatchObject({ kind: 'clear', name: 'Keep clear 2' });
    expect(ui.getState().selection).toEqual([id]);
    expect(ui.getState().enteredGroupId).toBeNull();
  });

  it('adds nothing, and leaves the selection alone, on a full wall', () => {
    const store = fresh();
    for (let i = 0; i < MAX_AREAS; i++) addArea(store, 'layout');
    const ui = createUiStore();
    expect(addAreaAndSelect(store, ui, 'layout')).toBeNull();
    expect(ui.getState().selection).toEqual([]);
  });

  it('moves by an offset as one step named for the area, kept on the wall; pieces inside stay', () => {
    const store = createDocStore(createSampleDoc());
    const items = store.getState().doc.items;
    expect(moveAreasBy(store, ['area1'], { x: inches(2), y: -inches(1) })).toEqual(['area1']);
    expect(area(store, 'area1' as AreaId)?.rect).toEqual(r(32, 23, 80, 60));
    expect(store.getState().doc.items).toBe(items);
    expect(moveAreasBy(store, ['area1'], { x: -inches(500), y: 0 }, { verb: 'Nudge' })).toEqual(['area1']);
    expect(area(store, 'area1' as AreaId)?.rect.x).toBe(0);
    expect(labels(store)).toEqual(['Move Area 1', 'Nudge Area 1']);
    // Already at the edge, or not an area: nothing moves and there is no step.
    expect(moveAreasBy(store, ['area1', 'item1'], { x: -inches(1), y: 0 })).toEqual([]);
    expect(labels(store)).toHaveLength(2);
  });

  it('a canvas drag of an area goes through movePieces and moves the area alone', () => {
    const store = createDocStore(createSampleDoc());
    const items = store.getState().doc.items;
    expect(movePieces(store, ['area2'], { x: sx(16), y: sx(0) }, PLANNING)).toEqual(['area2']);
    expect(area(store, 'area2' as AreaId)?.rect.x).toBe(inches(121));
    expect(store.getState().doc.items).toBe(items);
    expect(labels(store)).toEqual(['Move Keep clear 1']);
  });

  it('Remove in the inspector removes the area and takes it out of the selection', () => {
    const store = createDocStore(createSampleDoc());
    const ui = createUiStore();
    ui.getState().setSelection(['area1' as AreaId]);
    removeAreaAndDeselect(store, ui, 'area1' as AreaId);
    expect(store.getState().doc.areaOrder).toEqual(['area2']);
    expect(ui.getState().selection).toEqual([]);
  });
});
