/**
 * The pointer gesture in flight, if any, so Escape can cancel it. A drag on the canvas and
 * a drag out of the library each register a canceller while the pointer is down; the
 * keyboard's Escape command asks here first, and only clears the selection when there was
 * no gesture to cancel. No DOM and no React.
 */

let cancelActive: (() => void) | null = null;

/** Registers the canceller of the gesture now in flight. Returns the function that unregisters it. */
export function beginGesture(cancel: () => void): () => void {
  cancelActive = cancel;
  return () => {
    if (cancelActive === cancel) cancelActive = null;
  };
}

/** Cancels the gesture in flight. False when there was none. */
export function cancelGesture(): boolean {
  const cancel = cancelActive;
  if (cancel === null) return false;
  cancelActive = null;
  cancel();
  return true;
}

/**
 * True while a pointer gesture is in flight (a press or a drag on the canvas, or a drag out
 * of the library) and has not been cancelled. Keyboard commands that change the document
 * wait for it to end, and so does an auto-arrange result: a gesture works from the wall as
 * it was when the pointer went down.
 */
export function gestureInFlight(): boolean {
  return cancelActive !== null;
}
