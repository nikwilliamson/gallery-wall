import { checkFillRequest } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { LOOKS } from '../../../../items/types';
import { LOOKS as ONBOARDING_LOOKS } from '../onboarding/looks';
import { EMPTY_FILTER, sizeKey, type CatalogEntry } from './catalog';
import { CATALOG } from './catalogData';
import { createEmptyDoc } from './defaults';
import { engineExtras, isEdited, LOOK_PRESETS, presetAnswers, topUpFamilies } from './lookPresets';
import { DEFAULT_LOOK } from './look';
import { buildFillRequest, DEFAULT_FILL_ANSWERS } from './toFillRequest';
import type { WallLook } from './types';

const d = DEFAULT_FILL_ANSWERS;
/** The wall's look as picking the style in the Look section leaves it: the preset's layout, size and density. */
const lookOf = (id: string): WallLook => {
  const p = LOOK_PRESETS.find((x) => x.id === id);
  if (p === undefined) throw new Error(id);
  return { ...DEFAULT_LOOK, styleId: p.id, layout: p.layout, size: p.sizePreference, density: p.density };
};
const sizeOf = (e: CatalogEntry): string => sizeKey(e.item.rect.w, e.item.rect.h);
const preset = (id: string) => {
  const found = LOOK_PRESETS.find((p) => p.id === id);
  if (found === undefined) throw new Error(id);
  return found;
};

