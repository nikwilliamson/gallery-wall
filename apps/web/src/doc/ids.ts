import { nanoid } from 'nanoid';
import type { AreaId, DocId, FixtureId, GroupId, Id, ItemId } from './types';

/** Produces a fresh, unique raw id string. */
export type IdGenerator = () => string;

const defaultGenerator: IdGenerator = () => nanoid();

/**
 * The one place a plain string becomes a branded id. Ids arriving from outside
 * (import, IndexedDB) are branded by the zod schema instead, after validation.
 */
function brand<K extends string>(raw: string): Id<K> {
  return raw as Id<K>;
}

export const newDocId = (generate: IdGenerator = defaultGenerator): DocId => brand<'doc'>(generate());
export const newItemId = (generate: IdGenerator = defaultGenerator): ItemId => brand<'item'>(generate());
export const newFixtureId = (generate: IdGenerator = defaultGenerator): FixtureId =>
  brand<'fixture'>(generate());
export const newGroupId = (generate: IdGenerator = defaultGenerator): GroupId => brand<'group'>(generate());
export const newAreaId = (generate: IdGenerator = defaultGenerator): AreaId => brand<'area'>(generate());

/** A deterministic generator for tests: `prefix1`, `prefix2`, ... */
export function sequentialIds(prefix = 'id'): IdGenerator {
  let n = 0;
  return () => `${prefix}${++n}`;
}
