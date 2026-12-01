/**
 * Keyboard chords → commands (docs/PLAN.md section 2.4). One table, pure, so it is tested
 * without a DOM. `commands.ts` maps each command to the store action that carries it out.
 */

export type NudgeCommand =
  | 'nudgeLeft'
  | 'nudgeRight'
  | 'nudgeUp'
  | 'nudgeDown'
  | 'nudgeLeftFar'
  | 'nudgeRightFar'
  | 'nudgeUpFar'
  | 'nudgeDownFar';

export type AlignCommand = 'alignLeft' | 'alignCenter' | 'alignRight' | 'alignTop' | 'alignMiddle' | 'alignBottom';

export type Command =
  | 'undo'
  | 'redo'
  | 'delete'
  | 'escape'
  | 'selectAll'
  | 'duplicate'
  | 'group'
  | 'ungroup'
  | 'toggleLock'
  | 'rotate'
  | 'bringToFront'
  | 'sendToBack'
  | AlignCommand
  | NudgeCommand;

/** The parts of a `KeyboardEvent` a chord is matched on. */
export interface KeyChord {
  readonly key: string;
  /**
   * `KeyboardEvent.code`, the physical key. Chords with Alt are matched on it, because
   * with Option held a Mac reports the character typed (`Ò` for Option+Shift+L), not the letter.
   */
  readonly code?: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** Where the keystroke happened. */
export interface KeyContext {
  /** True on Apple platforms, where the command key is Cmd; elsewhere it is Ctrl. */
  readonly mac: boolean;
  /** Focus is in a text field, a menu or other text entry: the key may belong to it. */
  readonly inTextField: boolean;
  /** That field holds typing that has not been committed to the doc yet. */
  readonly hasDraft: boolean;
}

/**
 * When a binding applies while focus is in a text field:
 * - `never`: the key belongs to the field (Backspace edits text, arrows move the caret);
 * - `unlessDraft`: it is the doc's unless the field holds an uncommitted draft (undo, which
 *   mid-edit belongs to the text box).
 */
export type TextFieldRule = 'never' | 'unlessDraft';

export interface Binding {
  /** `KeyboardEvent.key`, lower-cased. For a chord with Alt: the letter on the physical key. */
  readonly key: string;
  /** Needs Alt (Option on a Mac). */
  readonly alt: boolean;
  /** Needs the platform's command key: Cmd on a Mac, Ctrl elsewhere. */
  readonly mod: boolean;
  readonly shift: boolean;
  readonly command: Command;
  readonly inTextField: TextFieldRule;
  /** Limits the binding to one platform family. Left out: both. */
  readonly platform?: 'mac' | 'other';
}

const bind = (
  key: string,
  command: Command,
  opts: { mod?: boolean; shift?: boolean; alt?: boolean; inTextField?: TextFieldRule; platform?: 'mac' | 'other' } = {},
): Binding => ({
  key,
  command,
  alt: opts.alt ?? false,
  mod: opts.mod ?? false,
  shift: opts.shift ?? false,
  inTextField: opts.inTextField ?? 'never',
  ...(opts.platform === undefined ? {} : { platform: opts.platform }),
});

/** Every shortcut the planner has. */
export const KEYMAP: readonly Binding[] = [
  bind('z', 'undo', { mod: true, inTextField: 'unlessDraft' }),
  bind('z', 'redo', { mod: true, shift: true, inTextField: 'unlessDraft' }),
  bind('y', 'redo', { mod: true, inTextField: 'unlessDraft', platform: 'other' }),
  bind('delete', 'delete'),
  bind('backspace', 'delete'),
  bind('escape', 'escape'),
  bind('a', 'selectAll', { mod: true }),
  bind('d', 'duplicate', { mod: true }),
  // Group and ungroup (GROUP-1).
  bind('g', 'group', { mod: true }),
  bind('g', 'ungroup', { mod: true, shift: true }),
  bind('l', 'toggleLock', { mod: true }),
  bind('r', 'rotate'),
  bind(']', 'bringToFront'),
  bind('[', 'sendToBack'),
  // Align (SNAP-3): Alt+Shift with the initial of the edge; C is centre across, M is middle up and down.
  bind('l', 'alignLeft', { alt: true, shift: true }),
  bind('c', 'alignCenter', { alt: true, shift: true }),
  bind('r', 'alignRight', { alt: true, shift: true }),
  bind('t', 'alignTop', { alt: true, shift: true }),
  bind('m', 'alignMiddle', { alt: true, shift: true }),
  bind('b', 'alignBottom', { alt: true, shift: true }),
  // Arrow keys nudge by 1/8"; with Shift, by 1" (SNAP-5).
  bind('arrowleft', 'nudgeLeft'),
  bind('arrowright', 'nudgeRight'),
  bind('arrowup', 'nudgeUp'),
  bind('arrowdown', 'nudgeDown'),
  bind('arrowleft', 'nudgeLeftFar', { shift: true }),
  bind('arrowright', 'nudgeRightFar', { shift: true }),
  bind('arrowup', 'nudgeUpFar', { shift: true }),
  bind('arrowdown', 'nudgeDownFar', { shift: true }),
];

/**
 * The command a keystroke means here, or null. The command key is Cmd on a Mac and Ctrl
 * elsewhere, and the other of the two never stands in for it: Ctrl+A on a Mac is the
 * system's "start of line", and the Windows key is not a shortcut key.
 */
export function commandForKey(e: KeyChord, context: KeyContext): Command | null {
  const mod = context.mac ? e.metaKey : e.ctrlKey;
  const otherMod = context.mac ? e.ctrlKey : e.metaKey;
  if (otherMod) return null;
  // With Alt, the letter is read off the physical key (`KeyL` → `l`) where the event gives one.
  const physical = e.altKey && e.code !== undefined ? /^Key([A-Z])$/.exec(e.code)?.[1] : undefined;
  const key = (physical ?? e.key).toLowerCase();
  const platform = context.mac ? 'mac' : 'other';
  const binding = KEYMAP.find(
    (b) =>
      b.key === key && b.alt === e.altKey && b.mod === mod && b.shift === e.shiftKey && (b.platform === undefined || b.platform === platform),
  );
  if (binding === undefined) return null;
  if (context.inTextField && (binding.inTextField === 'never' || context.hasDraft)) return null;
  return binding.command;
}

/** Nudge distances in wall units: 1/8" and 1". */
export const NUDGE_STEP = 2;
export const NUDGE_STEP_FAR = 16;

/** How far each nudge command moves the selection, in wall units (+y up). */
export const NUDGE_DELTAS: Record<NudgeCommand, { readonly x: number; readonly y: number }> = {
  nudgeLeft: { x: -NUDGE_STEP, y: 0 },
  nudgeRight: { x: NUDGE_STEP, y: 0 },
  nudgeUp: { x: 0, y: NUDGE_STEP },
  nudgeDown: { x: 0, y: -NUDGE_STEP },
  nudgeLeftFar: { x: -NUDGE_STEP_FAR, y: 0 },
  nudgeRightFar: { x: NUDGE_STEP_FAR, y: 0 },
  nudgeUpFar: { x: 0, y: NUDGE_STEP_FAR },
  nudgeDownFar: { x: 0, y: -NUDGE_STEP_FAR },
};

export function isNudge(command: Command): command is NudgeCommand {
  return command in NUDGE_DELTAS;
}

/** The edge each align command aligns by. */
export const ALIGN_COMMAND_EDGES: Record<AlignCommand, 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom'> = {
  alignLeft: 'left',
  alignCenter: 'center-x',
  alignRight: 'right',
  alignTop: 'top',
  alignMiddle: 'center-y',
  alignBottom: 'bottom',
};

export function isAlign(command: Command): command is AlignCommand {
  return command in ALIGN_COMMAND_EDGES;
}
