/**
 * Committing a doc that a pure function has already worked out (`doc/groups.ts`,
 * `doc/duplicate.ts`): the parts of it that differ from the doc in the store are put in
 * place as one undo step. Those functions share every item and group they did not touch
 * with the doc they were given, so what is unchanged stays the very same object and is
 * not redrawn.
 */
import { castDraft } from 'immer';
import type { WallDoc } from '../../doc/types';
import type { CommitOptions, DocStore } from '../docStore';

/** Makes `next` the store's doc as one commit. Only items, the z-order, groups and position references are carried over. */
export function commitDoc(store: DocStore, label: string, next: WallDoc, options?: CommitOptions): void {
  const { doc } = store.getState();
  if (next === doc) return;
  store.getState().commit(
    label,
    (draft) => {
      if (next.items !== doc.items) draft.items = castDraft(next.items);
      if (next.groups !== doc.groups) draft.groups = castDraft(next.groups);
      if (next.itemOrder !== doc.itemOrder) draft.itemOrder = [...next.itemOrder];
      if (next.positionRefs !== doc.positionRefs) {
        if (next.positionRefs === undefined) delete draft.positionRefs;
        else draft.positionRefs = castDraft(next.positionRefs);
      }
    },
    options,
  );
}
