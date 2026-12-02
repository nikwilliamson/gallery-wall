import { createStore, del, entries, get } from 'idb-keyval';
import { readDoc } from '../doc/serialize';
import type { DocId } from '../doc/types';
import {
  DocLoadError,
  mayWrite,
  newSessionId,
  sortSummaries,
  StaleDocError,
  UNSTAMPED,
  type DocRepository,
  type DocSummary,
  type SaveStamp,
} from './repository';

export const IDB_DATABASE_NAME = 'salon';
export const IDB_STORE_NAME = 'docs';

/**
 * The key the save stamp is stored under, in the same record as the wall. It is taken off
 * before the record is validated and is never part of the doc, so it is in no export. It
 * sits in the record, not in a store of its own, so that one transaction reads it, checks
 * it and writes the wall with the next one: a database made by idb-keyval has one store.
 */
export const STAMP_KEY = '$salon';

export interface IdbRepositoryOptions {
  dbName?: string;
  storeName?: string;
  /** This tab's session id. Default: a fresh random one. */
  session?: string;
}

/** Shown in the recent-walls list for a record whose name can't be read. */
export const UNREADABLE_NAME = 'Unreadable wall';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const stringField = (record: unknown, key: string): string | null => {
  if (!isObject(record) || !(key in record)) return null;
  const value: unknown = record[key];
  return typeof value === 'string' ? value : null;
};

/** The stamp on a stored record: null for no record, `UNSTAMPED` for one from before stamps (or with a mangled one). */
export function stampOf(record: unknown): SaveStamp | null {
  if (record === undefined) return null;
  const stamp = isObject(record) ? record[STAMP_KEY] : undefined;
  if (!isObject(stamp)) return UNSTAMPED;
  const { rev, by } = stamp;
  if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0 || typeof by !== 'string') return UNSTAMPED;
  return { rev, by };
}

/** The record without its stamp: what the doc schema is asked to read. */
function withoutStamp(record: unknown): unknown {
  if (!isObject(record) || !(STAMP_KEY in record)) return record;
  const doc = { ...record };
  delete doc[STAMP_KEY];
  return doc;
}

/**
 * IndexedDB-backed repository: one record per wall, keyed by doc id, in its own database
 * (idb-keyval allows a single object store per database it creates). Each call makes one
 * tab's view of it: see `DocRepository`.
 */
export function createIdbRepository(opts: IdbRepositoryOptions = {}): DocRepository {
  const store = createStore(opts.dbName ?? IDB_DATABASE_NAME, opts.storeName ?? IDB_STORE_NAME);
  const session = opts.session ?? newSessionId();
  /** The revision of each wall this tab last loaded or wrote. */
  const known = new Map<DocId, number>();

  return {
    session,

    /**
     * Reads only the summary fields and does not validate, so a damaged record still shows
     * up (under a placeholder name if need be) and can be removed; `load` reports what is
     * wrong with it.
     */
    async list() {
      const records = await entries<DocId, unknown>(store);
      const summaries: DocSummary[] = records.map(([id, record]) => ({
        id,
        name: stringField(record, 'name') ?? UNREADABLE_NAME,
        updatedAt: stringField(record, 'updatedAt') ?? '',
      }));
      return sortSummaries(summaries);
    },

    async load(id) {
      const record: unknown = await get<unknown>(id, store);
      const stamp = stampOf(record);
      if (stamp === null) {
        known.delete(id);
        return null;
      }
      const result = readDoc(withoutStamp(record));
      if (!result.ok) throw new DocLoadError(id, result.errors);
      known.set(id, stamp.rev);
      return result.doc;
    },

    /**
     * One read-write transaction: read what is stored, check its stamp, and only then put
     * the wall with the next revision. IndexedDB runs read-write transactions on a store one
     * at a time, across tabs, so two tabs saving at once cannot both pass the check.
     */
    async save(doc, options = {}) {
      const id = doc.id;
      const allowed = options.overwrite === true ? () => true : (options.when ?? ((stored: SaveStamp | null) => mayWrite(known.get(id), stored)));
      const outcome = await store(
        'readwrite',
        (objects) =>
          new Promise<{ written: SaveStamp } | { refused: SaveStamp | null }>((resolve, reject) => {
            const tx = objects.transaction;
            let result: { written: SaveStamp } | { refused: SaveStamp | null } = { refused: null };
            const read = objects.get(id);
            read.onsuccess = () => {
              const stored = stampOf(read.result);
              if (!allowed(stored)) {
                result = { refused: stored };
                return;
              }
              const written: SaveStamp = { rev: (stored?.rev ?? 0) + 1, by: session };
              objects.put({ ...doc, [STAMP_KEY]: written }, id);
              result = { written };
            };
            // Resolved only once the transaction has committed: a put that was accepted can still fail to land (quota).
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(tx.error ?? new Error('The save was aborted'));
            tx.onerror = () => reject(tx.error ?? new Error('The save failed'));
          }),
      );
      if ('refused' in outcome) throw new StaleDocError(id, outcome.refused);
      known.set(id, outcome.written.rev);
    },

    async remove(id) {
      await del(id, store);
      known.delete(id);
    },

    revOf: (id) => known.get(id) ?? null,
  };
}
