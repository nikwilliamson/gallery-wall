import type { DocId, WallDoc } from '../doc/types';

export interface DocSummary {
  id: DocId;
  name: string;
  /** ISO timestamp; empty if the stored record is too damaged to tell. */
  updatedAt: string;
}

/**
 * The marker kept beside each stored wall, outside the doc (it is not in the schema and
 * never in an export). `rev` goes up by one on every write, whoever writes; `by` is the
 * session (one page load of one tab) that made that write. A tab remembers the `rev` it
 * last loaded or wrote for each wall, and a save is refused when the stored `rev` is no
 * longer that one: another tab has written in between. Nothing here reads a clock, so it
 * holds whatever `updatedAt` says.
 */
export interface SaveStamp {
  readonly rev: number;
  readonly by: string;
}

/** The stamp of a record written before stamps existed. Its first save makes it rev 1. */
export const UNSTAMPED: SaveStamp = { rev: 0, by: '' };

export interface SaveOptions {
  /** Write whatever is stored, even another tab's newer work. Only on the user's say-so. */
  overwrite?: boolean;
  /**
   * Replaces the usual check: write only if this says yes to what is stored now (`null`:
   * no record). It runs inside the write, so nothing can change between check and write.
   */
  when?: (stored: SaveStamp | null) => boolean;
}

/**
 * Where walls are kept, keyed by doc id (A-28). Async and storage-agnostic so that
 * accounts and sync can sit behind the same interface later (PLAN.md section 5).
 *
 * A repository object is one tab's view of the store: it remembers the revision of each
 * wall it has loaded or written, and `save` refuses to write over a revision it has not
 * seen (see `SaveStamp`). Two tabs are two repository objects over the same storage.
 */
export interface DocRepository {
  /** This tab's session id: what `SaveStamp.by` is set to on its writes. */
  readonly session: string;
  /** Every stored wall, most recently updated first. */
  list(): Promise<DocSummary[]>;
  /** The stored wall, or null if there is none with this id. Rejects if the record is damaged. */
  load(id: DocId): Promise<WallDoc | null>;
  /**
   * Creates the record for `doc.id`, or overwrites the revision this tab last loaded or
   * wrote. Rejects with `StaleDocError`, writing nothing, when the stored record is not
   * that revision: it was changed, created or deleted by another tab.
   */
  save(doc: WallDoc, options?: SaveOptions): Promise<void>;
  /** Deletes the record. Resolves even if it did not exist. */
  remove(id: DocId): Promise<void>;
  /** The revision of this wall that this tab last loaded or wrote; null if it has done neither. */
  revOf(id: DocId): number | null;
}

/** Thrown by `save` when the stored wall is not the revision this tab last saw. Nothing was written. */
export class StaleDocError extends Error {
  override readonly name = 'StaleDocError';
  readonly id: DocId;
  /** What is stored now; null if the record is gone. */
  readonly stored: SaveStamp | null;

  constructor(id: DocId, stored: SaveStamp | null) {
    super(`The saved wall "${id}" was changed in another tab`);
    this.id = id;
    this.stored = stored;
  }
}

/**
 * The usual rule for a save, given the revision this tab knows (`undefined`: it has never
 * loaded or written this wall) and what is stored (`null`: nothing).
 */
export function mayWrite(known: number | undefined, stored: SaveStamp | null): boolean {
  // No record: fine for a wall this tab is creating, not for one it had and someone deleted.
  if (stored === null) return known === undefined;
  return known === stored.rev;
}

/** A fresh session id. Random, so two tabs can never share one, even a duplicated tab. */
export function newSessionId(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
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
