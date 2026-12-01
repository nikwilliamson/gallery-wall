import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSampleDoc } from '../doc/testing';
import type { WallDoc } from '../doc/types';
import { createDocStore, type DocStore } from '../store/docStore';
import { AUTOSAVE_DELAY_MS, startAutosave } from './autosave';
import { createMemoryRepository } from './memoryRepository';
import type { DocRepository } from './repository';

function rename(store: DocStore, name: string): void {
  store.getState().commit('Rename wall', (draft) => {
    draft.name = name;
  });
}

/** A memory repository that records each saved doc and can be told to fail. */
function recordingRepo(): { repo: DocRepository; saved: WallDoc[]; failNext: (n: number) => void } {
  const inner = createMemoryRepository();
  const saved: WallDoc[] = [];
  let failures = 0;
  const repo: DocRepository = {
    ...inner,
    async save(doc) {
      if (failures > 0) {
        failures--;
        throw new Error('disk full');
      }
      saved.push(doc);
      await inner.save(doc);
    },
  };
  return { repo, saved, failNext: (n) => (failures = n) };
}

describe('startAutosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves once, with the latest doc, after a burst of commits', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved } = recordingRepo();
    const { stop } = startAutosave(store, repo);

    rename(store, 'A');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 100);
    rename(store, 'B');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 100);
    rename(store, 'C');
    // Each commit restarts the wait, so nothing has been saved yet.
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(saved).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toBe(store.getState().doc);
    expect((await repo.load(store.getState().doc.id))?.name).toBe('C');

    // Quiet store, no further saves.
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 4);
    expect(saved).toHaveLength(1);
    await stop();
    expect(saved).toHaveLength(1);
  });

  it('does not save before anything changes, or for a no-op commit', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved } = recordingRepo();
    const { stop } = startAutosave(store, repo);

    store.getState().commit('Nothing', () => {});
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(saved).toHaveLength(0);
    await stop();
    expect(saved).toHaveLength(0);
  });

  it('saves after undo, redo and replaceDoc too', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved } = recordingRepo();
    const { stop } = startAutosave(store, repo, { delayMs: 50 });

    rename(store, 'A');
    await vi.advanceTimersByTimeAsync(50);
    store.getState().undo();
    await vi.advanceTimersByTimeAsync(50);
    store.getState().redo();
    await vi.advanceTimersByTimeAsync(50);
    store.getState().replaceDoc({ ...createSampleDoc(), name: 'Imported' });
    await vi.advanceTimersByTimeAsync(50);

    expect(saved.map((d) => d.name)).toEqual(['A', 'Sample wall', 'A', 'Imported']);
    await stop();
  });

  it('stop flushes a pending save and then stops listening', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved } = recordingRepo();
    const { stop } = startAutosave(store, repo);

    rename(store, 'Unsaved');
    expect(saved).toHaveLength(0);
    await stop();
    expect(saved.map((d) => d.name)).toEqual(['Unsaved']);

    rename(store, 'After stop');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(saved).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a failed save and keeps saving later commits', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved, failNext } = recordingRepo();
    const errors: unknown[] = [];
    const { stop } = startAutosave(store, repo, { onError: (e) => errors.push(e) });

    failNext(1);
    rename(store, 'Lost');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(saved).toHaveLength(0);
    expect(errors).toEqual([new Error('disk full')]);

    rename(store, 'Kept');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(saved.map((d) => d.name)).toEqual(['Kept']);
    expect(errors).toHaveLength(1);
    await stop();
  });

  it('reports a failure during the final flush', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, failNext } = recordingRepo();
    const onError = vi.fn();
    const { stop } = startAutosave(store, repo, { onError });

    failNext(1);
    rename(store, 'Lost');
    await expect(stop()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('never lets an older save land after a newer one', async () => {
    const store = createDocStore(createSampleDoc());
    const order: string[] = [];
    const release: Array<() => void> = [];
    const repo: DocRepository = {
      ...createMemoryRepository(),
      save: (doc) =>
        new Promise<void>((resolve) => {
          release.push(() => {
            order.push(doc.name);
            resolve();
          });
        }),
    };
    const { stop } = startAutosave(store, repo, { delayMs: 10 });

    rename(store, 'First');
    await vi.advanceTimersByTimeAsync(10);
    rename(store, 'Second');
    await vi.advanceTimersByTimeAsync(10);
    // The first save is still in flight; the second has not started.
    expect(release).toHaveLength(1);

    release[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(release).toHaveLength(2);
    release[1]?.();
    await stop();
    expect(order).toEqual(['First', 'Second']);
  });

  it('accepts an injected scheduler', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved } = recordingRepo();
    const pending: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
    const { stop } = startAutosave(store, repo, {
      delayMs: 250,
      schedule: (fn, ms) => {
        const entry = { fn, ms, cancelled: false };
        pending.push(entry);
        return () => {
          entry.cancelled = true;
        };
      },
    });

    rename(store, 'A');
    rename(store, 'B');
    expect(pending.map((p) => [p.ms, p.cancelled])).toEqual([
      [250, true],
      [250, false],
    ]);
    pending[1]?.fn();
    await stop();
    expect(saved.map((d) => d.name)).toEqual(['B']);
  });

  it('flush saves a waiting change at once and autosave carries on', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, saved } = recordingRepo();
    const autosave = startAutosave(store, repo);

    rename(store, 'Flushed');
    await autosave.flush();
    expect(saved.map((d) => d.name)).toEqual(['Flushed']);
    // The debounce it pre-empted is gone, so the same change is not saved twice.
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(saved).toHaveLength(1);

    rename(store, 'Later');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(saved.map((d) => d.name)).toEqual(['Flushed', 'Later']);
    await autosave.stop();
  });

  it('flush with nothing waiting saves nothing, and waits for a save already in flight', async () => {
    const store = createDocStore(createSampleDoc());
    const order: string[] = [];
    let release: (() => void) | null = null;
    const repo: DocRepository = {
      ...createMemoryRepository(),
      save: (doc) =>
        new Promise<void>((resolve) => {
          release = () => {
            order.push(`saved ${doc.name}`);
            resolve();
          };
        }),
    };
    const autosave = startAutosave(store, repo, { delayMs: 10 });

    await autosave.flush();
    expect(release).toBeNull();

    rename(store, 'Slow');
    await vi.advanceTimersByTimeAsync(10);
    const flushed = autosave.flush().then(() => order.push('flushed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual([]);
    (release as (() => void) | null)?.();
    await flushed;
    expect(order).toEqual(['saved Slow', 'flushed']);
    await autosave.stop();
  });

  it('calls onSaved with each doc written, and not for a failed save', async () => {
    const store = createDocStore(createSampleDoc());
    const { repo, failNext } = recordingRepo();
    const savedNames: string[] = [];
    const onError = vi.fn();
    const autosave = startAutosave(store, repo, { onSaved: (doc) => savedNames.push(doc.name), onError });

    rename(store, 'One');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(savedNames).toEqual(['One']);

    failNext(1);
    rename(store, 'Lost');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(savedNames).toEqual(['One']);
    expect(onError).toHaveBeenCalledTimes(1);

    rename(store, 'Two');
    await autosave.flush();
    rename(store, 'Three');
    await autosave.stop();
    expect(savedNames).toEqual(['One', 'Two', 'Three']);
  });
});
