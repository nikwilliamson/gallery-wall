/**
 * The pending copy: how the last edit survives the page going away (B1).
 *
 * IndexedDB is asynchronous, and a write started while the page unloads (from
 * `visibilitychange` or `pagehide`) is not promised to finish: the browser may drop the
 * transaction with the page. So an edit made in the half second before a reload, a closed
 * tab or a navigation was lost, however early the flush fired. `localStorage.setItem` is
 * synchronous: once it returns the value outlives the page. So:
 *
 * - On every change to the doc, the whole doc is written at once to `localStorage` under
 *   `salon:pending:<wall id>:<session>`, with the revision of the stored wall it was made
 *   on top of (`baseRev`). Measured: the example room is under 2 KB of JSON, and a wall at
 *   the schema's limit of 500 pieces is about 170 KB and takes about 0.3 ms to serialise
 *   (V8, a laptop), so this is done on every change without a debounce.
 * - The debounced IndexedDB save carries on as before. When it lands and the doc has not
 *   changed since, the pending copy is removed. Present means "IndexedDB is behind".
 * - Above `PENDING_MAX_CHARS`, or when `localStorage` refuses (quota, private mode,
 *   blocked), there is no pending copy and the caller writes to IndexedDB at once instead
 *   of after the debounce. A copy that could not be replaced is removed, so a stale one can
 *   never be taken for the latest.
 * - At start-up, before anything is opened, `recoverPending` goes through the copies left
 *   behind. One is written to IndexedDB, through the same migration and validation as any
 *   stored wall, if nothing has been written to that wall since it was made (the stored
 *   revision is still `baseRev`), or if the last write was by the same session (its own
 *   save landed, and the copy is at least as new). Otherwise another tab has changed the
 *   wall since and the copy is dropped: the stored wall wins, as it does for a stale tab.
 *   Everything after that (which wall is most recent, loading it) sees the recovered doc
 *   as an ordinary saved wall.
 * - A copy whose tab is still open belongs to that tab, which is about to save it. A tab
 *   holds a Web Lock named after its session for as long as it lives, and recovery leaves
 *   a copy alone while its lock is held. Where there are no Web Locks, a copy younger than
 *   `PENDING_GRACE_MS` is taken to be a live tab's.
 *
 * The save indicator says "Saved" only for what is in IndexedDB. A doc that so far is only
 * in the pending copy shows "Saving…": it would survive the page closing, but it has not
 * been through the store the walls live in.
 */
import { readDoc } from '../doc/serialize';
import type { DocId, WallDoc } from '../doc/types';
import { StaleDocError, type DocRepository, type SaveStamp } from './repository';

export const PENDING_PREFIX = 'salon:pending:';

/** The longest JSON text kept as a pending copy. localStorage holds about five million characters per origin. */
export const PENDING_MAX_CHARS = 1_000_000;

/** Without Web Locks: how long a pending copy is assumed to belong to a tab that is still open. */
export const PENDING_GRACE_MS = 1500;

/** The part of `Storage` the pending copies need. */
export type PendingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export interface PendingCopy {
  readonly v: 1;
  readonly id: string;
  /** The session (page load) that wrote it. */
  readonly session: string;
  /** The stored revision this doc was edited on top of; null if the wall had never been stored. */
  readonly baseRev: number | null;
  /** When it was written, in ms since the epoch. Only for ordering copies and the no-locks grace period. */
  readonly at: number;
  readonly doc: unknown;
}

export const pendingKey = (id: string, session: string): string => `${PENDING_PREFIX}${id}:${session}`;

export interface PendingStore {
  /** Replaces this session's pending copy of the wall with `doc`. False, leaving no copy, if it could not be kept. */
  write(doc: WallDoc, baseRev: number | null): boolean;
  /** `doc` is now in the repository: drops the pending copy if it is still a copy of this very doc. */
  landed(doc: WallDoc): void;
  /** Drops this session's pending copy of the wall, whatever it holds. */
  clear(id: DocId): void;
}

export interface PendingStoreOptions {
  maxChars?: number;
  now?: () => number;
}

export function createPendingStore(storage: PendingStorage | null, session: string, opts: PendingStoreOptions = {}): PendingStore {
  const maxChars = opts.maxChars ?? PENDING_MAX_CHARS;
  const now = opts.now ?? (() => Date.now());
  /** The doc object each copy in storage was made from. */
  const held = new Map<DocId, WallDoc>();

  const remove = (id: DocId): void => {
    held.delete(id);
    try {
      storage?.removeItem(pendingKey(id, session));
    } catch {
      // Storage that will not even remove: nothing more to do.
    }
  };

  return {
    write(doc, baseRev) {
      if (storage === null) return false;
      try {
        const copy: PendingCopy = { v: 1, id: doc.id, session, baseRev, at: now(), doc };
        const text = JSON.stringify(copy);
        if (text.length > maxChars) throw new Error('too large for a pending copy');
        storage.setItem(pendingKey(doc.id, session), text);
        held.set(doc.id, doc);
        return true;
      } catch {
        // Too big, over quota or refused. An older copy must not be left to pass for this doc.
        remove(doc.id);
        return false;
      }
    },
    landed(doc) {
      if (held.get(doc.id) === doc) remove(doc.id);
    },
    clear: remove,
  };
}

