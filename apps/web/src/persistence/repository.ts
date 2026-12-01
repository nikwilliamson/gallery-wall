import type { DocId, WallDoc } from '../doc/types';

export interface DocSummary {
  id: DocId;
  name: string;
  /** ISO timestamp; empty if the stored record is too damaged to tell. */
  updatedAt: string;
}

/**
 * Where walls are kept, keyed by doc id (A-28). Async and storage-agnostic so that
 * accounts and sync can sit behind the same interface later (PLAN.md section 5).
 */
export interface DocRepository {
  /** Every stored wall, most recently updated first. */
  list(): Promise<DocSummary[]>;
  /** The stored wall, or null if there is none with this id. Rejects if the record is damaged. */
  load(id: DocId): Promise<WallDoc | null>;
  /** Creates or overwrites the record for `doc.id`. */
  save(doc: WallDoc): Promise<void>;
  /** Deletes the record. Resolves even if it did not exist. */
  remove(id: DocId): Promise<void>;
}

/** Thrown by `load` when a stored record exists but can't be migrated or fails validation. */
export class DocLoadError extends Error {
  override readonly name = 'DocLoadError';
  readonly id: DocId;
  readonly errors: readonly string[];

  constructor(id: DocId, errors: readonly string[]) {
    super(`The saved wall "${id}" could not be opened: ${errors.join('; ')}`);
    this.id = id;
    this.errors = errors;
  }
}

/** Most recently updated first; ties broken by name, then id, so the order is stable. */
export function sortSummaries(summaries: DocSummary[]): DocSummary[] {
  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return summaries.sort(
    (a, b) => cmp(b.updatedAt, a.updatedAt) || cmp(a.name, b.name) || cmp(a.id, b.id),
  );
}
