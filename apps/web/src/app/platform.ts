/** Cmd is the command key on Apple platforms, Ctrl everywhere else. */
export function isApplePlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
}

/** `localStorage`, or null where the browser refuses it (private modes, blocked storage). */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
