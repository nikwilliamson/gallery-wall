import { useMemo, useState } from 'react';
import { catalogFrameItem, groupCatalog, type CatalogFrame } from '../doc/frameCatalog';
import { inventoryRows } from '../doc/inventory';
import { inventory } from '../doc/inventoryData';
import { FrameTile, type CatalogEntry } from './FrameTile';

type Show = 'all' | 'flagged' | 'not-drawn';

const rows = inventoryRows(inventory);
const drawings = new Map(rows.map((row) => [row, catalogFrameItem(row)] as const));
const retailers = [...new Set(rows.map((r) => r.retailer))];

function entryOf(row: CatalogFrame): CatalogEntry {
  const drawing = drawings.get(row);
  if (drawing === undefined) throw new Error(`Line ${row.line} was never drawn`);
  return { row, drawing };
}

function shown(entry: CatalogEntry, show: Show): boolean {
  if (show === 'all') return true;
  if (show === 'not-drawn') return !entry.drawing.ok;
  return entry.drawing.ok && entry.drawing.flags.length > 0;
}

const selectClass = 'h-7 rounded-md border bg-background px-2 text-sm';

/**
 * QA for the retailer frame list (`items/frameInventory.json`): every row drawn as the planner
 * would draw it, by retailer and product, all at one scale. Reached at `#/frames` only.
 */
export function FramesPage() {
  const [retailer, setRetailer] = useState('all');
  const [show, setShow] = useState<Show>('all');
  const [scale, setScale] = useState(6);

  const groups = useMemo(() => {
    const kept = rows.filter((row) => (retailer === 'all' || row.retailer === retailer) && shown(entryOf(row), show));
    return groupCatalog(kept);
  }, [retailer, show]);

  const all = rows.map(entryOf);
  const drawn = all.filter((e) => e.drawing.ok).length;
  const flagged = all.filter((e) => shown(e, 'flagged')).length;
  const showing = groups.reduce((n, g) => n + g.count, 0);

  return (
    <main className="mx-auto max-w-[1600px] p-6">
      <header className="sticky top-0 z-10 -mx-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-b bg-background px-6 py-3">
        <h1 className="text-lg font-semibold">Frame inventory</h1>
        <p data-testid="frame-counts" className="text-sm text-muted-foreground">
          {rows.length} frames · {drawn} drawn · {rows.length - drawn} not drawn · {flagged} flagged
          {showing !== rows.length && ` · showing ${showing}`}
        </p>
        <label className="ml-auto flex items-center gap-2 text-sm">
          Retailer
          <select className={selectClass} value={retailer} onChange={(e) => setRetailer(e.target.value)}>
            <option value="all">All</option>
            {retailers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Show
          <select className={selectClass} value={show} onChange={(e) => setShow(e.target.value as Show)}>
            <option value="all">All</option>
            <option value="flagged">Flagged</option>
            <option value="not-drawn">Not drawn</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Scale
          <input type="range" min={3} max={16} step={1} value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          <span className="w-16 text-muted-foreground tabular-nums">{scale} px/in</span>
        </label>
      </header>

      {groups.length === 0 && <p className="py-10 text-sm text-muted-foreground">No frames match.</p>}

      {groups.map((group) => (
        <section key={group.retailer} data-testid="frame-retailer" className="pt-8">
          <h2 className="text-base font-semibold">
            {group.retailer} <span className="font-normal text-muted-foreground">({group.count})</span>
          </h2>
          {group.products.map((product) => (
            <div key={`${product.product}|${product.finish}`} data-testid="frame-product" className="border-b py-5">
              <h3 className="mb-3 text-sm font-medium">
                {product.product}
                <span className="font-normal text-muted-foreground"> · {product.finish === '' ? 'No finish listed' : product.finish}</span>
              </h3>
              <div className="flex flex-wrap items-start gap-x-6 gap-y-5">
                {product.frames.map((row) => (
                  <FrameTile key={row.line} entry={entryOf(row)} scale={scale} />
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
