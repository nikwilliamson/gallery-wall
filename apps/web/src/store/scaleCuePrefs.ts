/**
 * The scale cue's settings for one wall: which cue is showing and where each was dragged
 * to. A preference, not part of the document: it is never exported, never an undo step,
 * and is kept in localStorage under the wall's id. No React here.
 */
import { SCALE_CUE_KINDS, type ScaleCueKind } from '../canvas/scaleCue';

export interface ScaleCuePrefs {
  /** The cue on show, or null for none. */
  readonly kind: ScaleCueKind | null;
  /** Each cue's left edge in wall units, or null while it stands in its default place. */
  readonly person: number | null;
  readonly sofa: number | null;
}

export const NO_SCALE_CUE: ScaleCuePrefs = { kind: null, person: null, sofa: null };

export const sameScaleCue = (a: ScaleCuePrefs, b: ScaleCuePrefs): boolean => a.kind === b.kind && a.person === b.person && a.sofa === b.sofa;

/** The part of `Storage` this needs. `localStorage` satisfies it. */
export type PrefsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const scaleCueKey = (wallId: string): string => `salon:scale-cue:${wallId}`;

const position = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null);

/** Reads what was stored for this wall. Anything missing or unreadable is the default: no cue, nothing dragged. */
export function readScaleCue(storage: PrefsStorage | null, wallId: string): ScaleCuePrefs {
  if (storage === null) return NO_SCALE_CUE;
  try {
    const text = storage.getItem(scaleCueKey(wallId));
    if (text === null) return NO_SCALE_CUE;
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null) return NO_SCALE_CUE;
    const kind: unknown = Reflect.get(raw, 'kind');
    return {
      kind: SCALE_CUE_KINDS.find((k) => k === kind) ?? null,
      person: position(Reflect.get(raw, 'person')),
      sofa: position(Reflect.get(raw, 'sofa')),
    };
  } catch {
    // Storage is blocked or holds something that is not JSON.
    return NO_SCALE_CUE;
  }
}

/** Stores the wall's settings; the default state takes its entry away. Storage that refuses is ignored: the cue still works for this visit. */
export function writeScaleCue(storage: PrefsStorage | null, wallId: string, prefs: ScaleCuePrefs): void {
  if (storage === null) return;
  try {
    if (sameScaleCue(prefs, NO_SCALE_CUE)) storage.removeItem(scaleCueKey(wallId));
    else storage.setItem(scaleCueKey(wallId), JSON.stringify({ kind: prefs.kind, person: prefs.person, sofa: prefs.sofa }));
  } catch {
    // Full or blocked.
  }
}

/** Forgets a wall's settings, when the wall is deleted. */
export function forgetScaleCue(storage: PrefsStorage | null, wallId: string): void {
  writeScaleCue(storage, wallId, NO_SCALE_CUE);
}

interface DocSource {
  getState(): { readonly doc: { readonly id: string } };
  subscribe(listener: (state: { readonly doc: { readonly id: string } }, prev: { readonly doc: { readonly id: string } }) => void): () => void;
}

interface CueSource {
  getState(): { readonly scaleCue: ScaleCuePrefs; setScaleCue(prefs: ScaleCuePrefs): void };
  subscribe(listener: (state: { readonly scaleCue: ScaleCuePrefs }, prev: { readonly scaleCue: ScaleCuePrefs }) => void): () => void;
}

/**
 * Keeps the UI store's scale cue and storage in step: the open wall's settings are loaded
 * now and whenever another wall is opened, and every change is stored under the wall that
 * is open. Returns a function that stops it.
 */
export function bindScaleCue(doc: DocSource, ui: CueSource, storage: PrefsStorage | null): () => void {
  const load = (wallId: string): void => ui.getState().setScaleCue(readScaleCue(storage, wallId));
  load(doc.getState().doc.id);
  const offDoc = doc.subscribe((state, prev) => {
    if (state.doc.id !== prev.doc.id) load(state.doc.id);
  });
  const offUi = ui.subscribe((state, prev) => {
    if (state.scaleCue === prev.scaleCue) return;
    const wallId = doc.getState().doc.id;
    // What was just loaded is in storage already.
    if (!sameScaleCue(state.scaleCue, readScaleCue(storage, wallId))) writeScaleCue(storage, wallId, state.scaleCue);
  });
  return () => {
    offDoc();
    offUi();
  };
}
