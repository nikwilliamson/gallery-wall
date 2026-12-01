import type { DocId, WallDoc } from '../doc/types';
import { sortSummaries, type DocRepository } from './repository';

/** An in-memory repository for tests. Docs are copied in and out, as a real store would. */
export function createMemoryRepository(initial: readonly WallDoc[] = []): DocRepository {
  const docs = new Map<DocId, WallDoc>(initial.map((doc) => [doc.id, structuredClone(doc)]));

  return {
    async list() {
      return sortSummaries(
        [...docs.values()].map(({ id, name, updatedAt }) => ({ id, name, updatedAt })),
      );
    },
    async load(id) {
      const doc = docs.get(id);
      return doc === undefined ? null : structuredClone(doc);
    },
    async save(doc) {
      docs.set(doc.id, structuredClone(doc));
    },
    async remove(id) {
      docs.delete(id);
    },
  };
}
