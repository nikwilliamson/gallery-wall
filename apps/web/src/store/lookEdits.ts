/**
 * Look edits on top of a result on show (a fill or an arrangement). A change to the Look with a result on show
 * replaces it in place, as one undo step; any run of Look-only steps since that result (a Size change Arrange ignores,
 * say) is folded in with it. Shared by the fill session and Arrange's re-run (`actions/layout.ts`).
 */
import type { WallDoc } from '../doc/types';
import type { DocState, HistoryEntry } from './docStore';

/** The doc's parts a Look edit leaves alone: all but the look (and `updatedAt`, which every change stamps). */
export const sameButLook = (a: WallDoc, b: WallDoc): boolean =>
  (Object.keys(a) as (keyof WallDoc)[]).every((key) => key === 'look' || key === 'updatedAt' || a[key] === b[key]) && Object.keys(a).length === Object.keys(b).length;

/**
 * How many steps sit on the result on show (its undo `step`, the `doc` it left, at `revision`), each a Look edit (the
 * doc changed in its look alone); null when anything else has changed the wall since (an edit, an undo, another wall).
 */
export function lookEditsOn(shown: { readonly revision: number; readonly doc: WallDoc; readonly step: HistoryEntry }, state: DocState): number | null {
  const at = state.undoStack.lastIndexOf(shown.step);
  if (at < 0) return null;
  const edits = state.undoStack.length - 1 - at;
  if (edits === 0) return state.revision === shown.revision ? 0 : null;
  return sameButLook(state.doc, shown.doc) ? edits : null;
}
