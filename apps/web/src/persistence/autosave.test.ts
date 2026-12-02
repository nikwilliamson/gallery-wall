import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSampleDoc } from '../doc/testing';
import type { WallDoc } from '../doc/types';
import { createDocStore, type DocStore } from '../store/docStore';
import { AUTOSAVE_DELAY_MS, startAutosave } from './autosave';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import type { DocId } from '../doc/types';
import { createMemoryRepository } from './memoryRepository';
import { createPendingStore, pendingKey, type PendingStorage } from './pending';
import { StaleDocError, type DocRepository } from './repository';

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

const wallId = (raw: string): DocId => newDocId(() => raw);
const wall = (id: string, name: string): WallDoc => createEmptyDoc({ id: wallId(id), name, now: '2026-12-01T10:00:00.000Z' });

describe('autosave and switching walls (m7)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves an edit to the wall it was made on, even though another wall is in the store by save time', async () => {
    const a = wall('a', 'Wall A');
    const b = wall('b', 'Wall B');
    const repo = createMemoryRepository([a, b]);
    const store = createDocStore(structuredClone(a));
    const autosave = startAutosave(store, repo);

    rename(store, 'Wall A, edited');
    // Before the debounce is up, wall B is opened.
    const loadedB = await repo.load(b.id);
    if (loadedB === null) throw new Error('not saved');
    autosave.adopt(loadedB);
    store.getState().replaceDoc(loadedB);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    await autosave.flush();

    expect((await repo.load(a.id))?.name).toBe('Wall A, edited');
    // Wall B was only opened: it is exactly as it was, not even re-saved.
    expect(await repo.load(b.id)).toEqual(b);
    expect(repo.revOf(b.id)).toBe(1);
    await autosave.stop();
  });

  it('keeps each wall’s edit apart when both are edited inside one debounce', async () => {
    const a = wall('a', 'Wall A');
    const b = wall('b', 'Wall B');
    const repo = createMemoryRepository([a, b]);
    const store = createDocStore(structuredClone(a));
    const autosave = startAutosave(store, repo);

    rename(store, 'Wall A, edited');
    const loadedB = structuredClone(b);
    autosave.adopt(loadedB);
    store.getState().replaceDoc(loadedB);
    rename(store, 'Wall B, edited');
    await autosave.flush();

    expect((await repo.load(a.id))?.name).toBe('Wall A, edited');
    expect((await repo.load(b.id))?.name).toBe('Wall B, edited');
    await autosave.stop();
  });

  it('a save already queued writes the doc it was queued with, not what the store holds when it runs', async () => {
    const a = wall('a', 'Wall A');
    const b = wall('b', 'Wall B');
    const inner = createMemoryRepository([a, b]);
    const writes: Array<[string, string]> = [];
    const gates: Array<() => void> = [];
    const repo: DocRepository = {
      ...inner,
      async save(doc, options) {
        await new Promise<void>((open) => gates.push(open));
        writes.push([doc.id, doc.name]);
        await inner.save(doc, options);
      },
    };
    const store = createDocStore(structuredClone(a));
    const autosave = startAutosave(store, repo, { delayMs: 10 });

    rename(store, 'A1');
    await vi.advanceTimersByTimeAsync(10);
    // A1's save is in flight. A second edit to A is queued behind it...
    rename(store, 'A2');
    await vi.advanceTimersByTimeAsync(10);
    // ...and then wall B is opened and edited before either has been written.
    const loadedB = structuredClone(b);
    autosave.adopt(loadedB);
    store.getState().replaceDoc(loadedB);
    rename(store, 'B1');
    const flushed = autosave.flush();

    for (let n = 0; n < 3; n++) {
      await vi.advanceTimersByTimeAsync(0);
      gates[n]?.();
    }
    await flushed;
    expect(writes).toEqual([
      ['a', 'A1'],
      ['a', 'A2'],
      ['b', 'B1'],
    ]);
    expect((await inner.load(a.id))?.name).toBe('A2');
    expect((await inner.load(b.id))?.name).toBe('B1');
    await autosave.stop();
  });

  it('discard drops what is waiting for a wall, and what is queued, so a deleted wall is not written back', async () => {
    const a = wall('a', 'Wall A');
    const repo = createMemoryRepository([a]);
    const store = createDocStore(structuredClone(a));
    const autosave = startAutosave(store, repo);

    rename(store, 'Edited, then deleted');
    autosave.discard(a.id);
    await repo.remove(a.id);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    rename(store, 'Edited after the delete');
    await autosave.flush();
    expect(await repo.list()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    await autosave.stop();
  });
});

