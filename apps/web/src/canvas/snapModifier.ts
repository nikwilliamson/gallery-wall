/**
 * The key that switches snapping off while it is held during a drag: Cmd on Apple
 * platforms, Ctrl everywhere else.
 */
const applePlatform = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/** True when the event says the no-snap key is down. */
export function snapHeldOff(e: { readonly metaKey: boolean; readonly ctrlKey: boolean }): boolean {
  return applePlatform() ? e.metaKey : e.ctrlKey;
}

/**
 * Reports the no-snap key going down or up, so a drag can change live without the pointer
 * moving. Returns the function that stops listening.
 */
export function watchSnapModifier(onChange: (off: boolean) => void): () => void {
  const listen = (e: KeyboardEvent): void => onChange(snapHeldOff(e));
  window.addEventListener('keydown', listen);
  window.addEventListener('keyup', listen);
  return () => {
    window.removeEventListener('keydown', listen);
    window.removeEventListener('keyup', listen);
  };
}

/** The keys a gesture reads while it is in flight. */
export interface HeldKeys {
  /** Cmd/Ctrl: snapping is off. */
  readonly snapOff: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

export function heldKeys(e: { readonly metaKey: boolean; readonly ctrlKey: boolean; readonly shiftKey: boolean; readonly altKey: boolean }): HeldKeys {
  return { snapOff: snapHeldOff(e), shift: e.shiftKey, alt: e.altKey };
}

/**
 * Reports a modifier key going down or up, so a drag can change live without the pointer
 * moving: Cmd/Ctrl for snapping, Shift and Alt for a resize. Returns the function that
 * stops listening.
 */
export function watchHeldKeys(onChange: (keys: HeldKeys) => void): () => void {
  const listen = (e: KeyboardEvent): void => onChange(heldKeys(e));
  window.addEventListener('keydown', listen);
  window.addEventListener('keyup', listen);
  return () => {
    window.removeEventListener('keydown', listen);
    window.removeEventListener('keyup', listen);
  };
}
