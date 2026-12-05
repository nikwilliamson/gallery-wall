/**
 * Several saved walls (A-28, OUT-7): everything behind the header's New wall, Open, Import and
 * Export, and the wall view's Duplicate and Delete. New, open, duplicate,
 * delete, export and import, against the repository interface and the doc store, with no
 * React and no DOM, so it all runs against the memory repository in tests.
 *
 * One wall is open at a time. Opening another replaces the store's doc, which also clears
 * the undo history: history is per wall, per visit.
 */
import { createEmptyDoc, DEFAULT_DOC_NAME } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import { exportDoc, importDoc } from '../doc/serialize';
import type { DocId, WallDoc } from '../doc/types';
import { DocLoadError, type DocRepository, type DocSummary } from '../persistence/repository';
import { wallIsUntouched } from '../store/actions/onboarding';
import { historyIsOnlyUnitSwitches, type DocStore } from '../store/docStore';

/** `name` if no wall has it, or the first of `name 2`, `name 3`… that none has. */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** What a duplicate of `name` is called: `name copy`, then `name copy 2`… */
export function copyName(name: string, taken: readonly string[]): string {
  return uniqueName(/ copy( \d+)?$/.test(name) ? name.replace(/ \d+$/, '') : `${name} copy`, taken);
}

/** The same wall as a wall of its own: a fresh id, a new name, and made just now. */
export function duplicateDoc(doc: WallDoc, as: { id: DocId; name: string; now: string }): WallDoc {
  return { ...structuredClone(doc), id: as.id, name: as.name, createdAt: as.now, updatedAt: as.now };
}

const FILE_NAME_LIMIT = 80;

/**
 * A wall's name as the stem of a file name that every desktop will take: no slashes,
 * colons or other reserved characters, no control characters, no leading or trailing dots
 * or spaces. A name with nothing left is `wall`.
 */