describe('autosave in a stale tab (B2)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** This tab and another on one wall; the other has saved since this one loaded. */
  async function staleRig() {
    const doc = wall('a', 'As loaded');
    const mine = createMemoryRepository([doc]);
    const other = mine.openTab();
    const store = createDocStore(structuredClone(doc));
    const stale: Array<string | null> = [];
    const errors: unknown[] = [];
    const saved: string[] = [];
    const autosave = startAutosave(store, mine, {
      onStale: (id) => stale.push(id),
      onError: (e) => errors.push(e),
      onSaved: (d) => saved.push(d.name),
    });
    const theirs = await other.load(doc.id);
    if (theirs === null) throw new Error('not saved');
    await other.save({ ...theirs, name: 'Three frames added in the other tab' });
    return { doc, mine, other, store, stale, errors, saved, autosave };
  }

  it('does not write, says so once, and keeps not writing while the user edits on', async () => {
    const { doc, other, store, stale, errors, saved, autosave } = await staleRig();

    rename(store, 'Nudged in the stale tab');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(stale).toEqual([doc.id]);
    expect(autosave.staleId()).toBe(doc.id);
    // Not an error: a state with its own notice.
    expect(errors).toEqual([]);
    expect(saved).toEqual([]);
    expect((await other.load(doc.id))?.name).toBe('Three frames added in the other tab');

    rename(store, 'Nudged again');
    rename(store, 'And again');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 3);
    await autosave.flush();
    expect(stale).toEqual([doc.id]);
    expect(saved).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect((await other.load(doc.id))?.name).toBe('Three frames added in the other tab');
    // The edits are still on screen.
    expect(store.getState().doc.name).toBe('And again');
    await autosave.stop();
    expect((await other.load(doc.id))?.name).toBe('Three frames added in the other tab');
  });

  it('is told by the other tab before the user edits: markStale', async () => {
    const { doc, other, store, stale, saved, autosave } = await staleRig();
    autosave.markStale(wallId('some-other-wall'));
    expect(stale).toEqual([]);
    autosave.markStale(doc.id);
    autosave.markStale(doc.id);
    expect(stale).toEqual([doc.id]);

    rename(store, 'Edited after the notice');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(saved).toEqual([]);
    expect((await other.load(doc.id))?.name).toBe('Three frames added in the other tab');
    await autosave.stop();
  });

  it('“Keep my version” writes this tab’s doc over the other’s and autosave carries on', async () => {
    const { doc, other, store, stale, saved, autosave } = await staleRig();
    rename(store, 'Mine');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(stale).toEqual([doc.id]);
    rename(store, 'Mine, edited while stale');

    await autosave.overwrite();
    expect(stale).toEqual([doc.id, null]);
    expect(autosave.staleId()).toBeNull();
    expect(saved).toEqual(['Mine, edited while stale']);
    expect((await other.load(doc.id))?.name).toBe('Mine, edited while stale');

    rename(store, 'Mine, later');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(saved).toEqual(['Mine, edited while stale', 'Mine, later']);
    await autosave.stop();
  });

  it('an edit made while the overwrite is being written is saved after it', async () => {
    const { doc, mine, store, autosave } = await staleRig();
    autosave.markStale(doc.id);
    rename(store, 'Mine');
    const done = autosave.overwrite();
    rename(store, 'Mine, one more');
    await done;
    await autosave.flush();
    expect((await mine.load(doc.id))?.name).toBe('Mine, one more');
    await autosave.stop();
  });

  it('stays stale if the overwrite itself fails', async () => {
    const { doc, mine, store, stale, errors } = await staleRig();
    const broken: DocRepository = { ...mine, save: async () => Promise.reject(new Error('disk full')) };
    const autosave = startAutosave(store, broken, { onStale: (id) => stale.push(id), onError: (e) => errors.push(e) });
    autosave.markStale(doc.id);
    await autosave.overwrite();
    expect(autosave.staleId()).toBe(doc.id);
    expect(errors).toEqual([new Error('disk full')]);
    await autosave.stop();
  });

  it('overwrite does nothing in a tab that is not stale', async () => {
    const { store, saved, autosave } = await staleRig();
    const fresh = createDocStore(structuredClone(store.getState().doc));
    void fresh;
    await autosave.overwrite();
    expect(saved).toEqual([]);
    await autosave.stop();
  });

  it('opening another wall ends the stale state: it was about the wall that left', async () => {
    const { doc, mine, store, stale, autosave } = await staleRig();
    autosave.markStale(doc.id);
    const b = wall('b', 'Wall B');
    await mine.save(b);
    autosave.adopt(b);
    store.getState().replaceDoc(b);
    expect(stale).toEqual([doc.id, null]);

    rename(store, 'Wall B, edited');
    await autosave.flush();
    expect((await mine.load(b.id))?.name).toBe('Wall B, edited');
    await autosave.stop();
  });

  it('a refusal for a wall that is no longer open is reported as a failed save, not as this tab being stale', async () => {
    const { doc, mine, store, stale, errors, autosave } = await staleRig();
    rename(store, 'Edited just before switching');
    const b = wall('b', 'Wall B');
    await mine.save(b);
    autosave.adopt(b);
    store.getState().replaceDoc(b);
    await autosave.flush();
    expect(stale).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(StaleDocError);
    void doc;
    await autosave.stop();
  });
});

