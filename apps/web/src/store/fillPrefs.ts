/**
 * The Fill the wall answers for one wall, and the seed of the fill last shown, so pressing
 * Fill again does not ask twice. A preference, not part of the document: never exported,
 * never an undo step, kept in localStorage under the wall's id beside the scale cue
 * (`scaleCuePrefs.ts`) and forgotten when the wall is deleted. No React here.
 */
import type { FillLook, SizePreference } from '@salon/layout';
import { FINISH_FAMILIES, type FinishFamily } from '../doc/catalog';
import { DEFAULT_FILL_ANSWERS, FILL_AMOUNTS, FILL_CONTENTS, FILL_DENSITIES, type FillAnswers } from '../doc/toFillRequest';
import type { PrefsStorage } from './scaleCuePrefs';

export interface FillPrefs {
  readonly answers: FillAnswers;
  readonly seed: number;
}

/**
 * v2 since a whole-wall fill runs to the floor with no frame limit by default: answers kept
 * under the first key hold the old defaults (above 24", up to 40), so they are not read.
 */
export const fillPrefsKey = (wallId: string): string => `salon:fill:v2:${wallId}`;
/** The first key, no longer read; forgotten with the wall. */
const legacyFillPrefsKey = (wallId: string): string => `salon:fill:${wallId}`;

const LOOKS: readonly FillLook[] = ['grid', 'mixed', 'organic'];
const PREFERENCES: readonly SizePreference[] = ['smaller', 'medium', 'larger'];
/** What a stored "Mixed finishes" (the one-page step's tick box) reads as: the finishes that are one colour each, black the main one. */
const MIXED_FINISHES: readonly FinishFamily[] = ['black', 'white', 'natural-wood', 'dark-wood', 'brass-gold', 'silver-chrome'];

const field = (raw: object, key: string): unknown => Reflect.get(raw, key);
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value);
const wholeAtLeast0 = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** A stored answer that is one of `options`; the default when nothing was stored (an older shape); undefined when it is anything else. */
function oneOf<T extends string>(raw: object, key: string, options: readonly T[], fallback: T): T | undefined {
  const stored = field(raw, key);
  return stored === undefined ? fallback : options.find((o) => o === stored);
}

/** The stored colours, in their order, each once; undefined when it is not a list of finish families. */
function familiesOf(raw: object): readonly FinishFamily[] | undefined {
  const stored = field(raw, 'families');
  // Answers kept by the one-page step have a "Mixed finishes" tick in place of the colours.
  if (stored === undefined) return field(raw, 'mixedFinishes') === true ? MIXED_FINISHES : DEFAULT_FILL_ANSWERS.families;
  if (!Array.isArray(stored)) return undefined;
  const families = stored.map((value: unknown) => FINISH_FAMILIES.find((f) => f === value));
  return families.every((f) => f !== undefined) ? [...new Set(families)] : undefined;
}

/**
 * The answers as stored, or null when one is there that the wizard cannot give. Answers kept by an older setup step
 * are read as they are, so the person is not asked everything again: a question it did not ask (the look, the
 * density, what goes on the wall, the colours) takes its default, its "Mixed finishes" becomes a list of colours,
 * and its "Up to how many frames" is dropped (a fill has no frame limit).
 */
function answersOf(raw: unknown): FillAnswers | null {
  if (!isObject(raw)) return null;
  const keepLayout = field(raw, 'keepLayout');
  const budgetCents = field(raw, 'budgetCents');
  const aboveFloor = field(raw, 'aboveFloor');
  const d = DEFAULT_FILL_ANSWERS;
  const look = oneOf(raw, 'look', LOOKS, d.look);
  const density = oneOf(raw, 'density', FILL_DENSITIES, d.density);
  const contents = oneOf(raw, 'contents', FILL_CONTENTS, d.contents);
  const canvases = oneOf(raw, 'canvases', FILL_AMOUNTS, d.canvases);
  const mirrors = oneOf(raw, 'mirrors', FILL_AMOUNTS, d.mirrors);
  const objects = oneOf(raw, 'objects', FILL_AMOUNTS, d.objects);
  const families = familiesOf(raw);
  const sizePreference = PREFERENCES.find((p) => p === field(raw, 'sizePreference'));
  if (typeof keepLayout !== 'boolean' || typeof aboveFloor !== 'boolean' || sizePreference === undefined) return null;
  if (budgetCents !== null && !wholeAtLeast0(budgetCents)) return null;
  if (look === undefined || density === undefined || contents === undefined || canvases === undefined || mirrors === undefined || objects === undefined || families === undefined) return null;
  return { keepLayout, sizePreference, look, density, budgetCents, aboveFloor, contents, canvases, mirrors, objects, families };
}

/**
 * What was stored for this wall; null when the person has not answered for it yet, or what is
 * stored cannot be read (blocked storage, not JSON, an answer out of range): the wizard then
 * asks again, from the defaults.
 */
export function readFillPrefs(storage: PrefsStorage | null, wallId: string): FillPrefs | null {
  if (storage === null) return null;
  try {
    const text = storage.getItem(fillPrefsKey(wallId));
    if (text === null) return null;
    const raw: unknown = JSON.parse(text);
    if (!isObject(raw)) return null;
    const answers = answersOf(field(raw, 'answers'));
    const seed = field(raw, 'seed');
    return answers === null || typeof seed !== 'number' || !Number.isSafeInteger(seed) ? null : { answers, seed };
  } catch {
    // Storage is blocked or holds something that is not JSON.
    return null;
  }
}

/** Stores the wall's answers and seed. Storage that refuses is ignored: the fill still works for this visit. */
export function writeFillPrefs(storage: PrefsStorage | null, wallId: string, prefs: FillPrefs): void {
  if (storage === null) return;
  const { keepLayout, sizePreference, look, density, budgetCents, aboveFloor, contents, canvases, mirrors, objects, families } = prefs.answers;
  const answers: FillAnswers = { keepLayout, sizePreference, look, density, budgetCents, aboveFloor, contents, canvases, mirrors, objects, families: [...families] };
  try {
    storage.setItem(fillPrefsKey(wallId), JSON.stringify({ answers, seed: prefs.seed }));
  } catch {
    // Full or blocked.
  }
}

/** Forgets a wall's answers, when the wall is deleted. */
export function forgetFillPrefs(storage: PrefsStorage | null, wallId: string): void {
  if (storage === null) return;
  try {
    storage.removeItem(fillPrefsKey(wallId));
    storage.removeItem(legacyFillPrefsKey(wallId));
  } catch {
    // Blocked.
  }
}
