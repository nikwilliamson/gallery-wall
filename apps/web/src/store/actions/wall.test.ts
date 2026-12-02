import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, DEFAULT_TRIM } from '../../doc/defaults';
import { createDocStore, type DocStore } from '../docStore';
import { setConstraints, setTrim, setWallColor, setWallHeight, setWallWidth } from './wall';

const fresh = (): DocStore => createDocStore(createEmptyDoc());
const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);

describe('wall actions', () => {
  it('sets the width, both ceiling heights and the colour, one undo step each', () => {
    const store = fresh();
    const start = store.getState().doc;
    setWallWidth(store, inches(120));
    setWallHeight(store, inches(108));
    setWallColor(store, '#223344');

    const { wall } = store.getState().doc;
    expect([wall.width, wall.heightLeft, wall.heightRight, wall.color]).toEqual([inches(120), inches(108), inches(108), '#223344']);
    expect(labels(store)).toEqual(['Set wall width', 'Set wall height', 'Set wall colour']);

    store.getState().undo();
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc).toEqual({ ...start, updatedAt: expect.any(String) });
  });

  it('adds, changes and removes each piece of trim', () => {
    const store = fresh();
    setTrim(store, 'baseboard', { height: inches(5), keepOut: true });
    setTrim(store, 'baseboard', { height: inches(5), keepOut: false });
    setTrim(store, 'crown', DEFAULT_TRIM.crown);
    setTrim(store, 'chairRail', { ...DEFAULT_TRIM.chairRail, mode: 'wainscot' });
    expect(store.getState().doc.wall.trim).toEqual({
      baseboard: { height: inches(5), keepOut: false },
      crown: { depth: inches(3), keepOut: true },
      chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true },
    });

    setTrim(store, 'crown', null);
    expect(store.getState().doc.wall.trim.crown).toBeNull();
    expect(labels(store)).toEqual(['Add baseboard', 'Change baseboard', 'Add crown', 'Add chair rail', 'Remove crown']);
  });

  it('undoes a trim change in one step', () => {
    const store = fresh();
    setTrim(store, 'baseboard', { height: inches(5), keepOut: true });
    const withBaseboard = store.getState().doc;
    setTrim(store, 'baseboard', { height: inches(7), keepOut: true });
    store.getState().undo();
    expect(store.getState().doc).toEqual({ ...withBaseboard, updatedAt: expect.any(String) });
    store.getState().undo();
    expect(store.getState().doc.wall.trim.baseboard).toBeNull();
    expect(store.getState().canUndo).toBe(false);
    store.getState().redo();
    store.getState().redo();
    expect(store.getState().doc.wall.trim.baseboard?.height).toBe(inches(7));
  });

  it('sets one spacing rule with a label that names it', () => {
    const store = fresh();
    setConstraints(store, { minGap: inches(1.5) });
    setConstraints(store, { edgeMargin: inches(4) });
    setConstraints(store, { fixtureClearance: inches(2) });
    setConstraints(store, { centerlineHeight: inches(60) });
    setConstraints(store, { ceilingMargin: inches(10) });
    expect(store.getState().doc.constraints).toEqual({
      minGap: inches(1.5),
      edgeMargin: inches(4),
      ceilingMargin: inches(10),
      fixtureClearance: inches(2),
      centerlineHeight: inches(60),
    });
    expect(labels(store)).toEqual([
      'Set minimum gap',
      'Set edge margin',
      'Set fixture clearance',
      'Set centerline height',
      'Set ceiling margin',
    ]);
  });

  it('sets several spacing rules as one step, and ignores a change that changes nothing', () => {
    const store = fresh();
    const start = store.getState().doc;
    setConstraints(store, { minGap: inches(1), edgeMargin: inches(1) });
    expect(labels(store)).toEqual(['Change spacing']);
    store.getState().undo();
    expect(store.getState().doc).toEqual({ ...start, updatedAt: expect.any(String) });

    setConstraints(store, { minGap: start.constraints.minGap });
    setConstraints(store, {});
    expect(store.getState().canUndo).toBe(false);
  });
});
