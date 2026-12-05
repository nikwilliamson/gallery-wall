import { describe, expect, it } from 'vitest';
import { DEFAULT_FILL_ANSWERS } from '../doc/toFillRequest';
import { EMPTY_FILTER } from '../doc/catalog';
import { CATALOG } from '../doc/catalogData';
import { applyStyleToFillPrefs, fillPrefsKey, forgetFillPrefs, readFillPrefs, writeFillPrefs, type FillPrefs } from './fillPrefs';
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
    budgetCents: 50000,
    aboveFloor: false,
    contents: 'mostly-photos',
    canvases: 'few',
    mirrors: 'none',
    objects: 'many',
    families: ['White', 'Black'],
  },
  seed: 7,
};
/** The look's four as v3 kept them among the answers. */
const lookAnswers = { sizePreference: 'medium', look: 'organic', density: 'airy', styleId: 'boho' } as const;
/** The same answers as v3 stored them. */
const v3 = { ...prefs.answers, ...lookAnswers };
const v3Key = (wallId: string): string => `salon:fill:v3:${wallId}`;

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
    expect(fillPrefsKey('w1')).toBe('salon:fill:v4:w1');
    // v4 keeps none of the look's four: they are the wall's.
    expect(Object.keys(JSON.parse(storage.data.get(fillPrefsKey('w2')) ?? '{}').answers)).not.toContain('sizePreference');
  });

  it('a v3 record gives its style, size, layout and density to adopt', () => {
    const storage = memory();
    storage.data.set(v3Key('w'), JSON.stringify({ answers: v3, seed: 7 }));
    expect(readFillPrefs(storage, 'w')).toEqual({ ...prefs, adopt: { styleId: 'boho', size: 'medium', layout: 'organic', density: 'airy' } });
    // Stored before looks: no style to adopt. A style that is no preset adopts no style.
    const older: { -readonly [K in keyof typeof v3]?: (typeof v3)[K] } = { ...v3 };
    delete older.styleId;
    storage.data.set(v3Key('w'), JSON.stringify({ answers: older, seed: 7 }));
    expect(readFillPrefs(storage, 'w')?.adopt).toEqual({ size: 'medium', layout: 'organic', density: 'airy' });
    storage.data.set(v3Key('w'), JSON.stringify({ answers: { ...older, styleId: 'vaporwave' }, seed: 7 }));
    expect(readFillPrefs(storage, 'w')?.adopt?.styleId).toBeNull();
    storage.data.set(v3Key('w'), JSON.stringify({ answers: { ...older, styleId: 3 }, seed: 7 }));
    expect(readFillPrefs(storage, 'w')?.adopt?.styleId).toBeNull();
    // Once stored as v4, there is nothing left to adopt.
    writeFillPrefs(storage, 'w', prefs);
    expect(readFillPrefs(storage, 'w')).toEqual(prefs);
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
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, budgetCents: -5 } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, keepLayout: 'yes' } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, families: ['Black', 'teal'] } }),
      // An old family name is not one of the new ones.
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, families: ['black'] } }),
      JSON.stringify({ ...prefs, answers: { ...prefs.answers, aboveFloor: undefined } }),
      // The shape before "How far down" and "Up to how many frames".
      JSON.stringify({ ...prefs, answers: { keepLayout: true, sizePreference: 'medium', style: 'mosaic', budgetCents: null, mixedFinishes: false } }),
      JSON.stringify({ ...prefs, answers: { keepLayout: true, sizePreference: 'medium', style: 'mosaic', budgetCents: null } }),
    ];
    for (const text of bad) {
      storage.data.set(fillPrefsKey('w'), text);
      expect(readFillPrefs(storage, 'w'), text).toBeNull();
    }
    // Under v3, the look's four had to be readable too.
    storage.data.delete(fillPrefsKey('w'));
    const badV3 = [
      { ...v3, look: 'salon' },
      { ...v3, sizePreference: 'huge' },
      { ...v3, density: 'dense' },
      { keepLayout: true, style: 'mosaic', budgetCents: null, aboveFloor: false },
    ];
    for (const answers of badV3) {
      storage.data.set(v3Key('w'), JSON.stringify({ answers, seed: 1 }));
      expect(readFillPrefs(storage, 'w'), JSON.stringify(answers)).toBeNull();
    }
  });

  it('reads answers kept before the step asked for a layout: there is no layout to adopt', () => {
    const storage = memory();
    const before = Object.fromEntries(Object.entries(v3).filter(([key]) => key !== 'look'));
    storage.data.set(v3Key('w'), JSON.stringify({ answers: { ...before, style: 'mosaic' }, seed: 3 }));
    expect(readFillPrefs(storage, 'w')).toEqual({ answers: prefs.answers, seed: 3, adopt: { styleId: 'boho', size: 'medium', density: 'airy' } });
  });

  it('reads answers kept by the one-page step: new questions take their defaults, "Mixed finishes" becomes colours, and the frame limit is dropped', () => {
    const storage = memory();
    const old = { keepLayout: false, sizePreference: 'medium', look: 'grid', budgetCents: 40000, mixedFinishes: true, aboveFloor: true, maxFrames: 40 };
    storage.data.set('salon:fill:v2:w', JSON.stringify({ answers: old, seed: 2 }));
    const read = readFillPrefs(storage, 'w');
    expect(read).toEqual({
      answers: { ...DEFAULT_FILL_ANSWERS, keepLayout: false, budgetCents: 40000, aboveFloor: true, families: ['Black', 'White', 'Light Wood', 'Medium Wood', 'Dark Wood', 'Gold', 'Bronze', 'Silver'] },
      seed: 2,
      adopt: { size: 'medium', layout: 'grid' },
    });
    expect(read !== null && 'maxFrames' in read.answers).toBe(false);
    storage.data.set('salon:fill:v2:w', JSON.stringify({ answers: { ...old, mixedFinishes: false }, seed: 2 }));
    expect(readFillPrefs(storage, 'w')?.answers.families).toEqual([]);
  });

  it('reads a wall with only answers kept under v2, its colours by the old families, and forgets v1 to v4 with the wall', () => {
    const storage = memory();
    const v2 = { ...v3, families: ['natural-wood', 'other', 'black'] };
    storage.data.set('salon:fill:v2:w', JSON.stringify({ answers: v2, seed: 4 }));
    expect(readFillPrefs(storage, 'w')).toEqual({
      answers: { ...prefs.answers, families: ['Light Wood', 'Medium Wood', 'Black'] },
      seed: 4,
      adopt: { styleId: 'boho', size: 'medium', layout: 'organic', density: 'airy' },
    });
    // A v2 colour that is not an old family is unreadable, as before.
    storage.data.set('salon:fill:v2:x', JSON.stringify({ answers: { ...v2, families: ['teal'] }, seed: 4 }));
    expect(readFillPrefs(storage, 'x')).toBeNull();
    // Answers under v3 win over v2, and v4 over both.
    storage.data.set(v3Key('w'), JSON.stringify({ answers: v3, seed: 5 }));
    expect(readFillPrefs(storage, 'w')?.seed).toBe(5);
    writeFillPrefs(storage, 'w', prefs);
    expect(readFillPrefs(storage, 'w')).toEqual(prefs);
    storage.data.set('salon:fill:w', '{}');
    forgetFillPrefs(storage, 'w');
    expect([...storage.data.keys()]).toEqual(['salon:fill:v2:x']);
  });

  it('a style picked in the Look section sets its share of the answers, its thin colours topped up, and the seed back to 0', () => {
    const storage = memory();
    expect(applyStyleToFillPrefs(storage, 'w', 'minimal', CATALOG, EMPTY_FILTER)).toBe(false);
    expect(storage.data.size).toBe(0);
    writeFillPrefs(storage, 'w', prefs);
    expect(applyStyleToFillPrefs(storage, 'w', 'no-such-style', CATALOG, EMPTY_FILTER)).toBe(false);
    expect(readFillPrefs(storage, 'w')).toEqual(prefs);
    expect(applyStyleToFillPrefs(storage, 'w', 'minimal', CATALOG, EMPTY_FILTER)).toBe(true);
    expect(readFillPrefs(storage, 'w')).toEqual({ answers: { ...prefs.answers, families: ['Black', 'White'], contents: 'photos', mirrors: 'none', objects: 'none' }, seed: 0 });
    // Before the catalogue is in, the preset's own colours; once it is, a thin one gets its neighbour.
    expect(applyStyleToFillPrefs(storage, 'w', 'organic-modern', null, EMPTY_FILTER)).toBe(true);
    expect(readFillPrefs(storage, 'w')?.answers.families).toEqual(['Light Wood', 'Cream']);
    // The pool is what the filter leaves: only Light Wood frames, where Cream is thin and White stands in.
    expect(applyStyleToFillPrefs(storage, 'w', 'organic-modern', CATALOG, { ...EMPTY_FILTER, families: ['Light Wood'] })).toBe(true);
    expect(readFillPrefs(storage, 'w')?.answers.families).toEqual(['Light Wood', 'Cream', 'White']);
  });

  it('ignores storage that is missing or refuses', () => {
    expect(readFillPrefs(null, 'w')).toBeNull();
    expect(readFillPrefs(blocked, 'w')).toBeNull();
    expect(() => writeFillPrefs(blocked, 'w', prefs)).not.toThrow();
    expect(() => forgetFillPrefs(blocked, 'w')).not.toThrow();
    expect(() => writeFillPrefs(null, 'w', prefs)).not.toThrow();
  });
});
