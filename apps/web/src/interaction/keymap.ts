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
  | 'showShortcuts'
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
  /**
   * Focus is on a control that moves with the arrow keys itself (a set of radio buttons, a
   * list row that is not selected): an arrow key belongs to it, not to the selection.
   */
  readonly arrowsTaken?: boolean;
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
  /**
   * The key is a character that some keyboards type with Shift and some without (`?`):
   * Shift is not looked at. Left out: Shift must be exactly as `shift` says.
   */
  readonly anyShift?: true;
  /**
   * No modifier is looked at: the key means this whatever is held with it. Escape, which
   * must cancel a drag while the drag's own modifiers are down (Alt for a copy, Shift or Alt
   * for a resize, Cmd/Ctrl for no snapping).
   */
  readonly anyModifiers?: true;
  readonly command: Command;
  readonly inTextField: TextFieldRule;
  /** Limits the binding to one platform family. Left out: both. */
  readonly platform?: 'mac' | 'other';
}

const bind = (
  key: string,
  command: Command,
  opts: { mod?: boolean; shift?: boolean; anyShift?: true; anyModifiers?: true; alt?: boolean; inTextField?: TextFieldRule; platform?: 'mac' | 'other' } = {},
): Binding => ({
  key,
  command,
  alt: opts.alt ?? false,
  mod: opts.mod ?? false,
  shift: opts.shift ?? false,
  inTextField: opts.inTextField ?? 'never',
  ...(opts.anyShift === undefined ? {} : { anyShift: opts.anyShift }),
  ...(opts.anyModifiers === undefined ? {} : { anyModifiers: opts.anyModifiers }),
  ...(opts.platform === undefined ? {} : { platform: opts.platform }),
});

/** Every shortcut the planner has. */
export const KEYMAP: readonly Binding[] = [
  bind('z', 'undo', { mod: true, inTextField: 'unlessDraft' }),
  bind('z', 'redo', { mod: true, shift: true, inTextField: 'unlessDraft' }),
  bind('y', 'redo', { mod: true, inTextField: 'unlessDraft', platform: 'other' }),
  bind('delete', 'delete'),
  bind('backspace', 'delete'),
  bind('escape', 'escape', { anyModifiers: true }),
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
  // This list, as a dialog.
  bind('?', 'showShortcuts', { anyShift: true }),
];

/**
 * The command a keystroke means here, or null. The command key is Cmd on a Mac and Ctrl
 * elsewhere, and the other of the two never stands in for it: Ctrl+A on a Mac is the
 * system's "start of line", and the Windows key is not a shortcut key.
 */