describe('look presets', () => {
  it('has the nine onboarding looks, in order, each tagged with a catalogue look', () => {
    expect(LOOK_PRESETS.map((p) => p.id)).toEqual(ONBOARDING_LOOKS.map((l) => l.id));
    expect(LOOK_PRESETS).toHaveLength(9);
    for (const p of LOOK_PRESETS) expect(LOOKS).toContain(p.tag);
    expect(preset('traditional-grandmillennial').tag).toBe('Traditional');
    expect(preset('japandi').extras).toEqual({ maxRows: 1, rowSpan: 0.5 });
    expect(preset('mid-century-modern').extras).toEqual({ focal: true });
    expect(preset('organic-modern').extras).toEqual({ focal: true });
    expect(preset('minimal').extras).toEqual({});
  });

  it('each look sets its mirror and object amounts', () => {
    const table: Record<string, [string, string]> = {
      'mid-century-modern': ['none', 'few'], minimal: ['none', 'none'], japandi: ['none', 'none'], 'organic-modern': ['few', 'none'], 'eclectic-salon': ['none', 'some'],
      industrial: ['none', 'few'], boho: ['none', 'some'], 'traditional-grandmillennial': ['few', 'few'], 'modern-farmhouse': ['few', 'few'],
    };
    for (const [id, [mirrors, objects]] of Object.entries(table)) expect([preset(id).mirrors, preset(id).objects]).toEqual([mirrors, objects]);
    const picked = presetAnswers({ ...d, canvases: 'some' }, 'boho');
    expect(picked).toMatchObject({ mirrors: 'none', objects: 'some', canvases: 'some' });
    const look = lookOf('boho');
    expect(isEdited(picked, look)).toBe(false);
    expect(isEdited({ ...picked, mirrors: 'few' }, look)).toBe(true);
    expect(isEdited({ ...picked, objects: 'many' }, look)).toBe(true);
    expect(isEdited({ ...picked, canvases: 'few' }, look)).toBe(false);
  });

  it('presetAnswers sets only Fill\'s answers (contents, colours, mirrors, objects), and keeps every other answer', () => {
    const picked = presetAnswers({ ...d, budgetCents: 12345, keepLayout: false }, 'japandi');
    expect(picked).toMatchObject({ families: ['Light Wood'], contents: 'mostly-photos', mirrors: 'none', objects: 'none' });
    // Layout, size, density and the style are the wall's look, not Fill's answers.
    for (const key of ['look', 'density', 'sizePreference', 'styleId']) expect(picked).not.toHaveProperty(key);
    expect(Object.keys(picked).sort()).toEqual(Object.keys(d).sort());
    expect(picked.budgetCents).toBe(12345);
    expect(picked.keepLayout).toBe(false);
    expect(presetAnswers(d, 'japandi').budgetCents).toBe(d.budgetCents);
    expect(presetAnswers(d, 'no-such-look')).toBe(d);
  });

  it('isEdited: only with a style, and only while an answer or the wall\'s look differs from the preset', () => {
    expect(isEdited(d, DEFAULT_LOOK)).toBe(false);
    expect(isEdited(d, { ...DEFAULT_LOOK, layout: 'grid' })).toBe(false);
    const picked = presetAnswers(d, 'minimal');
    const look = lookOf('minimal');
    expect(isEdited(picked, look)).toBe(false);
    expect(isEdited(picked, { ...look, density: 'airy' })).toBe(true);
    expect(isEdited(picked, { ...look, layout: 'row' })).toBe(true);
    expect(isEdited(picked, { ...look, size: 'larger' })).toBe(true);
    expect(isEdited({ ...picked, families: ['White', 'Black'] }, look)).toBe(true);
    expect(isEdited({ ...picked, budgetCents: 5000 }, look)).toBe(false);
  });

  it('engine extras come only while the layout is still the preset (Review Focus 5)', () => {
    const look = lookOf('mid-century-modern');
    expect(engineExtras(look)).toEqual({ focal: true });
    const grid = { ...look, layout: 'grid' as const };
    expect(engineExtras(grid)).toEqual({});
    expect(isEdited(presetAnswers(d, 'mid-century-modern'), grid)).toBe(true);
    const back = { ...grid, layout: 'organic' as const };
    expect(engineExtras(back)).toEqual({ focal: true });
    expect(isEdited(presetAnswers(d, 'mid-century-modern'), back)).toBe(false);
    expect(engineExtras(DEFAULT_LOOK)).toEqual({});
    expect(engineExtras({ ...DEFAULT_LOOK, layout: 'organic' })).toEqual({});
    expect(engineExtras(lookOf('japandi'))).toEqual({ maxRows: 1, rowSpan: 0.5 });
  });

  it('topUpFamilies adds the neighbour of a thin preset colour, and nothing for a full catalogue', () => {
    const naturalFiber = CATALOG.entries.filter((e) => e.families.includes('Natural Fiber'));
    const oneSize = sizeOf(naturalFiber[0]!);
    const thin = CATALOG.entries.filter((e) => !e.families.includes('Natural Fiber') || sizeOf(e) === oneSize);
    // Boho's Natural Fiber is thin here, but its neighbour Light Wood is already a Boho colour: nothing is listed twice.
    const boho = topUpFamilies(preset('boho'), thin, false);
    expect(boho).toEqual({ families: ['Natural Fiber', 'Light Wood'], added: [], thin: [{ family: 'Natural Fiber', neighbour: 'Light Wood' }] });
    // Eclectic Salon's Gold is thin: its neighbour Bronze is appended.
    const gold = CATALOG.entries.filter((e) => e.families.includes('Gold'));
    const goldSize = sizeOf(gold[0]!);
    const thinGold = CATALOG.entries.filter((e) => !e.families.includes('Gold') || sizeOf(e) === goldSize);
    expect(topUpFamilies(preset('eclectic-salon'), thinGold, false)).toEqual({ families: ['Gold', 'Black', 'Dark Wood', 'Bronze'], added: ['Bronze'], thin: [{ family: 'Gold', neighbour: 'Bronze' }] });
    expect(topUpFamilies(preset('boho'), CATALOG.entries, false).added).toEqual([]);
    expect(topUpFamilies(preset('minimal'), CATALOG.entries, false)).toEqual({ families: ['Black', 'White'], added: [], thin: [] });
    // Cream on its own is thin: White is its neighbour, appended.
    const cream = topUpFamilies(preset('organic-modern'), CATALOG.entries.filter((e) => e.families.includes('Light Wood')), false);
    expect(cream.added).toEqual(['White']);
    expect(cream.thin).toEqual([{ family: 'Cream', neighbour: 'White' }]);
    expect(cream.families).toEqual(['Light Wood', 'Cream', 'White']);
  });

  it('a budget counts only priced sizes when topping up', () => {
    const all = topUpFamilies(preset('boho'), CATALOG.entries, false);
    const priced = topUpFamilies(preset('boho'), CATALOG.entries, true);
    expect(all.added).toEqual([]);
    expect(priced.families.slice(0, 2)).toEqual(['Natural Fiber', 'Light Wood']);
  });

  it('Boho on a $50 budget makes a well-formed request whose menu is all priced (Review Focus 3)', () => {
    const top = topUpFamilies(preset('boho'), CATALOG.entries, true);
    const answers = { ...presetAnswers(d, 'boho'), budgetCents: 5000, families: top.families };
    const built = buildFillRequest({ ...createEmptyDoc({ now: '2026-12-03T09:00:00.000Z' }), look: lookOf('boho') }, { kind: 'wall' }, answers, CATALOG, EMPTY_FILTER, 0);
    if (!built.ok) throw new Error(built.reason);
    expect(checkFillRequest(built.request)).toBeNull();
    expect(built.request.menu.length).toBeGreaterThan(0);
    expect(built.request.menu.every((m) => m.priceCents !== null)).toBe(true);
  });

  it('the request carries the extras only with the look, and is unchanged with none', () => {
    const doc = createEmptyDoc({ now: '2026-12-03T09:00:00.000Z' });
    const run = (look: WallLook) => {
      const built = buildFillRequest({ ...doc, look }, { kind: 'wall' }, d, CATALOG, EMPTY_FILTER, 0);
      if (!built.ok) throw new Error(built.reason);
      return built.request.options;
    };
    expect(Object.keys(run(DEFAULT_LOOK)).sort()).toEqual(['anchorY', 'budgetCents', 'gap', 'look', 'maxAdditions', 'quantum', 'seed', 'sizePreference', 'style']);
    expect(DEFAULT_LOOK.styleId).toBeNull();
    expect(run(lookOf('japandi'))).toMatchObject({ maxRows: 1, rowSpan: 0.5 });
    expect(run(lookOf('mid-century-modern'))).toMatchObject({ focal: true });
    expect(run({ ...lookOf('mid-century-modern'), layout: 'grid' })).not.toHaveProperty('focal');
  });
});
