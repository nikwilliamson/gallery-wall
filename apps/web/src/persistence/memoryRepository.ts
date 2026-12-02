import type { DocId, WallDoc } from '../doc/types';
import { mayWrite, sortSummaries, StaleDocError, type DocRepository, type SaveStamp } from './repository';

export interface MemoryRepository extends DocRepository {
  /** Another tab on the same stored walls: its own session, knowing no revisions yet. */
  openTab(): MemoryRepository;
}

interface Stored {
  doc: WallDoc;
  stamp: SaveStamp;
}

let sessions = 0;

function tab(records: Map<DocId, Stored>, knowsAll: boolean): MemoryRepository {
  const session = `memory-tab-${++sessions}`;
  const known = new Map<DocId, number>(knowsAll ? [...records].map(([id, { stamp }]) => [id, stamp.rev]) : []);

  return {
    session,
    async list() {
      return sortSummaries([...records.values()].map(({ doc: { id, name, updatedAt } }) => ({ id, name, updatedAt })));
    },
    async load(id) {
      const record = records.get(id);
      if (record === undefined) {
        known.delete(id);
        return null;
      }
      known.set(id, record.stamp.rev);
      return structuredClone(record.doc);
    },
    async save(doc, options = {}) {
      const stored = records.get(doc.id)?.stamp ?? null;
      const allowed = options.overwrite === true || (options.when ?? ((s: SaveStamp | null) => mayWrite(known.get(doc.id), s)))(stored);
      if (!allowed) throw new StaleDocError(doc.id, stored);
      const stamp: SaveStamp = { rev: (stored?.rev ?? 0) + 1, by: session };
      records.set(doc.id, { doc: structuredClone(doc), stamp });
      known.set(doc.id, stamp.rev);
    },
    async remove(id) {
      records.delete(id);
      known.delete(id);
    },
    revOf: (id) => known.get(id) ?? null,
    openTab: () => tab(records, false),
  };
}

/**
 * An in-memory repository for tests. Docs are copied in and out, as a real store would, and
 * saves are checked against revisions the way the IndexedDB one checks them. The tab it
 * returns counts as having loaded every wall in `initial`; `openTab()` gives a second tab.
 */
export function createMemoryRepository(initial: readonly WallDoc[] = []): MemoryRepository {
  const records = new Map<DocId, Stored>(initial.map((doc) => [doc.id, { doc: structuredClone(doc), stamp: { rev: 1, by: 'seed' } }]));
  return tab(records, true);
}
