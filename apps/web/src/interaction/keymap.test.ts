import { describe, expect, it } from 'vitest';
import { commandForKey, type KeyChord } from './keymap';

const chord = (key: string, mods: Partial<Omit<KeyChord, 'key'>> = {}): KeyChord => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('commandForKey', () => {
  it('maps Cmd+Z and Ctrl+Z to undo', () => {
    expect(commandForKey(chord('z', { metaKey: true }))).toBe('undo');
    expect(commandForKey(chord('z', { ctrlKey: true }))).toBe('undo');
  });

  it('maps Shift+Cmd+Z and Shift+Ctrl+Z to redo (the key arrives upper-case)', () => {
    expect(commandForKey(chord('Z', { metaKey: true, shiftKey: true }))).toBe('redo');
    expect(commandForKey(chord('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo');
  });

  it('maps Ctrl+Y to redo', () => {
    expect(commandForKey(chord('y', { ctrlKey: true }))).toBe('redo');
    expect(commandForKey(chord('y', { metaKey: true }))).toBeNull();
  });

  it('ignores a bare key, other keys and Alt chords', () => {
    expect(commandForKey(chord('z'))).toBeNull();
    expect(commandForKey(chord('z', { shiftKey: true }))).toBeNull();
    expect(commandForKey(chord('a', { metaKey: true }))).toBeNull();
    expect(commandForKey(chord('z', { metaKey: true, altKey: true }))).toBeNull();
  });

  it('maps a bare Delete or Backspace to delete, and leaves chords with them alone', () => {
    expect(commandForKey(chord('Delete'))).toBe('delete');
    expect(commandForKey(chord('Backspace'))).toBe('delete');
    expect(commandForKey(chord('Backspace', { metaKey: true }))).toBeNull();
    expect(commandForKey(chord('Delete', { shiftKey: true }))).toBeNull();
    expect(commandForKey(chord('Backspace', { altKey: true }))).toBeNull();
  });
});
