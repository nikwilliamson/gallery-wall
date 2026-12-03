/**
 * The Fill the wall answers for one wall, and the seed of the fill last shown, so pressing
 * Fill again does not ask twice. A preference, not part of the document: never exported,
 * never an undo step, kept in localStorage under the wall's id beside the scale cue
 * (`scaleCuePrefs.ts`) and forgotten when the wall is deleted. No React here.
 */
import type { FillLook, SizePreference } from '@salon/layout';
import { DEFAULT_FILL_ANSWERS, type FillAnswers } from '../doc/toFillRequest';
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

const field = (raw: object, key: string): unknown => Reflect.get(raw, key);
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value);
const wholeAtLeast0 = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const wholeAtLeast1 = (value: unknown): value is number => wholeAtLeast0(value) && value >= 1;

/**
 * The answers as stored, or null unless every one is there and is one the setup step can give. Answers kept before
 * the step asked for a look have none: they are read with the default look, so the person is not asked everything again.
 */
function answersOf(raw: unknown): FillAnswers | null {
  if (!isObject(raw)) return null;
  const keepLayout = field(raw, 'keepLayout');
  const mixedFinishes = field(raw, 'mixedFinishes');
  const budgetCents = field(raw, 'budgetCents');
  const aboveFloor = field(raw, 'aboveFloor');
  const maxFrames = field(raw, 'maxFrames');
  const stored = field(raw, 'look');
  const look = stored === undefined ? DEFAULT_FILL_ANSWERS.look : LOOKS.find((l) => l === stored);
  const sizePreference = PREFERENCES.find((p) => p === field(raw, 'sizePreference'));
  if (typeof keepLayout !== 'boolean' || typeof mixedFinishes !== 'boolean' || look === undefined || sizePreference === undefined) return null;
  if (budgetCents !== null && !wholeAtLeast0(budgetCents)) return null;
  if (typeof aboveFloor !== 'boolean' || (maxFrames !== null && !wholeAtLeast1(maxFrames))) return null;
  return { keepLayout, sizePreference, look, budgetCents, mixedFinishes, aboveFloor, maxFrames };
}

/**
 * What was stored for this wall; null when the person has not answered for it yet, or what is
 * stored cannot be read (blocked storage, not JSON, a field missing or out of range, as an
 * older shape would be): the setup step then asks again, from the defaults.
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
  const { keepLayout, sizePreference, look, budgetCents, mixedFinishes, aboveFloor, maxFrames } = prefs.answers;
  try {
    storage.setItem(fillPrefsKey(wallId), JSON.stringify({ answers: { keepLayout, sizePreference, look, budgetCents, mixedFinishes, aboveFloor, maxFrames }, seed: prefs.seed }));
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
