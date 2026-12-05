/**
 * The Fill the wall answers for one wall, and the seed of the fill last shown, so pressing
 * Fill again does not ask twice. A preference, not part of the document: never exported,
 * never an undo step, kept in localStorage under the wall's id beside the scale cue
 * (`scaleCuePrefs.ts`) and forgotten when the wall is deleted. No React here.
 */
import type { FillLook, SizePreference } from '@salon/layout';
import { COLOR_FAMILIES, LEGACY_FAMILIES, type ColorFamily } from '../doc/colorFamilies';
import { applyFilter, type Catalog, type CatalogFilter } from '../doc/catalog';
import { hangsOnWall } from '../doc/fillMenu';
import { LOOK_PRESETS, presetAnswers, presetOf, topUpFamilies } from '../doc/lookPresets';
import { DEFAULT_FILL_ANSWERS, FILL_AMOUNTS, FILL_CONTENTS, FILL_DENSITIES, type FillAnswers } from '../doc/toFillRequest';
import type { WallLook } from '../doc/types';
import type { PrefsStorage } from './scaleCuePrefs';

export interface FillPrefs {
  readonly answers: FillAnswers;
  readonly seed: number;
  /**
   * Read from answers kept before v4: the style, size, layout and density they held, now the wall's look. Each only
   * when it was stored. The fill wizard gives them to a wall whose look is still the migration's (`adoptFillLook`).
   */
  readonly adopt?: Partial<WallLook>;
}

/**
 * v4 since the style, size, layout and density are the wall's look (`doc.look`), not answers.
 * v3 (the colours are the owner's colour families, `Light Wood`, not `natural-wood`) and v2 (a
 * whole-wall fill runs to the floor with no frame limit by default, its colours read by
 * `LEGACY_FAMILIES`) are read across, their look's four as `adopt`, until the wall's answers are
 * next stored.
 */
export const fillPrefsKey = (wallId: string): string => `salon:fill:v4:${wallId}`;
/** The key before the look moved onto the wall: read across, forgotten with the wall. */
const v3FillPrefsKey = (wallId: string): string => `salon:fill:v3:${wallId}`;
/** The key before the owner's colour families: read across, forgotten with the wall. */
const v2FillPrefsKey = (wallId: string): string => `salon:fill:v2:${wallId}`;
/** The first key, no longer read (its defaults were a floor line and 40 frames); forgotten with the wall. */
const legacyFillPrefsKey = (wallId: string): string => `salon:fill:${wallId}`;

const LOOKS: readonly FillLook[] = ['grid', 'mixed', 'organic'];
const PREFERENCES: readonly SizePreference[] = ['smaller', 'medium', 'larger'];
/** What a stored "Mixed finishes" (the one-page step's tick box, only ever under v2) reads as: the old finishes that were one colour each, black the main one. */
const MIXED_FINISHES: readonly string[] = ['black', 'white', 'natural-wood', 'dark-wood', 'brass-gold', 'silver-chrome'];

const field = (raw: object, key: string): unknown => Reflect.get(raw, key);
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value);
const wholeAtLeast0 = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** A stored answer that is one of `options`; the default when nothing was stored (an older shape); undefined when it is anything else. */
function oneOf<T extends string>(raw: object, key: string, options: readonly T[], fallback: T): T | undefined {
  const stored = field(raw, key);
  return stored === undefined ? fallback : options.find((o) => o === stored);
}

/** Colours as v3 stores them: the owner's families. */
const v3Families = (value: unknown): readonly ColorFamily[] | undefined => {
  const family = COLOR_FAMILIES.find((f) => f === value);
  return family === undefined ? undefined : [family];
};
/** Colours as v2 stored them: the app's old finish families, each what it stands for (`LEGACY_FAMILIES`). */
const v2Families = (value: unknown): readonly ColorFamily[] | undefined => (typeof value === 'string' && Object.hasOwn(LEGACY_FAMILIES, value) ? LEGACY_FAMILIES[value] : undefined);

/**
 * The stored colours, in their order, each once; undefined when one is not a colour of the
 * key's (`read`: `v3Families` or `v2Families`). None (v2's `other` alone) is the default:
 * Salon chooses the colour (`fillFamilies`).
 */
function familiesOf(raw: object, read: (value: unknown) => readonly ColorFamily[] | undefined): readonly ColorFamily[] | undefined {
  const stored = field(raw, 'families');
  // Answers kept by the one-page step have a "Mixed finishes" tick in place of the colours.
  if (stored === undefined) return field(raw, 'mixedFinishes') === true ? [...new Set(MIXED_FINISHES.flatMap((f) => LEGACY_FAMILIES[f] ?? []))] : DEFAULT_FILL_ANSWERS.families;
  if (!Array.isArray(stored)) return undefined;
  const families = stored.map(read);
  return families.every((f) => f !== undefined) ? [...new Set(families.flat())] : undefined;
}

/**
 * The answers as stored, or null when one is there that the wizard cannot give. Answers kept by an older setup step
 * are read as they are, so the person is not asked everything again: a question it did not ask (what goes on the
 * wall, the colours) takes its default, its "Mixed finishes" becomes a list of colours, and its "Up to how many
 * frames" is dropped (a fill has no frame limit).
 */
