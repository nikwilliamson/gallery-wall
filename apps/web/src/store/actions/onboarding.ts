/**
 * What onboarding's buttons do to the wall (the panels are in `wallEdit/`): swapping the
 * starting point of a wall that is being set up, and "Add to wall" on the frame picker.
 * Plain TS over the stores, so it is tested without React.
 */
import { loadCatalog } from '../../doc/catalog';
import { createDefaultWall, withRefreshedExampleAreas } from '../../doc/defaultRoom';
import { createEmptyDoc } from '../../doc/defaults';
import { createPickedItems, pickerProblem } from '../../doc/framePicker';
import { addingProblem } from '../../doc/limits';
import { LINE_WEIGHTS } from '../../doc/toLayoutRequest';
import type { ItemId, WallDoc } from '../../doc/types';
import type { StartingPoint, WallEditStore } from '../../wallEdit/wallEditStore';
import type { DocStore } from '../docStore';
import type { LayoutSession, RunOutcome } from '../layoutSession';
import type { UiStore } from '../uiStore';
import { commitDoc } from './commitDoc';
import { addItems } from './items';

/**
 * The wall as its other starting point: the example room, or a blank 12' × 8' wall. It is
 * the same saved wall (its id, name, unit and creation time carry over); everything on it
 * is replaced.
 */
export function startingDoc(current: WallDoc, startingPoint: StartingPoint, now: string = new Date().toISOString()): WallDoc {
  const opts = { id: current.id, name: current.name, displayUnit: current.displayUnit, now };
  const doc = startingPoint === 'example' ? createDefaultWall(opts) : createEmptyDoc(opts);
  return { ...doc, createdAt: current.createdAt };
}

/** Whether swapping the starting point would throw work away: the wall has been changed since it was made. */
export function startingPointNeedsConfirm(doc: DocStore): boolean {
  return doc.getState().canUndo || doc.getState().canRedo;
}

/**
 * Replaces the wall being set up with the given starting point. This is not an undo step:
 * it clears the history, like opening another wall, so the caller confirms first when
 * `startingPointNeedsConfirm`. The selection goes with the old wall.
 */
export function restartWall(stores: { doc: DocStore; ui: UiStore; wallEdit: WallEditStore }, startingPoint: StartingPoint): void {
  const { doc, ui, wallEdit } = stores;
  ui.getState().setSelection([]);
  ui.getState().setEnteredGroup(null);
  doc.getState().replaceDoc(startingDoc(doc.getState().doc, startingPoint));
  wallEdit.getState().setStartingPoint(startingPoint);
}

export interface AddPickedResult {
  /** The pieces that were added, in the order they were picked. */
  readonly ids: readonly ItemId[];
  /** How arranging them went; null when it was not asked for or there was nothing to add. */
  readonly arranged: RunOutcome | null;
}

/** "Add 6 pieces", and with the arrangement folded in, "Add and arrange 6 pieces". */
export const addPiecesLabel = (count: number, arranged: boolean): string =>
  `${arranged ? 'Add and arrange' : 'Add'} ${count} ${count === 1 ? 'piece' : 'pieces'}`;

/**
 * "Add to wall": makes every piece the picker asks for, as ONE undo step, ends onboarding
 * and leaves the new pieces selected. With "Arrange them on the wall for me" on, Salon then
 * runs over the whole wall (locked pieces and wall features are obstacles), and when it
 * commits, its step is folded into the first: one Undo takes back the arrangement and the
 * pieces together. If the example room was edited in the room step and its two shipped
 * areas were not (`withRefreshedExampleAreas`), they are worked out again for the room as it
 * is first, in that same step; areas the user moved, drew or gave a layout are left alone.
 * If the pieces do not fit they stay where the default placement put them, and the fit
 * failure shows in "Arrange automatically", unfolded.
 *
 * Nothing happens while the picker is over its cap; the panel shows why (`pickerProblem`).
 * Nor when the wall cannot hold that many more pieces (`doc/limits.ts`): onboarding stays
 * open and the canvas says why.
 */
export async function addPickedPieces(stores: { doc: DocStore; ui: UiStore; wallEdit: WallEditStore; session: LayoutSession }): Promise<AddPickedResult> {
  const { doc, ui, wallEdit, session } = stores;
  const { picker, arrange } = wallEdit.getState();
  if (pickerProblem(picker) !== null) return { ids: [], arranged: null };
  // The catalogue is fetched on its first use; a picker with no real frame in it never asks for it.
  const catalog = Object.keys(picker.products).length > 0 ? await loadCatalog().catch(() => null) : null;
  if (catalog === null && Object.keys(picker.products).length > 0) {
    ui.getState().setNotice('The frame list did not load, so the real frames cannot be added. Try again, or take them off.');
    return { ids: [], arranged: null };
  }
  const items = createPickedItems(doc.getState().doc, picker, catalog);
  // The picker's own cap is not the wall's: a wall that is nearly full takes none of them.
  const full = addingProblem(doc.getState().doc, { items: items.length });
  if (full !== null) {
    ui.getState().setNotice(full);
    return { ids: [], arranged: null };
  }
  const steps = doc.getState().undoStack.length;
  const ids = addItems(doc, items, addPiecesLabel(items.length, false));
  wallEdit.getState().close();
  ui.getState().setEnteredGroup(null);
  ui.getState().setSelection(ids);
  if (ids.length === 0 || !arrange) return { ids, arranged: null };
  // The example room's shipped areas were worked out for the room as it came. If the room has been changed since and the
  // areas have not, they are worked out again, and that goes in the same step as adding the pieces.
  const refreshed = withRefreshedExampleAreas(doc.getState().doc);
  if (refreshed !== doc.getState().doc) {
    commitDoc(doc, 'Update areas', refreshed);
    if (doc.getState().undoStack.length === steps + 2) doc.getState().mergeLast(2, addPiecesLabel(ids.length, false));
  }
  // With the panel's "Straight lines", so a Shuffle after it walks the pool this layout came from.
  const arranged = await session.run({ kind: 'wall' }, 'salon', { lineWeight: LINE_WEIGHTS[ui.getState().layoutStraightLines] });
  if (arranged === 'committed') {
    // The run commits only when nothing else changed the doc meanwhile, so the two steps on top are the add and the arrangement.
    if (doc.getState().undoStack.length === steps + 2) doc.getState().mergeLast(2, addPiecesLabel(ids.length, true));
    // A whole-wall run selects everything it moved; what was asked for is the new pieces.
    ui.getState().setSelection(ids);
  } else if (arranged === 'failed' || arranged === 'error' || arranged === 'invalid' || arranged === 'nothing') {
    // With one piece selected the panel is folded to its heading: unfold it, so the reason is on screen.
    ui.getState().setLayoutPanelOpen(true);
  }
  return { ids, arranged };
}
