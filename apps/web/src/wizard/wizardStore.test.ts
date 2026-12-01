import { describe, expect, it } from 'vitest';
import { createWizardStore, stepFrom, WIZARD_STEPS } from './wizardStore';

describe('wizardStore', () => {
  it('starts closed', () => {
    expect(createWizardStore().getState()).toMatchObject({ open: false, step: 'size' });
  });

  it('walks size, trim, features, done and stops at the end', () => {
    const store = createWizardStore();
    store.getState().start();
    const seen = [store.getState().step];
    for (let i = 0; i < WIZARD_STEPS.length; i++) {
      store.getState().next();
      seen.push(store.getState().step);
    }
    expect(seen).toEqual(['size', 'trim', 'features', 'done', 'done']);
    expect(store.getState().open).toBe(true);
  });

  it('goes back and stops at the start', () => {
    const store = createWizardStore();
    store.getState().start();
    store.getState().next();
    store.getState().next();
    store.getState().back();
    expect(store.getState().step).toBe('trim');
    store.getState().back();
    store.getState().back();
    expect(store.getState().step).toBe('size');
  });

  it('closes, and reopens at the first step', () => {
    const store = createWizardStore();
    store.getState().start();
    store.getState().next();
    store.getState().close();
    expect(store.getState().open).toBe(false);
    store.getState().start();
    expect(store.getState()).toMatchObject({ open: true, step: 'size' });
  });

  it('steps by an offset, held at both ends', () => {
    expect(stepFrom('size', 2)).toBe('features');
    expect(stepFrom('trim', -5)).toBe('size');
    expect(stepFrom('features', 9)).toBe('done');
  });
});
