import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import { createDocStore } from './docStore';
import { bindScaleCue, forgetScaleCue, NO_SCALE_CUE, readScaleCue, scaleCueKey, writeScaleCue, type PrefsStorage } from './scaleCuePrefs';
import { createUiStore } from './uiStore';

function memoryStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const refusing: PrefsStorage = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
  removeItem() {
    throw new Error('blocked');
  },
};

const wall = (id: string) => createEmptyDoc({ id: newDocId(() => id), now: '2026-12-01T09:00:00.000Z' });

describe('scale cue preferences in storage', () => {
  it('round-trips per wall id', () => {
    const storage = memoryStorage();
    writeScaleCue(storage, 'a', { kind: 'person', person: 320, sofa: null });
    writeScaleCue(storage, 'b', { kind: 'sofa', person: null, sofa: 96 });
    expect(readScaleCue(storage, 'a')).toEqual({ kind: 'person', person: 320, sofa: null });
    expect(readScaleCue(storage, 'b')).toEqual({ kind: 'sofa', person: null, sofa: 96 });
    expect(readScaleCue(storage, 'c')).toEqual(NO_SCALE_CUE);
  });

  it('stores nothing for the default state, and forgets a deleted wall', () => {
    const storage = memoryStorage();
    writeScaleCue(storage, 'a', { kind: 'sofa', person: null, sofa: null });
    expect(storage.data.has(scaleCueKey('a'))).toBe(true);
    writeScaleCue(storage, 'a', NO_SCALE_CUE);
    expect(storage.data.size).toBe(0);
    writeScaleCue(storage, 'a', { kind: null, person: 10, sofa: null });
    forgetScaleCue(storage, 'a');
    expect(storage.data.size).toBe(0);
  });

  it.each([
    ['not JSON', '{nope'],
    ['not an object', '7'],
    ['null', 'null'],
    ['an unknown cue and odd positions', JSON.stringify({ kind: 'giraffe', person: 'left', sofa: null })],
  ])('reads %s as the default', (_name, text) => {
    expect(readScaleCue(memoryStorage({ [scaleCueKey('a')]: text }), 'a')).toEqual(NO_SCALE_CUE);
  });

  it('keeps what it can read and rounds a position to a whole unit', () => {
    const storage = memoryStorage({ [scaleCueKey('a')]: JSON.stringify({ kind: 'person', person: 12.6, sofa: Number.NaN }) });
    expect(readScaleCue(storage, 'a')).toEqual({ kind: 'person', person: 13, sofa: null });
  });

  it('carries on without storage, or with storage that refuses', () => {
    expect(readScaleCue(null, 'a')).toEqual(NO_SCALE_CUE);
    expect(readScaleCue(refusing, 'a')).toEqual(NO_SCALE_CUE);
    expect(() => writeScaleCue(null, 'a', { kind: 'sofa', person: null, sofa: 1 })).not.toThrow();
    expect(() => writeScaleCue(refusing, 'a', { kind: 'sofa', person: null, sofa: 1 })).not.toThrow();
  });
});

describe('bindScaleCue', () => {
  it('loads the open wall, stores changes under it, and follows a switch of wall', () => {
    const storage = memoryStorage({ [scaleCueKey('b')]: JSON.stringify({ kind: 'sofa', person: null, sofa: 200 }) });
    const doc = createDocStore(wall('a'));
    const ui = createUiStore();
    const stop = bindScaleCue(doc, ui, storage);
    expect(ui.getState().scaleCue).toEqual(NO_SCALE_CUE);

    ui.getState().setScaleCue({ kind: 'person', person: 400, sofa: null });
    expect(readScaleCue(storage, 'a')).toEqual({ kind: 'person', person: 400, sofa: null });

    // Another wall is opened: its own settings come back, and the first wall's stay as they were.
    doc.getState().replaceDoc(wall('b'));
    expect(ui.getState().scaleCue).toEqual({ kind: 'sofa', person: null, sofa: 200 });
    expect(readScaleCue(storage, 'a')).toEqual({ kind: 'person', person: 400, sofa: null });

    // An edit to the wall is not a switch.
    doc.getState().commit('Rename wall', (d) => {
      d.name = 'Hall';
    });
    expect(ui.getState().scaleCue.kind).toBe('sofa');

    doc.getState().replaceDoc(wall('a'));
    expect(ui.getState().scaleCue).toEqual({ kind: 'person', person: 400, sofa: null });

    stop();
    ui.getState().setScaleCue(NO_SCALE_CUE);
    expect(readScaleCue(storage, 'a').kind).toBe('person');
  });

  it('survives a reset of the UI store, which is what opening another wall does', () => {
    const ui = createUiStore();
    ui.getState().setScaleCue({ kind: 'person', person: null, sofa: null });
    ui.getState().setShortcutsOpen(true);
    ui.getState().reset();
    expect(ui.getState().scaleCue.kind).toBe('person');
    expect(ui.getState().shortcutsOpen).toBe(false);
  });
});
