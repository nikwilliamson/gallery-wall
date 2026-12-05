import { describe, expect, it } from 'vitest';
import { canEditFixtures } from '../interaction/selection';
import { createWallEditStore, stepAccess } from './wallEditStore';

describe.skip('wallEditStore', () => {
  it('starts in planning, with the wall closed', () => {
    expect(createWallEditStore().getState()).toMatchObject({ mode: 'planning', open: false, step: 'room', startingPoint: 'example' });
  });

  it('Edit wall opens the wall and Done closes it', () => {
    const store = createWallEditStore();
    store.getState().openEdit('features');
    expect(store.getState()).toMatchObject({ mode: 'edit', open: true });
    store.getState().close();
    expect(store.getState()).toMatchObject({ mode: 'planning', open: false });
  });

  it('onboarding starts on the room step, goes on to the frames and back', () => {
    const store = createWallEditStore();
    store.getState().startOnboarding();
    expect(store.getState()).toMatchObject({ mode: 'onboarding', step: 'room', open: true });
    store.getState().showStep('pieces');
    expect(store.getState()).toMatchObject({ mode: 'onboarding', step: 'frames', open: false });
    store.getState().showStep('basics');
    expect(store.getState()).toMatchObject({ mode: 'onboarding', step: 'room', open: true });
  });

  it('has no steps outside onboarding', () => {
    const store = createWallEditStore();
    store.getState().showStep('pieces');
    expect(store.getState()).toMatchObject({ mode: 'planning', step: 'room' });
    store.getState().openEdit('features');
    store.getState().showStep('pieces');
    expect(store.getState()).toMatchObject({ mode: 'edit', step: 'room', open: true });
  });

  it('Edit wall asked for during onboarding leaves onboarding for it', () => {
    const store = createWallEditStore();
    store.getState().startOnboarding();
    store.getState().showStep('pieces');
    store.getState().openEdit('features');
    expect(store.getState()).toMatchObject({ mode: 'edit', step: 'room', open: true });
  });

  it('open is the state the fixture lock reads: Edit wall and the room step, never the frames step or planning', () => {
    const store = createWallEditStore();
    expect(canEditFixtures(store.getState())).toBe(false);
    store.getState().openEdit('features');
    expect(canEditFixtures(store.getState())).toBe(true);
    store.getState().startOnboarding();
    expect(canEditFixtures(store.getState())).toBe(true);
    store.getState().showStep('pieces');
    expect(canEditFixtures(store.getState())).toBe(false);
    store.getState().close();
    expect(canEditFixtures(store.getState())).toBe(false);
    expect(stepAccess('planning', 'basics').open).toBe(false);
    expect(stepAccess('edit', 'pieces').open).toBe(true);
  });
});
