import { describe, expect, it } from 'vitest';
import {
  ALIGN_COMMAND_EDGES,
  chordsFor,
  COMMAND_INFO,
  commandForKey,
  formatChord,
  isAlign,
  isNudge,
  KEYMAP,
  NUDGE_DELTAS,
  SHORTCUT_SECTIONS,
  shortcutSections,
  type Binding,
  type Command,
  type KeyChord,
  type KeyContext,
} from './keymap';

const chord = (key: string, mods: Partial<Omit<KeyChord, 'key'>> = {}): KeyChord => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

const mac: KeyContext = { mac: true, inTextField: false, hasDraft: false };
const pc: KeyContext = { mac: false, inTextField: false, hasDraft: false };
const inField = (context: KeyContext, hasDraft = false): KeyContext => ({ ...context, inTextField: true, hasDraft });

const cmd = { metaKey: true };
const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };

describe('Escape with a modifier held (G3)', () => {
  it('is still Escape: a drag is cancelled while its own modifiers are down', () => {
    const base = { key: 'Escape', code: 'Escape', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
    for (const mac of [true, false]) {
      const context = { mac, inTextField: false, hasDraft: false };
      // Alt: a copy drag, or a resize about the centre. Shift: a resize with the ratio released. Cmd/Ctrl: snapping off.
      for (const held of [{ altKey: true }, { shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true, shiftKey: true }]) {
        expect(commandForKey({ ...base, ...held }, context), JSON.stringify(held)).toBe('escape');
      }
      // In a text field it is the field's, as before.
      expect(commandForKey({ ...base, altKey: true }, { ...context, inTextField: true })).toBeNull();
    }
  });

  it('no other key gains a meaning from it: a modifier still has to match exactly', () => {
    const context = { mac: false, inTextField: false, hasDraft: false };
    const chord = { key: 'Delete', metaKey: false, ctrlKey: false, shiftKey: false, altKey: true };
    expect(commandForKey(chord, context)).toBeNull();
    expect(commandForKey({ ...chord, key: 'r' }, context)).toBeNull();
    // The other platform's command key never stands in.
    expect(commandForKey({ key: 'a', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, context)).toBeNull();
    expect(commandForKey({ key: 'a', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }, { ...context, mac: true })).toBeNull();
  });
});

describe('keymap: chord to command', () => {
  // Each row: key, modifiers as held on a Mac, the command.
  const table: Array<[string, Partial<Omit<KeyChord, 'key'>>, Command]> = [
    ['z', cmd, 'undo'],
    ['Z', { ...cmd, ...shift }, 'redo'],
    ['Delete', {}, 'delete'],
    ['Backspace', {}, 'delete'],
    ['Escape', {}, 'escape'],
    ['a', cmd, 'selectAll'],
    ['d', cmd, 'duplicate'],
    ['g', cmd, 'group'],
    ['G', { ...cmd, ...shift }, 'ungroup'],
    ['r', {}, 'rotate'],
    ['L', { altKey: true, ...shift }, 'alignLeft'],
    ['C', { altKey: true, ...shift }, 'alignCenter'],
    ['R', { altKey: true, ...shift }, 'alignRight'],
    ['T', { altKey: true, ...shift }, 'alignTop'],
    ['M', { altKey: true, ...shift }, 'alignMiddle'],
    ['B', { altKey: true, ...shift }, 'alignBottom'],
    ['l', cmd, 'toggleLock'],
    [']', {}, 'bringToFront'],
    ['[', {}, 'sendToBack'],
    ['ArrowLeft', {}, 'nudgeLeft'],
    ['ArrowRight', {}, 'nudgeRight'],
    ['ArrowUp', {}, 'nudgeUp'],
    ['ArrowDown', {}, 'nudgeDown'],
    ['ArrowLeft', shift, 'nudgeLeftFar'],
    ['ArrowRight', shift, 'nudgeRightFar'],
    ['ArrowUp', shift, 'nudgeUpFar'],
    ['ArrowDown', shift, 'nudgeDownFar'],
    ['?', shift, 'showShortcuts'],
  ];

  it.each(table)('%s %o is %s on a Mac', (key, mods, command) => {
    expect(commandForKey(chord(key, mods), mac)).toBe(command);
  });

  it.each(table)('%s %o with Ctrl for Cmd is %s elsewhere', (key, mods, command) => {
    const { metaKey, ...rest } = mods;
    expect(commandForKey(chord(key, metaKey === true ? { ...rest, ctrlKey: true } : rest), pc)).toBe(command);
  });

  it('covers every binding in the table, and every command has a binding', () => {
    const bound = new Set(KEYMAP.map((b) => b.command));
    expect(new Set(table.map(([, , command]) => command))).toEqual(bound);
    // Ctrl+Y is the one binding that is not in the shared rows.
    expect(KEYMAP).toHaveLength(table.length + 1);
  });

  it('matches letters whatever their case (Shift and Caps Lock change `key`)', () => {
    expect(commandForKey(chord('A', cmd), mac)).toBe('selectAll');
    expect(commandForKey(chord('D', ctrl), pc)).toBe('duplicate');
  });

  it('reads an Alt chord off the physical key, since Option changes the character a Mac reports', () => {
    const optionShift = { altKey: true, ...shift };
    // Option+Shift+L types Ò on a Mac; the key is still KeyL.
    expect(commandForKey({ ...chord('Ò', optionShift), code: 'KeyL' }, mac)).toBe('alignLeft');
    expect(commandForKey({ ...chord('Â', optionShift), code: 'KeyM' }, mac)).toBe('alignMiddle');
    expect(commandForKey({ ...chord('L', optionShift), code: 'KeyL' }, pc)).toBe('alignLeft');
    // Without Alt the character is what counts, whatever the physical key.
    expect(commandForKey({ ...chord('a', cmd), code: 'KeyQ' }, mac)).toBe('selectAll');
    // A code that is not a letter key falls back to the character.
    expect(commandForKey({ ...chord('ArrowLeft', { altKey: true }), code: 'ArrowLeft' }, pc)).toBeNull();
    // Alt alone, or with the command key too, is not an align.
    expect(commandForKey({ ...chord('l', { altKey: true }), code: 'KeyL' }, pc)).toBeNull();
    expect(commandForKey({ ...chord('L', { ...optionShift, ...cmd }), code: 'KeyL' }, mac)).toBeNull();
    expect(commandForKey(chord('L', shift), mac)).toBeNull();
    expect(isAlign('alignTop')).toBe(true);
    expect(isAlign('rotate')).toBe(false);
    expect(Object.values(ALIGN_COMMAND_EDGES)).toEqual(['left', 'center-x', 'right', 'top', 'center-y', 'bottom']);
  });

  it('ignores a bare letter, an unbound key and an unbound chord with Alt', () => {
    expect(commandForKey(chord('z'), mac)).toBeNull();
    expect(commandForKey(chord('a'), pc)).toBeNull();
    expect(commandForKey(chord('z', shift), mac)).toBeNull();
    expect(commandForKey(chord('q', cmd), mac)).toBeNull();
    expect(commandForKey(chord('z', { ...cmd, altKey: true }), mac)).toBeNull();
    expect(commandForKey(chord('ArrowLeft', { altKey: true }), pc)).toBeNull();
    expect(commandForKey(chord('Backspace', { altKey: true }), mac)).toBeNull();
  });

  it('needs the modifiers to match exactly', () => {
    expect(commandForKey(chord('Delete', shift), mac)).toBeNull();
    expect(commandForKey(chord('Backspace', cmd), mac)).toBeNull();
    expect(commandForKey(chord('a', { ...cmd, ...shift }), mac)).toBeNull();
    expect(commandForKey(chord('ArrowLeft', cmd), mac)).toBeNull();
    expect(commandForKey(chord(']', ctrl), pc)).toBeNull();
  });
});

describe('keymap: Mac and non-Mac modifiers', () => {
  it('uses Cmd on a Mac and Ctrl elsewhere, and never the other one', () => {
    expect(commandForKey(chord('a', cmd), mac)).toBe('selectAll');
    expect(commandForKey(chord('a', ctrl), mac)).toBeNull();
    expect(commandForKey(chord('a', ctrl), pc)).toBe('selectAll');
    expect(commandForKey(chord('a', cmd), pc)).toBeNull();
    expect(commandForKey(chord('z', ctrl), mac)).toBeNull();
    expect(commandForKey(chord('z', cmd), pc)).toBeNull();
  });

  it('does not take both held together', () => {
    expect(commandForKey(chord('d', { ...cmd, ...ctrl }), mac)).toBeNull();
    expect(commandForKey(chord('d', { ...cmd, ...ctrl }), pc)).toBeNull();
    // Nor a plain key with the other platform's modifier down.
    expect(commandForKey(chord('Delete', ctrl), mac)).toBeNull();
    expect(commandForKey(chord('ArrowUp', cmd), pc)).toBeNull();
  });

  it('Ctrl+Y redoes off the Mac only', () => {
    expect(commandForKey(chord('y', ctrl), pc)).toBe('redo');
    expect(commandForKey(chord('y', cmd), mac)).toBeNull();
    expect(commandForKey(chord('y', ctrl), mac)).toBeNull();
    expect(commandForKey(chord('y', { ...ctrl, ...shift }), pc)).toBeNull();
  });
});

describe('keymap: text fields', () => {
  it('leaves every editing and navigation key to the field', () => {
    for (const context of [inField(mac), inField(pc)]) {
      const mod = context.mac ? cmd : ctrl;
      expect(commandForKey(chord('Backspace'), context)).toBeNull();
      expect(commandForKey(chord('Delete'), context)).toBeNull();
      expect(commandForKey(chord('Escape'), context)).toBeNull();
      expect(commandForKey(chord('ArrowLeft'), context)).toBeNull();
      expect(commandForKey(chord('ArrowUp', shift), context)).toBeNull();
      expect(commandForKey(chord('a', mod), context)).toBeNull();
      expect(commandForKey(chord('d', mod), context)).toBeNull();
      expect(commandForKey(chord('l', mod), context)).toBeNull();
      expect(commandForKey(chord('['), context)).toBeNull();
      expect(commandForKey(chord(']'), context)).toBeNull();
    }
  });

  it('undo and redo are still the doc\'s from a field with nothing typed in it', () => {
    expect(commandForKey(chord('z', cmd), inField(mac))).toBe('undo');
    expect(commandForKey(chord('z', { ...ctrl, ...shift }), inField(pc))).toBe('redo');
    expect(commandForKey(chord('y', ctrl), inField(pc))).toBe('redo');
  });

  it('mid-edit, undo and redo belong to the text box', () => {
    expect(commandForKey(chord('z', cmd), inField(mac, true))).toBeNull();
    expect(commandForKey(chord('z', { ...cmd, ...shift }), inField(mac, true))).toBeNull();
    expect(commandForKey(chord('y', ctrl), inField(pc, true))).toBeNull();
  });

  it('a draft flag without a text field changes nothing', () => {
    expect(commandForKey(chord('z', cmd), { mac: true, inTextField: false, hasDraft: true })).toBe('undo');
  });
});

describe('nudge distances', () => {
  it('an arrow is 1/8" (2 units) and Shift+arrow 1" (16 units), +y up', () => {
    expect(NUDGE_DELTAS).toEqual({
      nudgeLeft: { x: -2, y: 0 },
      nudgeRight: { x: 2, y: 0 },
      nudgeUp: { x: 0, y: 2 },
      nudgeDown: { x: 0, y: -2 },
      nudgeLeftFar: { x: -16, y: 0 },
      nudgeRightFar: { x: 16, y: 0 },
      nudgeUpFar: { x: 0, y: 16 },
      nudgeDownFar: { x: 0, y: -16 },
    });
  });

  it('tells nudges from other commands', () => {
    expect(isNudge('nudgeUpFar')).toBe(true);
    expect(isNudge('undo')).toBe(false);
    expect(isNudge('delete')).toBe(false);
  });
});

describe('keymap: the shortcuts key', () => {
  it('is ? with or without Shift, since keyboards differ on where ? is', () => {
    expect(commandForKey(chord('?', shift), mac)).toBe('showShortcuts');
    expect(commandForKey(chord('?'), pc)).toBe('showShortcuts');
    expect(commandForKey(chord('?', { ...shift, ...cmd }), mac)).toBeNull();
    expect(commandForKey(chord('?', { ...shift, altKey: true }), pc)).toBeNull();
  });

  it('is a character like any other in a text field', () => {
    expect(commandForKey(chord('?', shift), inField(mac))).toBeNull();
  });
});

describe('keymap: a control that uses the arrow keys itself', () => {
  const onRadio = (context: KeyContext): KeyContext => ({ ...context, arrowsTaken: true });

  it('keeps every arrow chord, and nothing else', () => {
    for (const context of [onRadio(mac), onRadio(pc)]) {
      const mod = context.mac ? cmd : ctrl;
      expect(commandForKey(chord('ArrowLeft'), context)).toBeNull();
      expect(commandForKey(chord('ArrowDown'), context)).toBeNull();
      expect(commandForKey(chord('ArrowUp', shift), context)).toBeNull();
      expect(commandForKey(chord('Delete'), context)).toBe('delete');
      expect(commandForKey(chord('d', mod), context)).toBe('duplicate');
      expect(commandForKey(chord('r'), context)).toBe('rotate');
      expect(commandForKey(chord('Escape'), context)).toBe('escape');
    }
  });
});

describe('shortcuts as text', () => {
  const b = (key: string, mods: Partial<Pick<Binding, 'alt' | 'mod' | 'shift'>> = {}): Pick<Binding, 'key' | 'alt' | 'mod' | 'shift'> => ({ key, alt: false, mod: false, shift: false, ...mods });

  it('writes a chord with Apple symbols on a Mac, in Apple order', () => {
    expect(formatChord(b('z', { mod: true }), true)).toEqual({ text: '⌘Z', spoken: 'Command Z' });
    expect(formatChord(b('z', { mod: true, shift: true }), true)).toEqual({ text: '⇧⌘Z', spoken: 'Shift Command Z' });
    expect(formatChord(b('l', { alt: true, shift: true }), true)).toEqual({ text: '⌥⇧L', spoken: 'Option Shift L' });
    expect(formatChord(b('backspace'), true)).toEqual({ text: '⌫', spoken: 'Backspace' });
    expect(formatChord(b('arrowleft', { shift: true }), true)).toEqual({ text: '⇧←', spoken: 'Shift Left arrow' });
  });

  it('writes a chord with names and plus signs elsewhere', () => {
    expect(formatChord(b('z', { mod: true }), false)).toEqual({ text: 'Ctrl+Z', spoken: 'Control Z' });
    expect(formatChord(b('z', { mod: true, shift: true }), false)).toEqual({ text: 'Ctrl+Shift+Z', spoken: 'Control Shift Z' });
    expect(formatChord(b('l', { alt: true, shift: true }), false)).toEqual({ text: 'Alt+Shift+L', spoken: 'Alt Shift L' });
    expect(formatChord(b('backspace'), false).text).toBe('Backspace');
    expect(formatChord(b('escape'), false)).toEqual({ text: 'Esc', spoken: 'Escape' });
    expect(formatChord(b(']'), false)).toEqual({ text: ']', spoken: 'Right bracket' });
    expect(formatChord(b('?'), false)).toEqual({ text: '?', spoken: 'Question mark' });
  });

  it('lists the chords of a command for the platform', () => {
    expect(chordsFor('undo', true).map((c) => c.text)).toEqual(['⌘Z']);
    expect(chordsFor('redo', true).map((c) => c.text)).toEqual(['⇧⌘Z']);
    // Ctrl+Y is not a Mac shortcut.
    expect(chordsFor('redo', false).map((c) => c.text)).toEqual(['Ctrl+Shift+Z', 'Ctrl+Y']);
    expect(chordsFor('delete', false).map((c) => c.text)).toEqual(['Delete', 'Backspace']);
  });

  it.each([
    ['a Mac', true],
    ['other platforms', false],
  ])('the dialog shows every binding that applies on %s, exactly once', (_name, isMac) => {
    const sections = shortcutSections(isMac);
    const platform = isMac ? 'mac' : 'other';
    const applies = KEYMAP.filter((binding) => binding.platform === undefined || binding.platform === platform);
    const shown = sections.flatMap((s) => s.rows.flatMap((r) => r.chords.map((c) => c.text)));
    expect(shown).toHaveLength(applies.length);
    expect([...shown].sort()).toEqual(applies.map((binding) => formatChord(binding, isMac).text).sort());
    // No two bindings are written the same way, or the dialog would show a chord twice.
    expect(new Set(shown).size).toBe(shown.length);
    expect(sections.map((s) => s.section)).toEqual([...SHORTCUT_SECTIONS]);
  });

  it('puts the four arrows on one row, and each row under its command\'s section', () => {
    const sections = shortcutSections(true);
    const move = sections.find((s) => s.section === 'Move and arrange');
    expect(move?.rows.find((r) => r.label === 'Nudge by 1/8"')?.chords.map((c) => c.text)).toEqual(['←', '→', '↑', '↓']);
    expect(move?.rows.find((r) => r.label === 'Nudge by 1"')?.chords.map((c) => c.text)).toEqual(['⇧←', '⇧→', '⇧↑', '⇧↓']);
    for (const { section, rows } of sections) {
      for (const row of rows) {
        const commands = Object.entries(COMMAND_INFO).filter(([, info]) => info.label === row.label);
        expect(commands.length).toBeGreaterThan(0);
        for (const [, info] of commands) expect(info.section).toBe(section);
      }
    }
  });

  it('follows the table it is given: a new binding shows up with no other change', () => {
    const extra: Binding = { key: 'k', alt: false, mod: true, shift: false, command: 'toggleLock', inTextField: 'never' };
    const rows = shortcutSections(false, [...KEYMAP, extra]).flatMap((s) => s.rows);
    expect(rows.find((r) => r.label === 'Lock or unlock')?.chords.map((c) => c.text)).toEqual(['Ctrl+L', 'Ctrl+K']);
  });

  it('names every command', () => {
    for (const binding of KEYMAP) expect(COMMAND_INFO[binding.command].label).not.toBe('');
  });
});
