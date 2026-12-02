import { describe, expect, it } from 'vitest';
import { addCustomRow, EMPTY_PICKER, setQuantity } from '../doc/framePicker';
import { inches } from '@salon/geometry';
import { canEditFixtures } from '../interaction/selection';
import { createWallEditStore, isWallOpen } from './wallEditStore';

describe('wallEditStore', () => {
  it('starts in planning, with the wall closed', () => {
    expect(createWallEditStore().getState()).toMatchObject({ mode: 'planning', open: false, step: 'room', startingPoint: 'example', arrange: true });
  });

  it('Edit wall opens the wall and Done closes it', () => {
    const store = createWallEditStore();
    store.getState().openEdit();
    expect(store.getState()).toMatchObject({ mode: 'edit', open: true });
    store.getState().close();
    expect(store.getState()).toMatchObject({ mode: 'planning', open: false });
  });

  it('onboarding starts on the room step, goes on to the frames and back', () => {
    const store = createWallEditStore();
    store.getState().startOnboarding();
    expect(store.getState()).toMatchObject({ mode: 'onboarding', step: 'room', open: true });
    store.getState().showStep('frames');
    expect(store.getState()).toMatchObject({ mode: 'onboarding', step: 'frames', open: false });
    store.getState().showStep('room');
    expect(store.getState()).toMatchObject({ mode: 'onboarding', step: 'room', open: true });
  });

  it('has no steps outside onboarding', () => {
    const store = createWallEditStore();
    store.getState().showStep('frames');
    expect(store.getState()).toMatchObject({ mode: 'planning', step: 'room' });
    store.getState().openEdit();
    store.getState().showStep('frames');
    expect(store.getState()).toMatchObject({ mode: 'edit', step: 'room', open: true });
  });

  it('keeps the picker, the starting point and the arrange choice across the two steps, and drops them on the way out', () => {
    const store = createWallEditStore();
    store.getState().startOnboarding();
    const picker = addCustomRow(setQuantity(EMPTY_PICKER, 'frame:8x10', 3), inches(13), inches(19));
    store.getState().setPicker(picker);
    store.getState().setArrange(false);
    store.getState().setStartingPoint('blank');
    store.getState().showStep('frames');
    store.getState().showStep('room');
    expect(store.getState()).toMatchObject({ picker, arrange: false, startingPoint: 'blank' });
    store.getState().close();
    expect(store.getState()).toMatchObject({ picker: EMPTY_PICKER, arrange: true, startingPoint: 'example' });
    // A second new wall in the same visit starts clean.
    store.getState().setPicker(picker);
    store.getState().startOnboarding();
    expect(store.getState().picker).toBe(EMPTY_PICKER);
  });

  it('Edit wall asked for during onboarding leaves onboarding for it', () => {
    const store = createWallEditStore();
    store.getState().startOnboarding();
    store.getState().showStep('frames');
    store.getState().openEdit();
    expect(store.getState()).toMatchObject({ mode: 'edit', step: 'room', open: true });
  });

  it('open is the state the fixture lock reads: Edit wall and the room step, never the frames step or planning', () => {
    const store = createWallEditStore();
    expect(canEditFixtures(store.getState())).toBe(false);
    store.getState().openEdit();
    expect(canEditFixtures(store.getState())).toBe(true);
    store.getState().startOnboarding();
    expect(canEditFixtures(store.getState())).toBe(true);
    store.getState().showStep('frames');
    expect(canEditFixtures(store.getState())).toBe(false);
    store.getState().close();
    expect(canEditFixtures(store.getState())).toBe(false);
    expect(isWallOpen('planning', 'room')).toBe(false);
    expect(isWallOpen('edit', 'frames')).toBe(true);
  });
});
