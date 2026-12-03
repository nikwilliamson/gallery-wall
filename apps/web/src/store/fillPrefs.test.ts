import { describe, expect, it } from 'vitest';
import { DEFAULT_FILL_ANSWERS } from '../doc/toFillRequest';
import { fillPrefsKey, forgetFillPrefs, readFillPrefs, writeFillPrefs, type FillPrefs } from './fillPrefs';
import type { PrefsStorage } from './scaleCuePrefs';

function memory(): PrefsStorage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const blocked: PrefsStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

const prefs: FillPrefs = {
  answers: {
    keepLayout: false,
    sizePreference: 'larger',
    look: 'organic',
    density: 'airy',
    budgetCents: 50000,
    aboveFloor: false,
    contents: 'mostly-photos',
    canvases: 'few',
    mirrors: 'none',
    objects: 'many',
    families: ['white', 'black'],
  },
  seed: 7,
};

describe('fill prefs', () => {
  it('round-trips per wall, and forgetting the wall removes its key', () => {
    const storage = memory();
    expect(readFillPrefs(storage, 'w1')).toBeNull();
    writeFillPrefs(storage, 'w1', prefs);
    writeFillPrefs(storage, 'w2', { answers: DEFAULT_FILL_ANSWERS, seed: 0 });
    expect(readFillPrefs(storage, 'w1')).toEqual(prefs);
    expect(readFillPrefs(storage, 'w2')).toEqual({ answers: DEFAULT_FILL_ANSWERS, seed: 0 });
    forgetFillPrefs(storage, 'w1');
    expect(storage.data.has(fillPrefsKey('w1'))).toBe(false);
    expect(readFillPrefs(storage, 'w2')).not.toBeNull();
    expect(fillPrefsKey('w1')).toBe('salon:fill:v2:w1');
  });

  it('does not read answers kept under the first key (their defaults were a floor line and 40 frames), and forgets them with the wall', () => {
    const storage = memory();
    storage.data.set('salon:fill:w', JSON.stringify({ ...prefs, answers: { ...prefs.answers, aboveFloor: true, maxFrames: 40 } }));
    expect(readFillPrefs(storage, 'w')).toBeNull();
    forgetFillPrefs(storage, 'w');
    expect(storage.data.size).toBe(0);
  });

  it('reads anything corrupt or of another shape as never answered', () => {
    const storage = memory();
    const bad = [
      'not json',
      'null',
      '[]',
      JSON.stringify({ answers: prefs.answers }),
      JSON.stringify({ ...prefs, seed: 1.5 }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, look: 'salon' } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, sizePreference: 'huge' } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, budgetCents: -5 } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, keepLayout: 'yes' } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, density: 'dense' } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, families: ['black', 'teal'] } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, aboveFloor: undefined } }),
      // The shape before "How far down" and "Up to how many frames".
      JSON.stringify({ ...prefs, answers: { keepLayout: true, sizePreference: 'medium', style: 'mosaic', budgetCents: null, mixedFinishes: false } }),
      JSON.stringify({ ...prefs, answers: { keepLayout: true, sizePreference: 'medium', style: 'mosaic', budgetCents: null } }),
    ];
    for (const text of bad) {
      storage.data.set(fillPrefsKey('w'), text);
      expect(readFillPrefs(storage, 'w'), text).toBeNull();
    }
  });

  it('reads answers kept before the step asked for a look, with the default look', () => {
    const storage = memory();
    const before = Object.fromEntries(Object.entries(prefs.answers).filter(([key]) => key !== 'look'));
    storage.data.set(fillPrefsKey('w'), JSON.stringify({ answers: { ...before, style: 'mosaic' }, seed: 3 }));
    expect(readFillPrefs(storage, 'w')).toEqual({ answers: { ...before, look: DEFAULT_FILL_ANSWERS.look }, seed: 3 });
    expect(DEFAULT_FILL_ANSWERS.look).toBe('mixed');
  });

  it('reads answers kept by the one-page step: new questions take their defaults, "Mixed finishes" becomes colours, and the frame limit is dropped', () => {
    const storage = memory();
    const old = { keepLayout: false, sizePreference: 'medium', look: 'grid', budgetCents: 40000, mixedFinishes: true, aboveFloor: true, maxFrames: 40 };
    storage.data.set(fillPrefsKey('w'), JSON.stringify({ answers: old, seed: 2 }));
    const read = readFillPrefs(storage, 'w');
    expect(read).toEqual({
      answers: { ...DEFAULT_FILL_ANSWERS, keepLayout: false, sizePreference: 'medium', look: 'grid', budgetCents: 40000, aboveFloor: true, families: ['black', 'white', 'natural-wood', 'dark-wood', 'brass-gold', 'silver-chrome'] },
      seed: 2,
    });
    expect(read !== null && 'maxFrames' in read.answers).toBe(false);
    storage.data.set(fillPrefsKey('w'), JSON.stringify({ answers: { ...old, mixedFinishes: false }, seed: 2 }));
    expect(readFillPrefs(storage, 'w')?.answers.families).toEqual([]);
  });

  it('ignores storage that is missing or refuses', () => {
    expect(readFillPrefs(null, 'w')).toBeNull();
    expect(readFillPrefs(blocked, 'w')).toBeNull();
    expect(() => writeFillPrefs(blocked, 'w', prefs)).not.toThrow();
    expect(() => forgetFillPrefs(blocked, 'w')).not.toThrow();
    expect(() => writeFillPrefs(null, 'w', prefs)).not.toThrow();
  });
});
