/**
 * Edits to the wall itself: size, colour, trim and spacing rules. Each function is one
 * `commit`, so one undo step. They do not validate; the fields that call them do. The one
 * thing they hold to is the bounds no saved wall may break (`doc/limits.ts`): a size or a
 * spacing rule outside them is not stored.
 */
import { MAX_CONSTRAINT, MAX_LENGTH } from '../../doc/limits';
import type { Constraints, Sx, Wall } from '../../doc/types';
import type { DocStore } from '../docStore';

const isExtent = (n: number): boolean => n >= 1 && n <= MAX_LENGTH;

export function setWallWidth(store: DocStore, width: Sx): void {
  if (!isExtent(width)) return;
  store.getState().commit('Set wall width', (draft) => {
    draft.wall.width = width;
  });
}

/** v1 walls have a level ceiling, so one height sets both ends. */
export function setWallHeight(store: DocStore, height: Sx): void {
  if (!isExtent(height)) return;
  store.getState().commit('Set wall height', (draft) => {
    draft.wall.heightLeft = height;
    draft.wall.heightRight = height;
  });
}

export function setWallColor(store: DocStore, color: string): void {
  store.getState().commit('Set wall colour', (draft) => {
    draft.wall.color = color;
  });
}

export type TrimName = keyof Wall['trim'];

const TRIM_LABELS: Record<TrimName, string> = {
  baseboard: 'baseboard',
  crown: 'crown',
  chairRail: 'chair rail',
};

/**
 * Sets one piece of trim, or removes it with null. The whole value is replaced, so callers
 * change a single field by spreading the current one: `{ ...baseboard, keepOut: false }`.
 */
export function setTrim<K extends TrimName>(store: DocStore, name: K, value: Wall['trim'][K]): void {
  const current = store.getState().doc.wall.trim[name];
  const verb = value === null ? 'Remove' : current === null ? 'Add' : 'Change';
  store.getState().commit(`${verb} ${TRIM_LABELS[name]}`, (draft) => {
    const trim: Wall['trim'] = { ...draft.wall.trim, [name]: value };
    draft.wall.trim = trim;
  });
}

const CONSTRAINT_LABELS: Record<keyof Constraints, string> = {
  minGap: 'minimum gap',
  edgeMargin: 'edge margin',
  ceilingMargin: 'ceiling margin',
  fixtureClearance: 'fixture clearance',
  centerlineHeight: 'centerline height',
};

/** Changes one or more of the spacing rules in a single step. A value outside 0 to `MAX_CONSTRAINT` is left out. */
export function setConstraints(store: DocStore, change: Partial<Constraints>): void {
  const names = (Object.keys(change) as Array<keyof Constraints>).filter((k) => {
    const value = change[k];
    return value !== undefined && value >= 0 && value <= MAX_CONSTRAINT;
  });
  if (names.length === 0) return;
  const label = names.length === 1 && names[0] !== undefined ? `Set ${CONSTRAINT_LABELS[names[0]]}` : 'Change spacing';
  store.getState().commit(label, (draft) => {
    for (const name of names) {
      const value = change[name];
      if (value !== undefined) draft.constraints[name] = value;
    }
  });
}
