import { migrate as migrateToCurrent } from './migrations';
import { parseDoc, type ParseDocResult } from './schema';
import type { WallDoc } from './types';

/** Rebuilds a JSON value with object keys in sorted order. Arrays keep their order. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      out[key] = sortKeys(child);
    }
    return out;
  }
  return value;
}

/**
 * Pretty JSON with sorted keys, so the same doc always exports to the same text
 * regardless of the order its fields were written in.
 */
export function exportDoc(doc: WallDoc): string {
  return `${JSON.stringify(sortKeys(doc), null, 2)}\n`;
}

export interface ImportOptions {
  /** Replaces the migration pipeline. For tests. */
  migrate?: (raw: unknown) => unknown;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Migrates and validates an already-parsed value. Never throws. */
export function readDoc(raw: unknown, opts: ImportOptions = {}): ParseDocResult {
  let migrated: unknown;
  try {
    migrated = (opts.migrate ?? migrateToCurrent)(raw);
  } catch (e) {
    return { ok: false, errors: [message(e)] };
  }
  return parseDoc(migrated);
}

/** JSON text → migrated, validated doc. Never throws. */
export function importDoc(json: string, opts: ImportOptions = {}): ParseDocResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${message(e)}`] };
  }
  return readDoc(raw, opts);
}
