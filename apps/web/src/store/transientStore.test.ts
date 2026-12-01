import { describe, expect, it, vi } from 'vitest';
import { createTransientStore } from './transientStore';

describe('transientStore', () => {
  it('starts with no gesture and holds a fixture move preview', () => {
    const store = createTransientStore();
    expect(store.getState().fixtureMove).toBeNull();
    store.getState().setFixtureMove({ id: 'a', to: { x: 1, y: 2 } });
    expect(store.getState().fixtureMove).toEqual({ id: 'a', to: { x: 1, y: 2 } });
    store.getState().setFixtureMove(null);
    expect(store.getState().fixtureMove).toBeNull();
  });

  it('does not notify when the preview is unchanged', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setFixtureMove(null);
    store.getState().setFixtureMove({ id: 'a', to: { x: 1, y: 2 } });
    store.getState().setFixtureMove({ id: 'a', to: { x: 1, y: 2 } });
    expect(listener).toHaveBeenCalledTimes(1);
    store.getState().setFixtureMove({ id: 'a', to: { x: 3, y: 2 } });
    store.getState().setFixtureMove({ id: 'b', to: { x: 3, y: 2 } });
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
