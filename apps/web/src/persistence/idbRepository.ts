import { createStore, del, entries, get, set } from 'idb-keyval';
import { readDoc } from '../doc/serialize';
import type { DocId } from '../doc/types';
import { DocLoadError, sortSummaries, type DocRepository, type DocSummary } from './repository';

export const IDB_DATABASE_NAME = 'salon';
export const IDB_STORE_NAME = 'docs';

export interface IdbRepositoryOptions {
  dbName?: string;
  storeName?: string;
}

/** Shown in the recent-walls list for a record whose name can't be read. */
export const UNREADABLE_NAME = 'Unreadable wall';

const stringField = (record: unknown, key: string): string | null => {
  if (typeof record !== 'object' || record === null || !(key in record)) return null;
  const value: unknown = Reflect.get(record, key);
  return typeof value === 'string' ? value : null;
};

/**
 * IndexedDB-backed repository: one record per wall, keyed by doc id, in its own database
 * (idb-keyval allows a single object store per database it creates).
 */
export function createIdbRepository(opts: IdbRepositoryOptions = {}): DocRepository {
  const store = createStore(opts.dbName ?? IDB_DATABASE_NAME, opts.storeName ?? IDB_STORE_NAME);

  return {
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
      if (record === undefined) return null;
      const result = readDoc(record);
      if (!result.ok) throw new DocLoadError(id, result.errors);
      return result.doc;
    },

    async save(doc) {
      await set(doc.id, doc, store);
    },

    async remove(id) {
      await del(id, store);
    },
  };
}
