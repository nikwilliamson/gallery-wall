import { rect } from '@salon/geometry';
import { Fragment, useMemo, useState } from 'react';
import { ObjectThumb } from '../../canvas/items/ObjectThumb';
import { formatDocLength, formatDocSize } from '../../doc/display';
import { wallObjectPiece, type LibraryPiece } from '../../doc/library';
import { filterWallObjects, WALL_OBJECT_CATEGORY_NAMES, type WallObjectCatalog, type WallObjectEntry } from '../../doc/wallObjects';
import { useWallObjectsStatus } from '../../app/useWallObjects';
import type { ItemId, UnitSystem } from '../../doc/types';
import { SubHeading } from '../../ui/headings';
import { thumbSize } from '../../ui/thumb';
import { SELECT_CLASS } from '../inspector/itemFields';
import { ENTRY } from './entryStyle';
import type { LibraryDragHandlers } from './useLibraryDrag';

const THUMB_PX = 20;

interface ObjectCatalogueProps {
  unit: UnitSystem;
  dragging: string | null;
  handlersFor: (piece: LibraryPiece) => LibraryDragHandlers;
}

/** A piece's silhouette as it looks on the wall, fitted to a 20px box. */
function EntryThumb({ entry }: { entry: WallObjectEntry }) {
  const size = thumbSize(entry.w, entry.h, THUMB_PX / Math.max(entry.w, entry.h), 2);
  const item = {
    id: entry.id as ItemId,
    rect: rect(0, 0, entry.w, entry.h),
    shape: entry.shape,
    cornerRadius: null,
    points: entry.points,
    rotation: 0 as const,
    catalogRef: { id: entry.id, category: entry.category, name: entry.name, coreRatio: entry.coreRatio },
    colorFamily: entry.families[0] ?? null,
  };
  return (
    <span className="flex size-5 shrink-0 items-center justify-center">
      <ObjectThumb w={size.w} h={size.h} item={item} />
    </span>
  );
}

function Rows({ catalog, entries, grouped, unit, dragging, handlersFor, pieces }: ObjectCatalogueProps & {
  catalog: WallObjectCatalog;
  entries: readonly WallObjectEntry[];
  grouped: boolean;
  pieces: ReadonlyMap<string, LibraryPiece>;
}) {
  let last: string | null = null;
  return (
    <ul aria-label="Object catalogue" className="pb-1">
      {entries.map((entry) => {
        const piece = pieces.get(entry.id) ?? wallObjectPiece(entry);
        const size = entry.shape === 'circle' ? `${formatDocLength(entry.w, unit)} dia.` : formatDocSize(entry.w, entry.h, unit);
        const surface = entry.placement === 'surface';
        const heading = grouped && entry.category !== last ? entry.category : null;
        last = entry.category;
        return (
          <Fragment key={entry.id}>
            {heading !== null && catalog.categories.includes(heading) && (
              <li data-part="category" className="px-3 pt-1.5 pb-1 text-xs text-muted-foreground">
                {WALL_OBJECT_CATEGORY_NAMES[heading]}
              </li>
            )}
            <li>
              <button
                type="button"
                data-piece={piece.id}
                title={`${entry.name}, ${size}${surface ? ', sits on a shelf' : ''}`}
                className={`flex w-full items-center gap-2 px-3 py-0.5 text-left text-sm ${ENTRY} ${dragging === piece.id ? 'cursor-grabbing bg-muted' : 'cursor-grab'}`}
                {...handlersFor(piece)}
              >
                <EntryThumb entry={entry} />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                {surface && <span className="shrink-0 text-[11px] text-muted-foreground">shelf</span>}
                <span data-part="size" className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {size}
                </span>
              </button>
            </li>
          </Fragment>
        );
      })}
    </ul>
  );
}

/**
 * The wall-objects catalogue as one searchable list: every piece with its silhouette, name and
 * real size, grouped by category until one is chosen. The catalogue is a lazy chunk, so the
 * section shows its own loading and failure states.
 */
export function ObjectCatalogue(props: ObjectCatalogueProps) {
  const { status, catalog, retry } = useWallObjectsStatus();
  const [category, setCategory] = useState<'all' | WallObjectEntry['category']>('all');
  const [query, setQuery] = useState('');
  const pieces = useMemo(() => new Map((catalog?.entries ?? []).map((e) => [e.id, wallObjectPiece(e)])), [catalog]);
  const shown = useMemo(() => (catalog === null ? [] : filterWallObjects(catalog, { category, query })), [catalog, category, query]);

  return (
    <>
      <SubHeading>Object catalogue</SubHeading>
      {catalog === null ? (
        status === 'failed' ? (
          <div className="flex items-center gap-2 px-3 pb-1 text-xs text-muted-foreground">
            <span>The catalogue did not load.</span>
            <button type="button" className="underline hover:text-foreground" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <p className="px-3 pb-1 text-xs text-muted-foreground">Loading…</p>
        )
      ) : (
        <>
          <div className="flex flex-col gap-1.5 px-3 pb-1.5">
            <input
              type="search"
              aria-label="Search the object catalogue"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={SELECT_CLASS}
            />
            <select aria-label="Object category" value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className={SELECT_CLASS}>
              <option value="all">All categories ({catalog.entries.length})</option>
              {catalog.categories.map((c) => (
                <option key={c} value={c}>
                  {WALL_OBJECT_CATEGORY_NAMES[c]} ({catalog.entries.filter((e) => e.category === c).length})
                </option>
              ))}
            </select>
          </div>
          {shown.length === 0 && <p className="px-3 pb-1 text-xs text-muted-foreground">No pieces match.</p>}
          <Rows {...props} catalog={catalog} entries={shown} grouped={category === 'all'} pieces={pieces} />
        </>
      )}
    </>
  );
}