function parseCopy(text: string | null): PendingCopy | null {
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { v, id, session, baseRev, at, doc } = raw as Record<string, unknown>;
  if (v !== 1 || typeof id !== 'string' || typeof session !== 'string' || typeof at !== 'number') return null;
  if (baseRev !== null && (typeof baseRev !== 'number' || !Number.isSafeInteger(baseRev))) return null;
  return { v, id, session, baseRev, at, doc };
}

/** Whether a pending copy still stands on what is stored: see the file comment. */
export function pendingApplies(copy: Pick<PendingCopy, 'baseRev' | 'session'>, stored: SaveStamp | null): boolean {
  if (stored === null) return copy.baseRev === null;
  return stored.rev === copy.baseRev || (stored.by !== '' && stored.by === copy.session);
}

export interface RecoverOptions {
  /** Whether the tab with this session id is still open. Default: not known, so a copy's age decides. */
  isAlive?: (session: string) => Promise<boolean>;
  /** How many times a copy that seems to belong to an open tab is looked at again, `pollMs` apart. Default 20. */
  attempts?: number;
  pollMs?: number;
  graceMs?: number;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface RecoveryResult {
  /** Walls whose pending copy was written to the repository. */
  recovered: DocId[];
  /** Copies dropped: unreadable, not a valid wall, or older than what another tab stored. */
  discarded: number;
  /** Copies left where they are because the tab that wrote them is still open. */
  left: number;
  /** Valid, applicable copies that the repository could not store. They are still in storage. */
  unsaved: WallDoc[];
}

/**
 * Goes through the pending copies in `storage` and writes each one that still applies to
 * `repo`. Never rejects. Call it before choosing which wall to open.
 */
export async function recoverPending(repo: DocRepository, storage: PendingStorage | null, opts: RecoverOptions = {}): Promise<RecoveryResult> {
  const result: RecoveryResult = { recovered: [], discarded: 0, left: 0, unsaved: [] };
  if (storage === null) return result;
  const attempts = opts.attempts ?? 20;
  const pollMs = opts.pollMs ?? 100;
  const graceMs = opts.graceMs ?? PENDING_GRACE_MS;
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = opts.now ?? (() => Date.now());

  const drop = (key: string): void => {
    try {
      storage.removeItem(key);
    } catch {
      // Left behind; it will be looked at again next time.
    }
    result.discarded++;
  };

  let found: Array<{ key: string; copy: PendingCopy }> = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(PENDING_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const copy = parseCopy(storage.getItem(key));
      if (copy === null || key !== pendingKey(copy.id, copy.session)) drop(key);
      else found.push({ key, copy });
    }
  } catch {
    return result;
  }
  // Newest first: of two tabs' copies made on the same revision, the later edit is the one kept.
  found = found.sort((a, b) => b.copy.at - a.copy.at);

  /** True if the copy is its tab's business: the tab is open, or has dealt with the copy while we looked. */
  const ownerHasIt = async ({ key, copy }: { key: string; copy: PendingCopy }): Promise<boolean> => {
    if (copy.session === repo.session) return false;
    for (let attempt = 0; attempt < attempts; attempt++) {
      // Saved and removed, or replaced by a later edit: either way a live tab is looking after it.
      if (parseCopy(storage.getItem(key))?.at !== copy.at) return true;
      const alive = opts.isAlive !== undefined ? await opts.isAlive(copy.session).catch(() => false) : now() - copy.at < graceMs;
      if (!alive) return false;
      await wait(pollMs);
    }
    return true;
  };

  for (const entry of found) {
    const { key, copy } = entry;
    try {
      if (await ownerHasIt(entry)) {
        result.left++;
        continue;
      }
      const read = readDoc(copy.doc);
      if (!read.ok || read.doc.id !== copy.id) {
        drop(key);
        continue;
      }
      try {
        await repo.save(read.doc, { when: (stored) => pendingApplies(copy, stored) });
      } catch (e) {
        if (e instanceof StaleDocError) drop(key);
        // Storage is failing. Keep the copy, and hand the doc back so it can at least be shown.
        else result.unsaved.push(read.doc);
        continue;
      }
      result.recovered.push(read.doc.id);
      storage.removeItem(key);
    } catch {
      // One unreadable copy must not stop the others, or the planner from starting.
    }
  }
  return result;
}

/** The part of the Web Locks API used to tell whether a tab is still open. */
export interface TabLocks {
  request(name: string, callback: () => Promise<unknown>): Promise<unknown>;
  query(): Promise<{ held?: Array<{ name?: string }> }>;
}

export const tabLockName = (session: string): string => `salon:tab:${session}`;

/** Takes this tab's lock and keeps it until the page goes away, which is when the browser releases it. */
export function holdTabLock(locks: TabLocks, session: string): void {
  void locks.request(tabLockName(session), () => new Promise<never>(() => undefined)).catch(() => undefined);
}

/** Asks whether the tab with this session still holds its lock. */
export const tabIsAlive =
  (locks: TabLocks) =>
  async (session: string): Promise<boolean> =>
    ((await locks.query()).held ?? []).some((lock) => lock.name === tabLockName(session));