function answersOf(raw: unknown, read: (value: unknown) => readonly ColorFamily[] | undefined): FillAnswers | null {
  if (!isObject(raw)) return null;
  const keepLayout = field(raw, 'keepLayout');
  const budgetCents = field(raw, 'budgetCents');
  const aboveFloor = field(raw, 'aboveFloor');
  const d = DEFAULT_FILL_ANSWERS;
  const contents = oneOf(raw, 'contents', FILL_CONTENTS, d.contents);
  const canvases = oneOf(raw, 'canvases', FILL_AMOUNTS, d.canvases);
  const mirrors = oneOf(raw, 'mirrors', FILL_AMOUNTS, d.mirrors);
  const objects = oneOf(raw, 'objects', FILL_AMOUNTS, d.objects);
  const families = familiesOf(raw, read);
  if (typeof keepLayout !== 'boolean' || typeof aboveFloor !== 'boolean') return null;
  if (budgetCents !== null && !wholeAtLeast0(budgetCents)) return null;
  if (contents === undefined || canvases === undefined || mirrors === undefined || objects === undefined || families === undefined) return null;
  return { keepLayout, budgetCents, aboveFloor, contents, canvases, mirrors, objects, families };
}

/**
 * The style, size, layout and density answers kept before v4, each only when it was stored (a question an older step
 * did not ask gives nothing to adopt); null when one is there that is not readable, or the size (always asked) is
 * missing. A stored style that is not one of the presets adopts no style.
 */
function lookOf(raw: unknown): Partial<WallLook> | null {
  if (!isObject(raw)) return null;
  const size = PREFERENCES.find((p) => p === field(raw, 'sizePreference'));
  const storedLayout = field(raw, 'look');
  const layout = LOOKS.find((l) => l === storedLayout);
  const storedDensity = field(raw, 'density');
  const density = FILL_DENSITIES.find((x) => x === storedDensity);
  if (size === undefined || (storedLayout !== undefined && layout === undefined) || (storedDensity !== undefined && density === undefined)) return null;
  const adopt: Partial<WallLook> = {};
  if (Object.hasOwn(raw, 'styleId')) adopt.styleId = LOOK_PRESETS.find((p) => p.id === field(raw, 'styleId'))?.id ?? null;
  adopt.size = size;
  if (layout !== undefined) adopt.layout = layout;
  if (density !== undefined) adopt.density = density;
  return adopt;
}

/**
 * What was stored for this wall; null when the person has not answered for it yet, or what is
 * stored cannot be read (blocked storage, not JSON, an answer out of range): the wizard then
 * asks again, from the defaults.
 */
export function readFillPrefs(storage: PrefsStorage | null, wallId: string): FillPrefs | null {
  if (storage === null) return null;
  try {
    const v4 = storage.getItem(fillPrefsKey(wallId));
    if (v4 !== null) return prefsOf(v4, v3Families, false);
    const v3 = storage.getItem(v3FillPrefsKey(wallId));
    if (v3 !== null) return prefsOf(v3, v3Families, true);
    const v2 = storage.getItem(v2FillPrefsKey(wallId));
    return v2 === null ? null : prefsOf(v2, v2Families, true);
  } catch {
    // Storage is blocked or holds something that is not JSON.
    return null;
  }
}

/**
 * Stored text as prefs, its colours read by `read`, and with `withLook` (a key before v4) the look's four it holds as
 * `adopt`; null when it cannot be read. Throws on text that is not JSON.
 */
function prefsOf(text: string, read: (value: unknown) => readonly ColorFamily[] | undefined, withLook: boolean): FillPrefs | null {
  const raw: unknown = JSON.parse(text);
  if (!isObject(raw)) return null;
  const answers = answersOf(field(raw, 'answers'), read);
  const seed = field(raw, 'seed');
  if (answers === null || typeof seed !== 'number' || !Number.isSafeInteger(seed)) return null;
  if (!withLook) return { answers, seed };
  const adopt = lookOf(field(raw, 'answers'));
  return adopt === null ? null : { answers, seed, adopt };
}

/** Stores the wall's answers and seed. Storage that refuses is ignored: the fill still works for this visit. */
export function writeFillPrefs(storage: PrefsStorage | null, wallId: string, prefs: FillPrefs): void {
  if (storage === null) return;
  const { keepLayout, budgetCents, aboveFloor, contents, canvases, mirrors, objects, families } = prefs.answers;
  const answers: FillAnswers = { keepLayout, budgetCents, aboveFloor, contents, canvases, mirrors, objects, families: [...families] };
  try {
    storage.setItem(fillPrefsKey(wallId), JSON.stringify({ answers, seed: prefs.seed }));
  } catch {
    // Full or blocked.
  }
}

/**
 * A style picked outside the wizard (the Look section): the wall's stored answers take the style's share, as the
 * wizard's Style does (`presetAnswers`: colours, contents, mirrors, objects), its thin colours topped up from the
 * pool the fill chooses from (`topUpFamilies`; the preset's own colours while the catalogue is not in), and the seed
 * goes back to 0. Nothing is written when the wall has no answers yet or `id` names no style. Returns whether it wrote.
 */
export function applyStyleToFillPrefs(storage: PrefsStorage | null, wallId: string, id: string, catalog: Catalog | null, filter: CatalogFilter): boolean {
  const prefs = readFillPrefs(storage, wallId);
  const preset = presetOf(id);
  if (prefs === null || preset === undefined) return false;
  const answers = presetAnswers(prefs.answers, preset.id);
  const families = catalog === null ? answers.families : topUpFamilies(preset, applyFilter(catalog, filter).filter(hangsOnWall), answers.budgetCents !== null).families;
  writeFillPrefs(storage, wallId, { answers: { ...answers, families }, seed: 0 });
  return true;
}

/** Forgets a wall's answers, when the wall is deleted. */
export function forgetFillPrefs(storage: PrefsStorage | null, wallId: string): void {
  if (storage === null) return;
  try {
    storage.removeItem(fillPrefsKey(wallId));
    storage.removeItem(v3FillPrefsKey(wallId));
    storage.removeItem(v2FillPrefsKey(wallId));
    storage.removeItem(legacyFillPrefsKey(wallId));
  } catch {
    // Blocked.
  }
}
