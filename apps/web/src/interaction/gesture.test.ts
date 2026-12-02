import { describe, expect, it, vi } from 'vitest';
import { beginGesture, cancelGesture, gestureInFlight } from './gesture';

describe('gesture registry', () => {
  it('has nothing to cancel until a gesture begins', () => {
    expect(cancelGesture()).toBe(false);
  });

  it('cancels the gesture in flight once', () => {
    const cancel = vi.fn();
    beginGesture(cancel);
    expect(cancelGesture()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancelGesture()).toBe(false);
  });

  it('forgets a gesture that has ended', () => {
    const cancel = vi.fn();
    const end = beginGesture(cancel);
    end();
    expect(cancelGesture()).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('an old gesture ending late does not unregister the one that replaced it', () => {
    const first = vi.fn();
    const second = vi.fn();
    const endFirst = beginGesture(first);
    beginGesture(second);
    endFirst();
    expect(cancelGesture()).toBe(true);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('says whether a gesture is in flight: from its start until it ends or is cancelled', () => {
    expect(gestureInFlight()).toBe(false);
    const end = beginGesture(() => {});
    expect(gestureInFlight()).toBe(true);
    end();
    expect(gestureInFlight()).toBe(false);
    beginGesture(() => {});
    expect(gestureInFlight()).toBe(true);
    cancelGesture();
    expect(gestureInFlight()).toBe(false);
  });
});
