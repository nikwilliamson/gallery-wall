import { inches } from '@salon/geometry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import type { DocId, WallDoc } from '../doc/types';
import { AUTOSAVE_DELAY_MS } from '../persistence/autosave';
import { createMemoryRepository } from '../persistence/memoryRepository';
import { createPendingStore, recoverPending, type PendingStorage } from '../persistence/pending';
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

  /** `inner`, but loading any of `bad` fails the way a damaged record does. */
  const damaging = (inner: DocRepository, ...bad: string[]): DocRepository => ({
    ...inner,
    async load(id) {
      if (bad.includes(id)) throw new DocLoadError(id, ['wall.width: expected an integer']);
      return inner.load(id);
    },
  });

  it('opens the next most recent wall when the latest is damaged, and names the damaged one (m6)', async () => {
    const repo = damaging(
      createMemoryRepository([wall('oldest', 'Oldest', '2026-10-01T10:00:00.000Z'), wall('good', 'Older but fine', OLD), wall('bad', 'Damaged', NEW)]),
      'bad',
    );
    const store = placeholderStore();
    const saved: WallDoc[] = [];

    const boot = await bootPlanner(repo, store, { onSaved: (doc) => saved.push(doc) });

    expect(boot.source).toBe('loaded');
    expect(store.getState().doc.id).toBe(docId('good'));
    expect(boot.error).toContain('“Damaged” could not be opened');
    expect(boot.error).toContain('“Older but fine”');
    expect(boot.error).toContain('wall.width: expected an integer');
    expect(boot.error).not.toContain('new wall');
    expect(saved).toEqual([store.getState().doc]);
    // Nothing was created, and the damaged record is left alone, not deleted.
    expect((await repo.list()).map((s) => s.id)).toEqual(['bad', 'good', 'oldest']);
    await boot.stop();
  });

  it('skips every damaged wall on the way to one that opens', async () => {
    const repo = damaging(
      createMemoryRepository([wall('good', 'Fine', '2026-10-01T10:00:00.000Z'), wall('bad1', 'Damaged one', OLD), wall('bad2', 'Damaged two', NEW)]),
      'bad1',
      'bad2',
    );
    const store = placeholderStore();
    const boot = await bootPlanner(repo, store);
    expect(boot.source).toBe('loaded');
    expect(store.getState().doc.id).toBe(docId('good'));
    expect(boot.error).toContain('“Damaged two”');
    expect(boot.error).toContain('“Damaged one”');
    await boot.stop();
  });

  it('starts a fresh wall, and says so, only when no saved wall opens', async () => {
    const repo = damaging(createMemoryRepository([wall('bad1', 'Damaged one', OLD), wall('bad2', 'Damaged two', NEW)]), 'bad1', 'bad2');
    const store = placeholderStore();

    const boot = await bootPlanner(repo, store);

    expect(boot.source).toBe('created');
    expect(boot.error).toContain('could not be opened, so a new wall was started');
    expect(boot.error).toContain('“Damaged two”');
    expect(boot.error).toContain('wall.width: expected an integer');
    const { doc } = store.getState();
    expect(doc.name).toBe('Untitled wall');
    // The fresh wall is saved; the damaged records are left alone, not deleted.
    const ids = (await repo.list()).map((s) => s.id);
    expect(ids).toContain(doc.id);
    expect(ids).toContain(docId('bad1'));
    expect(ids).toContain(docId('bad2'));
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
      session: 'failing',
      revOf: () => null,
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

  it('opens the preferred wall instead of the most recent, when it is still there', async () => {
    const repo = createMemoryRepository([wall('a', 'Older', OLD), wall('b', 'Newer', NEW)]);
    const store = placeholderStore();
    const boot = await bootPlanner(repo, store, { prefer: docId('a') });
    expect(store.getState().doc.name).toBe('Older');
    await boot.stop();

    const again = placeholderStore();
    const second = await bootPlanner(repo, again, { prefer: docId('gone') });
    expect(again.getState().doc.name).toBe('Newer');
    await second.stop();
  });

  it('opening the loaded wall saves nothing: no write, no new revision', async () => {
    const repo = createMemoryRepository([wall('a', 'Hallway', OLD)]);
    const store = placeholderStore();
    const boot = await bootPlanner(repo, store);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repo.revOf(docId('a'))).toBe(1);
    await boot.stop();
    expect(repo.revOf(docId('a'))).toBe(1);
  });

  describe('recovering the last edit (B1)', () => {
    /** A localStorage stand-in. */
    const memoryStorage = (): PendingStorage & { map: Map<string, string> } => {
      const map = new Map<string, string>();
      return {
        map,
        get length() {
          return map.size;
        },
        key: (i) => [...map.keys()][i] ?? null,
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => void map.set(k, v),
        removeItem: (k) => void map.delete(k),
      };
    };

    it('an edit that only reached the pending copy is there, and stored, on the next boot', async () => {
      const repo = createMemoryRepository([wall('a', 'Hallway', OLD), wall('b', 'More recent', NEW)]);
      const storage = memoryStorage();
      const first = placeholderStore();
      const boot = await bootPlanner(repo, first, { prefer: docId('a'), autosave: { pending: createPendingStore(storage, repo.session) } });

      // The edit is made and the page goes away before the debounce: no save, only the copy.
      rename(first, 'Stairs');
      expect(storage.map.size).toBe(1);
      expect((await repo.load(docId('a')))?.name).toBe('Hallway');

      // The next page load, in a new tab session. The first one's timer never fires.
      const next = repo.openTab();
      const second = placeholderStore();
      const saved: WallDoc[] = [];
      const again = await bootPlanner(next, second, {
        recover: () => recoverPending(next, storage, { isAlive: async () => false }),
        onSaved: (doc) => saved.push(doc),
      });

      // Recovered, written to the repository, and (now the most recently changed) the wall that opens.
      expect(second.getState().doc.name).toBe('Stairs');
      expect(second.getState().doc).toEqual(first.getState().doc);
      expect((await next.load(docId('a')))?.name).toBe('Stairs');
      expect(saved).toEqual([second.getState().doc]);
      expect(storage.map.size).toBe(0);
      expect(again.error).toBeNull();
      await again.stop();
      void boot;
    });

    it('shows a recovered edit even when storage will not take it, and reports it as not saved', async () => {
      const inner = createMemoryRepository([wall('a', 'Hallway', OLD)]);
      const storage = memoryStorage();
      const first = placeholderStore();
      await bootPlanner(inner, first, { autosave: { pending: createPendingStore(storage, inner.session) } });
      rename(first, 'Stairs');

      const tab = inner.openTab();
      const broken: DocRepository = { ...tab, save: async () => Promise.reject(new Error('disk full')) };
      const second = placeholderStore();
      const saved: WallDoc[] = [];
      const errors: unknown[] = [];
      const again = await bootPlanner(broken, second, {
        recover: () => recoverPending(broken, storage, { isAlive: async () => false }),
        onSaved: (doc) => saved.push(doc),
        onSaveError: (e) => errors.push(e),
      });

      expect(second.getState().doc.name).toBe('Stairs');
      expect(saved).toEqual([]);
      expect(errors).toHaveLength(1);
      // The copy is kept for another try.
      expect(storage.map.size).toBe(1);
      await again.stop();
    });

    it('a recovery that throws does not stop the planner from starting', async () => {
      const repo = createMemoryRepository([wall('a', 'Hallway', OLD)]);
      const store = placeholderStore();
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const boot = await bootPlanner(repo, store, { recover: () => Promise.reject(new Error('boom')) });
      expect(store.getState().doc.name).toBe('Hallway');
      expect(quiet).toHaveBeenCalled();
      quiet.mockRestore();
      await boot.stop();
    });
  });
});
