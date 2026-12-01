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
import type { DocStore } from './docStore';
import type { UiStore } from './uiStore';

export interface CommandStores {
  readonly doc: DocStore;
  readonly ui: UiStore;
}

/**
 * Carries out `command`. Returns true when the keystroke was the planner's to handle, so
 * the caller should stop the browser doing its own thing with it (Cmd+D bookmarks, Cmd+A
 * selects the page's text); false leaves the key to the browser.
 */
export function runCommand(command: Command, { doc, ui }: CommandStores): boolean {
  if (isNudge(command)) {
    // An arrow key with pieces selected is always ours, even when a locked piece stays put.
    nudgeSelection(doc, ui, NUDGE_DELTAS[command]);
    return ui.getState().selection.length > 0;
  }
  // Ours whenever a gallery piece is selected, so the browser never acts on the chord then.
  if (isAlign(command)) return alignSelection(doc, ui, ALIGN_COMMAND_EDGES[command]) || selectedItems(doc.getState().doc, ui.getState().selection).length > 0;
  switch (command) {
    case 'undo':
      doc.getState().undo();
      return true;
    case 'redo':
      doc.getState().redo();
      return true;
    case 'delete':
      return deleteSelection(doc, ui);
    case 'escape': {
      // A gesture in flight is cancelled first; otherwise Escape clears the selection.
      if (cancelGesture()) return true;
      if (ui.getState().selection.length === 0) return false;
      ui.getState().setSelection([]);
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
