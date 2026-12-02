import { inches } from '@salon/geometry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import type { DocId, WallDoc } from '../doc/types';
import { AUTOSAVE_DELAY_MS } from '../persistence/autosave';
import { createMemoryRepository } from '../persistence/memoryRepository';
import { DocLoadError, type DocRepository } from '../persistence/repository';
import { createDocStore, type DocStore } from '../store/docStore';
import { bootPlanner } from './boot';

const docId = (raw: string): DocId => newDocId(() => raw);
const wall = (id: string, name: string, updatedAt: string): WallDoc =>
  createEmptyDoc({ id: docId(id), name, now: updatedAt });

const OLD = '2026-11-01T10:00:00.000Z';
const NEW = '2026-11-20T10:00:00.000Z';

/** A store holding a placeholder doc, as the app has before boot. */
const placeholderStore = (): DocStore => createDocStore(wall('placeholder', 'Placeholder', OLD));

const rename = (store: DocStore, name: string): void => {
  store.getState().commit('Rename wall', (draft) => {
    draft.name = name;
  });
};

describe('bootPlanner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads the most recently updated wall', async () => {
    const repo = createMemoryRepository([wall('a', 'Older', OLD), wall('b', 'Newer', NEW)]);
    const store = placeholderStore();
    const saved: WallDoc[] = [];

    const boot = await bootPlanner(repo, store, { onSaved: (doc) => saved.push(doc) });

    expect(boot.source).toBe('loaded');
    expect(boot.error).toBeNull();
    expect(store.getState().doc.name).toBe('Newer');
    // The loaded doc counts as saved, and loading is not an undoable step.
    expect(saved).toEqual([store.getState().doc]);
    expect(saved[0]).toBe(store.getState().doc);
    expect(store.getState().canUndo).toBe(false);
    await boot.stop();
  });

  it('creates and saves a new wall, the example room, when there are none', async () => {
    const repo = createMemoryRepository();
    const store = placeholderStore();
    const saved: WallDoc[] = [];

    const boot = await bootPlanner(repo, store, { onSaved: (doc) => saved.push(doc) });

    const { doc } = store.getState();
    expect(boot.source).toBe('created');
    expect(boot.error).toBeNull();
    expect(doc.id).not.toBe(docId('placeholder'));
    // The example room: 280" wide, its five wall features and the TV, and no frames.
    expect(doc.wall.width).toBe(inches(280));
    expect(Object.keys(doc.fixtures)).toHaveLength(5);
    expect(Object.values(doc.items).map((item) => item.type)).toEqual(['tv']);
    expect(await repo.list()).toEqual([{ id: doc.id, name: doc.name, updatedAt: doc.updatedAt }]);
    expect(saved[0]).toBe(doc);
    await boot.stop();
  });

  it('booting twice opens the same wall instead of creating another', async () => {
    const repo = createMemoryRepository();
    const first = placeholderStore();
    await (await bootPlanner(repo, first)).stop();

    const second = placeholderStore();
    const boot = await bootPlanner(repo, second);
    expect(boot.source).toBe('loaded');
    expect(second.getState().doc).toEqual(first.getState().doc);
    expect(await repo.list()).toHaveLength(1);
    await boot.stop();
  });

  it('autosaves edits after the debounce, and they are there on the next boot', async () => {
    const repo = createMemoryRepository([wall('a', 'Hallway', OLD)]);
    const store = placeholderStore();
    const saved: WallDoc[] = [];
    const boot = await bootPlanner(repo, store, { onSaved: (doc) => saved.push(doc) });
    saved.length = 0;

    store.getState().commit('Set wall width', (draft) => {
      draft.wall.width = inches(120);
    });
    expect(saved).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(saved).toEqual([store.getState().doc]);

    const reloaded = placeholderStore();
    const again = await bootPlanner(repo, reloaded);
    expect(reloaded.getState().doc.wall.width).toBe(inches(120));
    expect(reloaded.getState().doc).toEqual(store.getState().doc);
    await boot.stop();
    await again.stop();
  });

  it('honours the autosave delay option', async () => {
    const repo = createMemoryRepository([wall('a', 'Hallway', OLD)]);
    const store = placeholderStore();
    const boot = await bootPlanner(repo, store, { autosave: { delayMs: 50 } });

    rename(store, 'Stairs');
    await vi.advanceTimersByTimeAsync(50);
    expect((await repo.load(docId('a')))?.name).toBe('Stairs');
    await boot.stop();
  });

  it('flush saves a waiting change at once and autosave carries on afterwards', async () => {
    const repo = createMemoryRepository([wall('a', 'Hallway', OLD)]);
    const store = placeholderStore();
    const boot = await bootPlanner(repo, store);

    rename(store, 'Stairs');
    await boot.flush();
    expect((await repo.load(docId('a')))?.name).toBe('Stairs');

    rename(store, 'Landing');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect((await repo.load(docId('a')))?.name).toBe('Landing');
    await boot.stop();
  });

  it('stop flushes and then no longer saves', async () => {
    const repo = createMemoryRepository([wall('a', 'Hallway', OLD)]);
    const store = placeholderStore();
    const boot = await bootPlanner(repo, store);

    rename(store, 'Stairs');
    await boot.stop();
    expect((await repo.load(docId('a')))?.name).toBe('Stairs');

    rename(store, 'Landing');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect((await repo.load(docId('a')))?.name).toBe('Stairs');
  });

  it('starts a fresh wall and reports it when the latest record is damaged', async () => {
    const inner = createMemoryRepository([wall('good', 'Older but fine', OLD), wall('bad', 'Damaged', NEW)]);
    const repo: DocRepository = {
      ...inner,
      async load(id) {
        if (id === docId('bad')) throw new DocLoadError(id, ['wall.width: expected an integer']);
        return inner.load(id);
      },
    };
    const store = placeholderStore();

    const boot = await bootPlanner(repo, store);

    expect(boot.source).toBe('created');
    expect(boot.error).toContain('could not be opened');
    expect(boot.error).toContain('wall.width: expected an integer');
    const { doc } = store.getState();
    expect(doc.name).toBe('Untitled wall');
    expect(doc.id).not.toBe(docId('bad'));
    // The fresh wall is saved; the damaged record is left alone, not deleted.
    const ids = (await repo.list()).map((s) => s.id);
    expect(ids).toContain(doc.id);
    expect(ids).toContain(docId('bad'));
    expect(ids).toHaveLength(3);
    await boot.stop();
  });

  it('starts a fresh wall when the record vanished between list and load', async () => {
    const inner = createMemoryRepository([wall('a', 'Gone', OLD)]);
    const repo: DocRepository = { ...inner, load: async () => null };
    const store = placeholderStore();

    const boot = await bootPlanner(repo, store);
    expect(boot.source).toBe('created');
    expect(boot.error).toBeNull();
    await boot.stop();
  });

  it('still starts with a fresh wall when storage cannot be read or written', async () => {
    const failing: DocRepository = {
      list: async () => Promise.reject(new Error('storage is blocked')),
      load: async () => null,
      save: async () => Promise.reject(new Error('disk full')),
      remove: async () => {},
    };
    const store = placeholderStore();
    const saveErrors: unknown[] = [];

    const boot = await bootPlanner(failing, store, { onSaveError: (e) => saveErrors.push(e) });

    expect(boot.source).toBe('created');
    expect(boot.error).toContain('could not be read');
    expect(boot.error).toContain('storage is blocked');
    expect(store.getState().doc.name).toBe('Untitled wall');
    expect(saveErrors).toHaveLength(1);

    // Later failed saves are reported too, and nothing throws.
    rename(store, 'Stairs');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(saveErrors).toHaveLength(2);
    await boot.stop();
  });

  it('reports a failed first save when loading itself was fine', async () => {
    const inner = createMemoryRepository();
    const repo: DocRepository = { ...inner, save: async () => Promise.reject(new Error('disk full')) };
    const boot = await bootPlanner(repo, placeholderStore());
    expect(boot.error).toBe('This wall could not be saved. disk full');
    await boot.stop();
  });

  it('uses the given doc factory', async () => {
    const store = placeholderStore();
    const boot = await bootPlanner(createMemoryRepository(), store, {
      createDoc: () => wall('made', 'Made to order', NEW),
    });
    expect(store.getState().doc.id).toBe(docId('made'));
    await boot.stop();
  });
});