export function fileBaseName(name: string): string {
  const cleaned = [...name]
    .map((ch) => ((ch.codePointAt(0) ?? 0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, FILE_NAME_LIMIT)
    .replace(/[. ]+$/, '');
  return cleaned === '' ? 'wall' : cleaned;
}

export const JSON_EXTENSION = '.salon.json';

/** `Living room.salon.json` */
export function exportFileName(name: string): string {
  return `${fileBaseName(name)}${JSON_EXTENSION}`;
}

/** The text and file name of a wall's JSON export. */
export function exportWall(doc: WallDoc): { fileName: string; text: string } {
  return { fileName: exportFileName(doc.name), text: exportDoc(doc) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** When a wall was last changed, said briefly: `just now`, `12 min ago`, `3 h ago`, `yesterday`, `4 days ago`, `2 Dec 2026`. Empty if the time is unreadable. */
export function formatChangedAt(iso: string, now: Date): string {
  const then = new Date(iso);
  if (iso === '' || Number.isNaN(then.getTime())) return '';
  const ago = now.getTime() - then.getTime();
  if (ago < MINUTE) return 'just now';
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} min ago`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)} h ago`;
  if (ago < 2 * DAY) return 'yesterday';
  if (ago < 7 * DAY) return `${Math.floor(ago / DAY)} days ago`;
  return `${then.getDate()} ${MONTHS[then.getMonth()] ?? ''} ${then.getFullYear()}`;
}

/** How a wall came to be the one that is open. A new wall starts in onboarding at step 0; any other opens by its `setup`. */
export type OpenedHow = 'new' | 'opened' | 'duplicated' | 'imported';

export type WallResult = { ok: true; doc: WallDoc } | { ok: false; errors: string[] };

export interface WallManagerDeps {
  repo: DocRepository;
  store: DocStore;
  /** Writes any edit still waiting on autosave, and resolves when it is stored. */
  flush(): Promise<void>;
  /** Tells autosave that this doc is what the repository holds, so putting it in the store saves nothing. */
  adopt?: (doc: WallDoc) => void;
  /** Tells autosave a wall is being deleted: nothing waiting for it may be written afterwards. */
  discard?: (id: DocId) => void;
  /** Called once another wall is in the store. */
  onOpened?: (doc: WallDoc, how: OpenedHow) => void;
  /** Called once a wall has been deleted. */
  onRemoved?: (id: DocId) => void;
  /** Clock, as an ISO string, and id maker. For tests. */
  now?: () => string;
  newId?: () => DocId;
}

export interface WallManager {
  /** Every saved wall, most recently changed first, with the open wall's latest edits counted. */
  list(): Promise<DocSummary[]>;
  /**
   * Makes a new wall (blank and still to be set up, `createEmptyDoc`), saves it and opens it. When the open wall is
   * still to be set up, untouched (`wallIsUntouched`), with no history but unit switches and under a default name,
   * it is that wall, opened as new again: nothing is saved.
   */
  newWall(): Promise<WallResult>;
  /** Opens a saved wall. Fails, changing nothing, if it is gone or damaged. */
  open(id: DocId): Promise<WallResult>;
  /** Saves a copy of the open wall under a new name and opens the copy. */
  duplicate(): Promise<WallResult>;
  /**
   * Deletes a wall. Deleting the open one opens the most recently changed of the others,
   * or a new wall when it was the last. Resolves with the wall that is open afterwards.
   */
  remove(id: DocId): Promise<WallResult>;
  /**
   * Reads an exported wall and saves it as a NEW wall with an id of its own, so it can never
   * overwrite a saved one, then opens it. A file that does not hold a valid wall changes nothing.
   */
  importJson(text: string): Promise<WallResult>;
}

/** The name a new wall is given: `Untitled wall`, or `Untitled wall 2`… when that is taken. */
const isDefaultName = (name: string): boolean =>
  name === DEFAULT_DOC_NAME || (name.startsWith(`${DEFAULT_DOC_NAME} `) && /^\d+$/.test(name.slice(DEFAULT_DOC_NAME.length + 1)));

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createWallManager(deps: WallManagerDeps): WallManager {
  const { repo, store, flush } = deps;
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => newDocId());

  const current = (): WallDoc => store.getState().doc;
  const names = async (): Promise<string[]> => (await repo.list()).map((s) => s.name);

  /**
   * Puts `doc`, which the repository already holds, in the store. The wall that was open has
   * been flushed by the caller, but the user may have edited it again while this one was
   * being read: autosave took a copy of that edit when it was made and saves it to the wall
   * it was made on, whatever the store holds by then (m7). So nothing here waits for it.
   */
  const show = (doc: WallDoc, how: OpenedHow): WallResult => {
    deps.adopt?.(doc);
    store.getState().replaceDoc(doc);
    deps.onOpened?.(doc, how);
    return { ok: true, doc };
  };

  /** Saves a wall that is not in the repository yet, then opens it. */
  const saveAndShow = async (doc: WallDoc, how: OpenedHow): Promise<WallResult> => {
    await flush();
    await repo.save(doc);
    return show(doc, how);
  };

  const guarded = async (what: string, run: () => Promise<WallResult>): Promise<WallResult> => {
    try {
      return await run();
    } catch (e) {
      // A damaged wall says what is wrong with it, line by line; anything else is one sentence.
      if (e instanceof DocLoadError) return { ok: false, errors: [...e.errors] };
      return { ok: false, errors: [`${what} ${message(e)}`] };
    }
  };

  return {
    async list() {
      await flush();
      return repo.list();
    },

    newWall: () =>
      guarded('The new wall could not be saved.', async () => {
        await flush();
        // The open wall is a new one already: still to be set up, not changed, with no history but unit switches, and
        // still under the name a new wall gets. It is opened as new again rather than another empty one saved beside it.
        const open = current();
        if (open.setup === 'pending' && wallIsUntouched(open) && historyIsOnlyUnitSwitches(store.getState()) && isDefaultName(open.name)) {
          deps.onOpened?.(open, 'new');
          return { ok: true, doc: open };
        }
        const doc = createEmptyDoc({ id: newId(), now: now(), name: uniqueName(DEFAULT_DOC_NAME, await names()), displayUnit: current().displayUnit });
        return saveAndShow(doc, 'new');
      }),

    open: (id) =>
      guarded('That wall could not be opened.', async () => {
        if (id === current().id) return { ok: true, doc: current() };
        await flush();
        const doc = await repo.load(id);
        if (doc === null) return { ok: false, errors: ['That wall is no longer saved in this browser.'] };
        return show(doc, 'opened');
      }),

    duplicate: () =>
      guarded('The copy could not be saved.', async () => {
        await flush();
        const from = current();
        return saveAndShow(duplicateDoc(from, { id: newId(), name: copyName(from.name, await names()), now: now() }), 'duplicated');
      }),

    remove: (id) =>
      guarded('That wall could not be deleted.', async () => {
        // Nothing may be saved after the delete: settle autosave first.
        await flush();
        if (id !== current().id) {
          deps.discard?.(id);
          await repo.remove(id);
          deps.onRemoved?.(id);
          return { ok: true, doc: current() };
        }
        // The open wall: something else has to be open before it goes.
        let next: WallDoc | null = null;
        for (const summary of await repo.list()) {
          if (summary.id === id) continue;
          try {
            next = await repo.load(summary.id);
          } catch {
            // A damaged wall can't be opened: try the one after it.
          }
          if (next !== null) break;
        }
        let how: OpenedHow = 'opened';
        if (next === null) {
          const others = (await repo.list()).filter((s) => s.id !== id).map((s) => s.name);
          next = createEmptyDoc({ id: newId(), now: now(), name: uniqueName(DEFAULT_DOC_NAME, others), displayUnit: current().displayUnit });
          await repo.save(next);
          how = 'new';
        }
        const result = show(next, how);
        // An edit made to the doomed wall while the next one was being read must not bring it back:
        // drop what is waiting, let a save already under way finish, and only then delete.
        deps.discard?.(id);
        await flush();
        await repo.remove(id);
        deps.onRemoved?.(id);
        return result;
      }),

    importJson: (text) =>
      guarded('The imported wall could not be saved.', async () => {
        const parsed = importDoc(text);
        if (!parsed.ok) return { ok: false, errors: [...parsed.errors] };
        await flush();
        const stamp = now();
        // Its own id, whatever the file says: importing a backup never replaces the wall it was made from.
        const doc: WallDoc = { ...parsed.doc, id: newId(), name: uniqueName(parsed.doc.name, await names()), updatedAt: stamp };
        return saveAndShow(doc, 'imported');
      }),
  };
}
