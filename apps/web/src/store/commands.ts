/**
 * What each keyboard command does: one entry per `Command` in `interaction/keymap.ts`,
 * each a store action. No React and no DOM, so the mapping is tested against plain stores.
 */
import { cancelGesture, gestureInFlight } from '../interaction/gesture';
import { ALIGN_COMMAND_EDGES, isAlign, isNudge, NUDGE_DELTAS, type Command } from '../interaction/keymap';
import { selectionUnits } from '../doc/groups';
import { alignSelection } from './actions/arrange';
import { groupSelection, ungroupSelection } from './actions/groups';
import {
  bringSelectionToFront,
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  rotateSelection,
  selectAll,
  sendSelectionToBack,
  toggleLockSelection,
} from './actions/selection';
import { liveEnteredGroup } from '../interaction/selection';
import { parentGroupId } from '../doc/groups';
import type { WallEditStore } from '../wallEdit/wallEditStore';
import type { DocStore } from './docStore';
import { historyModesFor } from './historyModes';
import type { UiStore } from './uiStore';

export interface CommandStores {
  readonly doc: DocStore;
  readonly ui: UiStore;
  /** Which setup step is open. Nudge and Delete leave wall features alone outside the wall-features step. */
  readonly wallEdit: WallEditStore;
}

/**
 * Carries out `command`. Returns true when the keystroke was the planner's to handle, so
 * the caller should stop the browser doing its own thing with it (Cmd+D bookmarks, Cmd+A
 * selects the page's text); false leaves the key to the browser.
 */
export function runCommand(command: Command, { doc, ui, wallEdit }: CommandStores): boolean {
  // A pointer gesture in flight works from the wall as it was when the pointer went down:
  // nothing changes the document or the selection under it. The key is still ours (Cmd+D
  // must not bookmark the page mid-drag). Escape, which cancels the gesture, goes through.
  if (gestureInFlight() && command !== 'escape' && command !== 'showShortcuts') return true;
  if (isNudge(command)) {
    // An arrow key with pieces selected is always ours, even when a locked piece or a wall feature stays put.
    nudgeSelection(doc, ui, NUDGE_DELTAS[command], wallEdit.getState());
    return ui.getState().selection.length > 0;
  }
  // Ours whenever a gallery piece is selected, so the browser never acts on the chord then.
  if (isAlign(command)) return alignSelection(doc, ui, ALIGN_COMMAND_EDGES[command]) || selectionUnits(doc.getState().doc, ui.getState().selection).length > 0;
  switch (command) {
    // Undo and redo keep to the mode the app is in (G5): outside wall history they step
    // through the edits to the pieces and stop at an edit to the wall, and the other way round
    // while the room or wall-features step is open. A refused step says why, over the canvas.
    // Opening and closing a step is never a step.
    case 'undo':
    case 'redo': {
      const history = historyModesFor(doc, wallEdit);
      const refusal = history.whyNot(command);
      if (refusal !== null) ui.getState().setNotice(refusal);
      else if (command === 'undo') history.undo();
      else history.redo();
      return true;
    }
    case 'delete':
      return deleteSelection(doc, ui, wallEdit.getState());
    case 'escape': {
      // One thing per press, in this order, so it is always clear what the next Escape does:
      //   1. a gesture in flight is cancelled;
      //   2. otherwise the selection is cleared;
      //   3. otherwise the entered group is left, one level (a nested group to the group
      //      around it, that group to the wall);
      //   4. otherwise a step opened on its own from the sidebar is closed. Onboarding is
      //      left only by its own buttons, so there the key does nothing more.
      // (In a text field the key never gets here.)
      if (cancelGesture()) return true;
      if (ui.getState().selection.length > 0) {
        ui.getState().setSelection([]);
        return true;
      }
      const entered = liveEnteredGroup(doc.getState().doc, ui.getState().enteredGroupId);
      if (entered !== null) {
        ui.getState().setEnteredGroup(parentGroupId(doc.getState().doc, entered));
        return true;
      }
      // A stale entered group (its group was undone away) is dropped without using up the key.
      if (ui.getState().enteredGroupId !== null) ui.getState().setEnteredGroup(null);
      if (wallEdit.getState().mode !== 'edit') return false;
      wallEdit.getState().close();
      return true;
    }
    case 'selectAll':
      selectAll(doc, ui);
      return true;
    case 'duplicate':
      duplicateSelection(doc, ui);
      return true;
    // Ours whether or not the selection can be grouped: Cmd+G is the browser's "find next".
    case 'group':
      groupSelection(doc, ui);
      return true;
    case 'ungroup':
      ungroupSelection(doc, ui);
      return true;
    case 'toggleLock':
      toggleLockSelection(doc, ui);
      return true;
    case 'rotate':
      return rotateSelection(doc, ui);
    case 'bringToFront':
      return bringSelectionToFront(doc, ui);
    case 'sendToBack':
      return sendSelectionToBack(doc, ui);
    case 'showShortcuts':
      ui.getState().setShortcutsOpen(true);
      return true;
  }
}