export function commandForKey(e: KeyChord, context: KeyContext): Command | null {
  const mod = context.mac ? e.metaKey : e.ctrlKey;
  const otherMod = context.mac ? e.ctrlKey : e.metaKey;
  // With Alt, the letter is read off the physical key (`KeyL` → `l`) where the event gives one.
  const physical = e.altKey && e.code !== undefined ? /^Key([A-Z])$/.exec(e.code)?.[1] : undefined;
  const key = (physical ?? e.key).toLowerCase();
  const platform = context.mac ? 'mac' : 'other';
  const binding = KEYMAP.find(
    (b) =>
      b.key === key &&
      (b.anyModifiers === true || (!otherMod && b.alt === e.altKey && b.mod === mod && (b.anyShift === true || b.shift === e.shiftKey))) &&
      (b.platform === undefined || b.platform === platform),
  );
  if (binding === undefined) return null;
  if (context.arrowsTaken === true && binding.key.startsWith('arrow')) return null;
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

/** The sections of the keyboard shortcuts dialog, in the order they are shown. */
export const SHORTCUT_SECTIONS = ['Edit', 'Move and arrange', 'Align', 'Groups', 'Help'] as const;
export type ShortcutSection = (typeof SHORTCUT_SECTIONS)[number];

/**
 * What each command is called in the shortcuts dialog and which section it is under.
 * Commands that share a label share a row (the four arrow keys). A record over `Command`,
 * so a command added to the keymap without a name here does not compile.
 */
export const COMMAND_INFO: Record<Command, { readonly section: ShortcutSection; readonly label: string }> = {
  undo: { section: 'Edit', label: 'Undo' },
  redo: { section: 'Edit', label: 'Redo' },
  selectAll: { section: 'Edit', label: 'Select every unlocked piece' },
  duplicate: { section: 'Edit', label: 'Duplicate' },
  delete: { section: 'Edit', label: 'Delete' },
  escape: { section: 'Edit', label: 'Cancel a drag, clear the selection, leave a group or close a step' },
  nudgeLeft: { section: 'Move and arrange', label: 'Nudge by 1/8"' },
  nudgeRight: { section: 'Move and arrange', label: 'Nudge by 1/8"' },
  nudgeUp: { section: 'Move and arrange', label: 'Nudge by 1/8"' },
  nudgeDown: { section: 'Move and arrange', label: 'Nudge by 1/8"' },
  nudgeLeftFar: { section: 'Move and arrange', label: 'Nudge by 1"' },
  nudgeRightFar: { section: 'Move and arrange', label: 'Nudge by 1"' },
  nudgeUpFar: { section: 'Move and arrange', label: 'Nudge by 1"' },
  nudgeDownFar: { section: 'Move and arrange', label: 'Nudge by 1"' },
  rotate: { section: 'Move and arrange', label: 'Rotate a quarter turn' },
  toggleLock: { section: 'Move and arrange', label: 'Lock or unlock' },
  bringToFront: { section: 'Move and arrange', label: 'Bring to front' },
  sendToBack: { section: 'Move and arrange', label: 'Send to back' },
  alignLeft: { section: 'Align', label: 'Align left edges' },
  alignCenter: { section: 'Align', label: 'Align centers, side to side' },
  alignRight: { section: 'Align', label: 'Align right edges' },
  alignTop: { section: 'Align', label: 'Align top edges' },
  alignMiddle: { section: 'Align', label: 'Align middles, top to bottom' },
  alignBottom: { section: 'Align', label: 'Align bottom edges' },
  group: { section: 'Groups', label: 'Group' },
  ungroup: { section: 'Groups', label: 'Ungroup' },
  showShortcuts: { section: 'Help', label: 'Show keyboard shortcuts' },
};

/** A chord as it is shown, and as it is read out. */
export interface ChordText {
  /** `⇧⌘Z` on a Mac, `Ctrl+Shift+Z` elsewhere. */
  readonly text: string;
  /** `Shift Command Z`: the same chord in words, for a screen reader. */
  readonly spoken: string;
}

const KEY_NAMES: Record<string, { readonly mac: string; readonly other: string; readonly spoken: string }> = {
  arrowleft: { mac: '←', other: '←', spoken: 'Left arrow' },
  arrowright: { mac: '→', other: '→', spoken: 'Right arrow' },
  arrowup: { mac: '↑', other: '↑', spoken: 'Up arrow' },
  arrowdown: { mac: '↓', other: '↓', spoken: 'Down arrow' },
  delete: { mac: 'Delete', other: 'Delete', spoken: 'Delete' },
  backspace: { mac: '⌫', other: 'Backspace', spoken: 'Backspace' },
  escape: { mac: 'Esc', other: 'Esc', spoken: 'Escape' },
  '?': { mac: '?', other: '?', spoken: 'Question mark' },
  '[': { mac: '[', other: '[', spoken: 'Left bracket' },
  ']': { mac: ']', other: ']', spoken: 'Right bracket' },
};

/** How a binding's chord is written on this platform: Apple's symbols in Apple's order, or names joined with `+`. */
export function formatChord(binding: Pick<Binding, 'key' | 'alt' | 'mod' | 'shift'>, mac: boolean): ChordText {
  const named = KEY_NAMES[binding.key];
  const key = named === undefined ? binding.key.toUpperCase() : mac ? named.mac : named.other;
  const spokenKey = named?.spoken ?? binding.key.toUpperCase();
  const mods: Array<{ on: boolean; mac: string; other: string; spokenMac: string }> = [
    { on: !mac && binding.mod, mac: '', other: 'Ctrl', spokenMac: '' },
    { on: binding.alt, mac: '⌥', other: 'Alt', spokenMac: 'Option' },
    { on: binding.shift, mac: '⇧', other: 'Shift', spokenMac: 'Shift' },
    { on: mac && binding.mod, mac: '⌘', other: '', spokenMac: 'Command' },
  ].filter((m) => m.on);
  return mac
    ? { text: `${mods.map((m) => m.mac).join('')}${key}`, spoken: [...mods.map((m) => m.spokenMac), spokenKey].join(' ') }
    : { text: [...mods.map((m) => m.other), key].join('+'), spoken: [...mods.map((m) => (m.other === 'Ctrl' ? 'Control' : m.other)), spokenKey].join(' ') };
}

/** The chords that run `command` on this platform, in keymap order. */
export function chordsFor(command: Command, mac: boolean, keymap: readonly Binding[] = KEYMAP): ChordText[] {
  const platform = mac ? 'mac' : 'other';
  return keymap.filter((b) => b.command === command && (b.platform === undefined || b.platform === platform)).map((b) => formatChord(b, mac));
}

export interface ShortcutRow {
  readonly label: string;
  readonly chords: readonly ChordText[];
}

/**
 * The shortcuts dialog's contents, worked out from the keymap itself so the two cannot
 * drift: every binding that applies on this platform, under its section, one row per label.
 */
export function shortcutSections(mac: boolean, keymap: readonly Binding[] = KEYMAP): Array<{ section: ShortcutSection; rows: ShortcutRow[] }> {
  const platform = mac ? 'mac' : 'other';
  const sections = SHORTCUT_SECTIONS.map((section) => ({ section, rows: [] as Array<{ label: string; chords: ChordText[] }> }));
  for (const binding of keymap) {
    if (binding.platform !== undefined && binding.platform !== platform) continue;
    const info = COMMAND_INFO[binding.command];
    const rows = sections.find((s) => s.section === info.section)?.rows;
    if (rows === undefined) continue;
    let row = rows.find((r) => r.label === info.label);
    if (row === undefined) {
      row = { label: info.label, chords: [] };
      rows.push(row);
    }
    row.chords.push(formatChord(binding, mac));
  }
  return sections.filter((s) => s.rows.length > 0);
}
