/**
 * Committing a doc that a pure function has already worked out (`doc/groups.ts`,
 * `doc/duplicate.ts`): the parts of it that differ from the doc in the store are put in
 * place as one undo step. Those functions share every item and group they did not touch
 * with the doc they were given, so what is unchanged stays the very same object and is
 * not redrawn.
 */
import { castDraft, current, type Draft } from 'immer';
import { settleShelves } from '../../doc/shelves';
import type { GalleryItem, ItemId, WallDoc } from '../../doc/types';
import type { CommitOptions, DocStore } from '../docStore';

/** Makes `next` the store's doc as one commit. Only items, the z-order, groups, areas and position references are carried over. */
export function commitDoc(store: DocStore, label: string, next: WallDoc, options?: CommitOptions): void {
  const { doc } = store.getState();
  if (next === doc) return;
  store.getState().commit(
    label,
    (draft) => {
      if (next.items !== doc.items) draft.items = castDraft(next.items);
      if (next.groups !== doc.groups) draft.groups = castDraft(next.groups);
      if (next.areas !== doc.areas) draft.areas = castDraft(next.areas);
      if (next.areaOrder !== doc.areaOrder) draft.areaOrder = [...next.areaOrder];
      if (next.itemOrder !== doc.itemOrder) draft.itemOrder = [...next.itemOrder];
      if (next.positionRefs !== doc.positionRefs) {
        if (next.positionRefs === undefined) delete draft.positionRefs;
        else draft.positionRefs = castDraft(next.positionRefs);
      }
    },
    options,
  );
}

/**
 * Runs a pure edit of the doc's items inside a commit's recipe: `edit` is given the draft
 * as it stands and returns a doc, and every item that differs is put into the draft. This
 * is how the shelf rule (`doc/shelves.ts`) is applied in the same undo step as the move
 * that calls for it. Only `items` is carried over.
 */
export function editItems(draft: Draft<WallDoc>, edit: (doc: WallDoc) => WallDoc): void {
  const before = current(draft) as WallDoc;
  const after = edit(before);
  if (after === before || after.items === before.items) return;
  const was: Readonly<Record<string, GalleryItem>> = before.items;
  for (const [id, item] of Object.entries(after.items)) {
    if (was[id] !== item) draft.items[id as ItemId] = castDraft(item);
  }
}

/** Makes the draft agree with the shelf rule: who sits on which shelf, in what order (`settleShelves`). */
export function settleDraft(draft: Draft<WallDoc>): void {
  editItems(draft, settleShelves);
}
