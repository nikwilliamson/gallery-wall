/** Keyboard chords → commands. Pure, so it is tested without a DOM. Grows with M1.4. */

export type Command = 'undo' | 'redo' | 'delete';

/** The parts of a `KeyboardEvent` a chord is matched on. */
export interface KeyChord {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z redoes, and Ctrl+Y also redoes.
 * Either modifier works on every platform, so nothing here needs to know the OS.
 * Delete and Backspace on their own remove the selection.
 */
export function commandForKey(e: KeyChord): Command | null {
  if (e.key === 'Delete' || e.key === 'Backspace') {
    return e.altKey || e.metaKey || e.ctrlKey || e.shiftKey ? null : 'delete';
  }
  if (e.altKey || !(e.metaKey || e.ctrlKey)) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey) return 'redo';
  return null;
}
