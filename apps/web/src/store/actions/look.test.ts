import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../../doc/defaults';
import { DEFAULT_LOOK, densityOf, isMigratedLook } from '../../doc/look';
import { createDocStore, type DocStore } from '../docStore';
import { adoptFillLook, chooseLookStyle, lookEdited, setDensity, setLook, setLookGap } from './look';
import { setConstraints } from './wall';

const fresh = (): DocStore => createDocStore(createEmptyDoc());

describe('look actions', () => {
  it('setLook is one undo step', () => {
    const store = fresh();
    setLook(store, { layout: 'grid' });
    expect(store.getState().doc.look.layout).toBe('grid');
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().doc.look).toEqual(DEFAULT_LOOK);
  });

  it('setLook names its step by the field it changes, or "Set look" for several', () => {
    const store = fresh();
    setLook(store, { layout: 'grid' });
    setLook(store, { size: 'smaller' });
    setLook(store, { styleId: 'boho' });
    setLook(store, { layout: 'row', size: 'medium' });
    // A field given at the value it has does not count.
    setLook(store, { layout: 'mixed', size: 'medium' });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Set size', 'Choose style', 'Set look', 'Set layout']);
  });

  it('an edit that leaves the look as it was adds no undo step', () => {
    const store = fresh();
    // Each edit made, then made again: the second changes nothing.
    const twice = (edit: () => unknown): void => {
      edit();
      const steps = store.getState().undoStack.length;
      const revision = store.getState().revision;
      edit();
      expect(store.getState().undoStack).toHaveLength(steps);
      expect(store.getState().revision).toBe(revision);
    };
    twice(() => setLookGap(store, inches(5)));
    twice(() => setDensity(store, 'airy'));
    twice(() => chooseLookStyle(store, 'boho'));
    twice(() => setLook(store, { layout: 'grid' }));
    expect(store.getState().undoStack).toHaveLength(4);
  });

  it('setDensity sets the gap', () => {
    const store = fresh();
    setDensity(store, 'airy');
    expect(store.getState().doc.look).toMatchObject({ density: 'airy', gap: inches(6) });
  });

  it('setLookGap raises a gap under the minimum, and says so', () => {
    const store = fresh();
    setConstraints(store, { minGap: inches(2) });
    expect(setLookGap(store, inches(1))).toEqual({ gap: inches(2), raised: true });
    expect(store.getState().doc.look).toMatchObject({ gap: inches(2), density: 'packed' });
    expect(setLookGap(store, inches(5))).toEqual({ gap: inches(5), raised: false });
    expect(store.getState().doc.look.density).toBeNull();
  });

  it("chooseLookStyle sets the style's layout, size and density", () => {
    const store = fresh();
    chooseLookStyle(store, 'minimal');
    expect(store.getState().doc.look).toMatchObject({ styleId: 'minimal', layout: 'grid', size: 'medium', density: 'balanced', gap: inches(4) });
    chooseLookStyle(store, null);
    expect(store.getState().doc.look).toMatchObject({ styleId: null, layout: 'grid' });
  });

  it('lookEdited', () => {
    const store = fresh();
    expect(lookEdited(store.getState().doc.look)).toBe(false);
    chooseLookStyle(store, 'minimal');
    expect(lookEdited(store.getState().doc.look)).toBe(false);
    setLook(store, { layout: 'mixed' });
    expect(lookEdited(store.getState().doc.look)).toBe(true);
  });

  it("adoptFillLook gives the look Fill's answers held to a wall whose look is still the migration's, as one step", () => {
    const empty = createEmptyDoc();
    const { minGap } = empty.constraints;
    // As the 7 to 8 migration leaves a wall last arranged in Row.
    const migrated = { ...empty, zone: { ...empty.zone, lastMode: 'row' as const }, look: { styleId: null, layout: 'row' as const, size: 'larger' as const, density: densityOf(minGap), gap: minGap } };
    expect(isMigratedLook(migrated)).toBe(true);
    expect(isMigratedLook({ ...migrated, look: { ...migrated.look, size: 'medium' } })).toBe(false);
    const store = createDocStore(migrated);
    expect(adoptFillLook(store, { styleId: 'boho', size: 'medium', layout: 'organic', density: 'airy' })).toBe(true);
    expect(store.getState().doc.look).toEqual({ styleId: 'boho', layout: 'organic', size: 'medium', density: 'airy', gap: inches(6) });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set look']);
    // The look is the person's now: nothing more is adopted.
    expect(adoptFillLook(store, { layout: 'grid' })).toBe(false);
    expect(store.getState().doc.look.layout).toBe('organic');
  });
});
