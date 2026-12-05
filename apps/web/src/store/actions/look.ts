/**
 * Edits to the wall's look (Style, Layout, Size, Density, Gap). Each function is one `commit`,
 * so one undo step, or none when the look comes out as it was (`commitLook`). A gap is never
 * stored under the wall's minimum gap.
 */
import { densityGap, densityOf, isMigratedLook, lookGap } from '../../doc/look';
import { presetOf } from '../../doc/lookPresets';
import type { Sx, WallDensity, WallLook } from '../../doc/types';
import type { LookId } from '../../onboarding/looks';
import type { DocStore } from '../docStore';

/** The undo label for a change to these fields of the look: the field's own, or "Set look" for several. */
const FIELD_LABELS: Partial<Record<keyof WallLook, string>> = { layout: 'Set layout', size: 'Set size', styleId: 'Choose style', density: 'Set density', gap: 'Set gap' };
function lookLabel(look: WallLook, change: Partial<WallLook>): string {
  const changed = (Object.keys(change) as (keyof WallLook)[]).filter((key) => change[key] !== undefined && change[key] !== look[key]);
  const only = changed.length === 1 ? changed[0] : undefined;
  return (only === undefined ? undefined : FIELD_LABELS[only]) ?? 'Set look';
}

const LOOK_FIELDS = ['styleId', 'layout', 'size', 'density', 'gap'] as const satisfies readonly (keyof WallLook)[];

/**
 * Commits the look `next` makes of the current one (given the wall's minimum gap) as one undo step named `label`. Nothing
 * when every field comes out as it was: an edit that changes nothing adds no undo step, and so redoes no run on show.
 */
function commitLook(store: DocStore, label: string, next: (look: WallLook, minGap: Sx) => WallLook): void {
  const { look, constraints } = store.getState().doc;
  const after = next(look, constraints.minGap);
  if (LOOK_FIELDS.every((key) => after[key] === look[key])) return;
  store.getState().commit(label, (draft) => {
    draft.look = after;
  });
}

/** Sets the style, layout or size; density and gap have their own actions. */
export function setLook(store: DocStore, change: Partial<Omit<WallLook, 'gap' | 'density'>>): void {
  commitLook(store, lookLabel(store.getState().doc.look, change), (look) => ({ ...look, ...change }));
}

/** Sets the density and the gap it stands for, raised to the wall's minimum gap. */
export function setDensity(store: DocStore, density: WallDensity): void {
  commitLook(store, 'Set density', (look, minGap) => ({ ...look, density, gap: lookGap({ ...look, gap: densityGap(density) }, minGap) }));
}

/** Sets a custom gap, raised to the wall's minimum gap; `raised` says it was. Density follows the stored gap. */
export function setLookGap(store: DocStore, gap: Sx): { gap: Sx; raised: boolean } {
  const stored = lookGap({ ...store.getState().doc.look, gap }, store.getState().doc.constraints.minGap);
  commitLook(store, 'Set gap', (look) => ({ ...look, gap: stored, density: densityOf(stored) }));
  return { gap: stored, raised: stored !== gap };
}

/** Picks a style and takes its layout, size and density; `null` clears the style and keeps the rest. */
export function chooseLookStyle(store: DocStore, id: LookId | null): void {
  const preset = presetOf(id);
  commitLook(store, 'Choose style', (look, minGap) => {
    if (preset === undefined) return { ...look, styleId: id };
    const gap = lookGap({ ...look, gap: densityGap(preset.density) }, minGap);
    return { ...look, styleId: preset.id, layout: preset.layout, size: preset.sizePreference, density: preset.density, gap };
  });
}

/**
 * Gives a wall whose look is still the migration's (`isMigratedLook`) the look Fill's answers held before it moved onto
 * the wall (`FillPrefs.adopt`), as one undo step; a density brings its gap. Returns whether the look changed.
 */
export function adoptFillLook(store: DocStore, adopt: Partial<WallLook>): boolean {
  if (!isMigratedLook(store.getState().doc)) return false;
  const before = store.getState().revision;
  const { density } = adopt;
  // A gap comes only with a density, so it does not name the step.
  commitLook(store, lookLabel(store.getState().doc.look, { ...adopt, gap: undefined }), (look, minGap) => {
    // A gap comes only with a density.
    const next: WallLook = { ...look, ...adopt, density: look.density, gap: look.gap };
    if (density === undefined || density === null) return next;
    return { ...next, density, gap: lookGap({ ...next, gap: densityGap(density) }, minGap) };
  });
  return store.getState().revision !== before;
}

/** A style is set and its layout, size or density now differs from the preset's (kept beside the presets, which Fill's `isEdited` reads too). */
export { lookEdited } from '../../doc/lookPresets';