describe('autosave and the pending copy (B1)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function storageRig(): PendingStorage & { map: Map<string, string>; refuse: boolean } {
    const map = new Map<string, string>();
    const storage = {
      map,
      refuse: false,
      get length() {
        return map.size;
      },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (storage.refuse) throw new Error('QuotaExceededError');
        map.set(k, v);
      },
      removeItem: (k: string) => void map.delete(k),
    };
    return storage;
  }

  it('copies every change at once, with the revision it was made on, and drops the copy when the save lands', async () => {
    const doc = wall('a', 'Hall');
    const repo = createMemoryRepository([doc]);
    const storage = storageRig();
    const store = createDocStore(structuredClone(doc));
    const order: string[] = [];
    const autosave = startAutosave(store, repo, {
      pending: createPendingStore(storage, repo.session),
      onSaved: () => order.push(`saved with ${storage.map.size} pending`),
    });
    const key = pendingKey('a', repo.session);

    rename(store, 'One');
    // Synchronously, before any timer or promise has run.
    expect(JSON.parse(storage.map.get(key) ?? '{}')).toMatchObject({ id: 'a', baseRev: 1, session: repo.session, doc: { name: 'One' } });
    rename(store, 'Two');
    expect(JSON.parse(storage.map.get(key) ?? '{}')).toMatchObject({ baseRev: 1, doc: { name: 'Two' } });
    expect((await repo.load(doc.id))?.name).toBe('Hall');

    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect((await repo.load(doc.id))?.name).toBe('Two');
    // Gone before anyone is told it is saved, so "Saved" is never shown over a pending copy.
    expect(order).toEqual(['saved with 0 pending']);
    expect(storage.map.size).toBe(0);

    rename(store, 'Three');
    expect(JSON.parse(storage.map.get(key) ?? '{}')).toMatchObject({ baseRev: 2, doc: { name: 'Three' } });
    await autosave.stop();
    expect(storage.map.size).toBe(0);
  });

  it('keeps the copy of a later edit when an earlier save lands', async () => {
    const doc = wall('a', 'Hall');
    const inner = createMemoryRepository([doc]);
    let release: (() => void) | null = null;
    const repo: DocRepository = {
      ...inner,
      async save(d, options) {
        await new Promise<void>((open) => (release = open));
        await inner.save(d, options);
      },
    };
    const storage = storageRig();
    const store = createDocStore(structuredClone(doc));
    const autosave = startAutosave(store, repo, { delayMs: 10, pending: createPendingStore(storage, repo.session) });

    rename(store, 'One');
    await vi.advanceTimersByTimeAsync(10);
    rename(store, 'Two');
    (release as (() => void) | null)?.();
    await vi.advanceTimersByTimeAsync(0);
    expect((await inner.load(doc.id))?.name).toBe('One');
    expect(JSON.parse([...storage.map.values()][0] ?? '{}')).toMatchObject({ doc: { name: 'Two' } });

    await vi.advanceTimersByTimeAsync(10);
    (release as (() => void) | null)?.();
    await autosave.stop();
    expect(storage.map.size).toBe(0);
  });

  it('keeps the copy when the save fails: it is all there is of that edit', async () => {
    const doc = wall('a', 'Hall');
    const inner = createMemoryRepository([doc]);
    const repo: DocRepository = { ...inner, save: async () => Promise.reject(new Error('disk full')) };
    const storage = storageRig();
    const store = createDocStore(structuredClone(doc));
    const autosave = startAutosave(store, repo, { pending: createPendingStore(storage, repo.session), onError: () => undefined });
    rename(store, 'Only in the copy');
    await autosave.stop();
    expect(JSON.parse([...storage.map.values()][0] ?? '{}')).toMatchObject({ doc: { name: 'Only in the copy' } });
  });

  it('when the copy cannot be kept (quota), saves to the repository at once instead of after the debounce', async () => {
    const doc = wall('a', 'Hall');
    const repo = createMemoryRepository([doc]);
    const storage = storageRig();
    const store = createDocStore(structuredClone(doc));
    const autosave = startAutosave(store, repo, { pending: createPendingStore(storage, repo.session) });

    rename(store, 'Kept');
    expect(storage.map.size).toBe(1);
    storage.refuse = true;
    rename(store, 'Too much for storage');
    // The older copy is not left to pass for the latest.
    expect(storage.map.size).toBe(0);
    await vi.advanceTimersByTimeAsync(0);
    expect((await repo.load(doc.id))?.name).toBe('Too much for storage');
    await autosave.stop();
  });

  it('a stale tab leaves no copy behind', async () => {
    const doc = wall('a', 'Hall');
    const repo = createMemoryRepository([doc]);
    const storage = storageRig();
    const store = createDocStore(structuredClone(doc));
    const autosave = startAutosave(store, repo, { pending: createPendingStore(storage, repo.session) });
    rename(store, 'Edited');
    expect(storage.map.size).toBe(1);
    autosave.markStale(doc.id);
    expect(storage.map.size).toBe(0);
    rename(store, 'Edited while stale');
    expect(storage.map.size).toBe(0);
    await autosave.stop();
  });

  it('an adopted doc is not copied or saved', async () => {
    const doc = wall('a', 'Hall');
    const repo = createMemoryRepository([doc]);
    const storage = storageRig();
    const store = createDocStore(wall('placeholder', 'Placeholder'));
    const autosave = startAutosave(store, repo, { pending: createPendingStore(storage, repo.session) });
    const loaded = structuredClone(doc);
    autosave.adopt(loaded);
    store.getState().replaceDoc(loaded);
    expect(storage.map.size).toBe(0);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repo.revOf(doc.id)).toBe(1);
    await autosave.stop();
  });
});

