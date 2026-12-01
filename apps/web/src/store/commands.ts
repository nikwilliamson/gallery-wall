/**
 * What each keyboard command does: one entry per `Command` in `interaction/keymap.ts`,
 * each a store action. No React and no DOM, so the mapping is tested against plain stores.
 */
import { cancelGesture } from '../interaction/gesture';
import { ALIGN_COMMAND_EDGES, isAlign, isNudge, NUDGE_DELTAS, type Command } from '../interaction/keymap';
import { alignSelection } from './actions/arrange';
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
import { selectedItems } from '../interaction/selection';
import type { WizardStore } from '../wizard/wizardStore';
import type { DocStore } from './docStore';
import type { UiStore } from './uiStore';

export interface CommandStores {
  readonly doc: DocStore;
  readonly ui: UiStore;
  /** Wall setup: open or not. Nudge and Delete leave wall features alone while it is closed. */
  readonly wizard: WizardStore;
}

/**
 * Carries out `command`. Returns true when the keystroke was the planner's to handle, so
 * the caller should stop the browser doing its own thing with it (Cmd+D bookmarks, Cmd+A
 * selects the page's text); false leaves the key to the browser.
 */
export function runCommand(command: Command, { doc, ui, wizard }: CommandStores): boolean {
  if (isNudge(command)) {
    // An arrow key with pieces selected is always ours, even when a locked piece or a wall feature stays put.
    nudgeSelection(doc, ui, NUDGE_DELTAS[command], wizard.getState());
    return ui.getState().selection.length > 0;
  }
  // Ours whenever a gallery piece is selected, so the browser never acts on the chord then.
  if (isAlign(command)) return alignSelection(doc, ui, ALIGN_COMMAND_EDGES[command]) || selectedItems(doc.getState().doc, ui.getState().selection).length > 0;
  switch (command) {
    // Undo and redo are history, not editing: they step back through earlier wall-feature
    // edits in planning too. Entering and leaving wall setup is never a step.
    case 'undo':
      doc.getState().undo();
      return true;
    case 'redo':
      doc.getState().redo();
      return true;
    case 'delete':
      return deleteSelection(doc, ui, wizard.getState());
    case 'escape': {
      // A gesture in flight is cancelled first; then Escape clears the selection; and with
      // nothing selected it leaves wall setup. (In a text field the key never gets here.)
      if (cancelGesture()) return true;
      if (ui.getState().selection.length > 0) {
        ui.getState().setSelection([]);
        return true;
      }
      if (!wizard.getState().open) return false;
      wizard.getState().close();
      return true;
    }
    case 'selectAll':
      selectAll(doc, ui);
      return true;
    case 'duplicate':
      duplicateSelection(doc, ui);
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
  }
}
