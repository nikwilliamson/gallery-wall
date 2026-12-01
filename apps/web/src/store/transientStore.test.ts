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

  it('holds an item move preview the same way', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setItemMove({ id: 'frame', to: { x: 10, y: 20 } });
    store.getState().setItemMove({ id: 'frame', to: { x: 10, y: 20 } });
    expect(store.getState().itemMove).toEqual({ id: 'frame', to: { x: 10, y: 20 } });
    expect(store.getState().fixtureMove).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
    store.getState().setItemMove(null);
    expect(store.getState().itemMove).toBeNull();
  });

  it('holds the outline of a library piece being placed', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const ghost = { pieceId: 'frame:16x20', shape: 'rect', rect: { x: 0, y: 0, w: 256, h: 320 } } as const;
    store.getState().setPlacing(null);
    store.getState().setPlacing(ghost);
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect } });
    expect(store.getState().placing).toEqual(ghost);
    expect(listener).toHaveBeenCalledTimes(1);
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect, x: 2 } });
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect, x: 2 }, shape: 'round' });
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect, x: 2, h: 300 }, shape: 'round' });
    store.getState().setPlacing({ ...ghost, pieceId: 'mirror:round', rect: { ...ghost.rect, x: 2, h: 300 }, shape: 'round' });
    store.getState().setPlacing(null);
    expect(listener).toHaveBeenCalledTimes(6);
  });
});
