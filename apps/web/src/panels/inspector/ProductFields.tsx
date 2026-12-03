import { Check, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useCatalogStatus } from '../../app/useCatalog';
import { entriesOfSize, formatPrice, sizeKey, type CatalogEntry } from '../../doc/catalog';
import { orientationOf } from '../../doc/framing';
import { productLink, sharedListingNote, soldSizeLine, swapRows } from '../../doc/product';
import { entryPrices, finishLabel, finishName, productPrices } from '../../doc/productPicker';
import type { FrameItem, ItemId, ProductRef } from '../../doc/types';
import { swapProduct } from '../../store/actions/products';
import { docStore } from '../../store/useDocStore';
import { SELECTED_ROW } from '../../ui/states';
import { ENTRY } from '../library/entryStyle';
import { FinishDisc, FinishSwatch, FrameThumb, Price } from '../library/ProductParts';
import { Section } from './fields';

/** The most height of other frames shown before the list scrolls: a row is about 40px, so this leaves the next one half in view. */
const OPTIONS_MAX_HEIGHT = 'max-h-[15.5rem]';

/** `retailer · Finish`, or the retailer alone for a product the list gives no finish. */
const retailerAndFinish = (retailer: string, finish: string): string => (finishName(finish) === '' ? retailer : `${retailer} · ${finishLabel(finish)}`);

/** The name a swap choice is announced by: `CB2 · Abel Brass Picture Frame · Brass · $63`. */
function optionName(entry: CatalogEntry): string {
  const { retailer, product, finish } = entry.row;
  const price = entry.priceCents === null ? 'No price' : formatPrice(entry.priceCents);
  // The finish as the row shows it, so the visible words are in the name.
  return [retailer, product, ...(finishName(finish) === '' ? [] : [finishLabel(finish)]), price].join(' · ');
}

/** A price as the swap list and the section show it: a listing shared with other finishes gives only what it sells for now, since its regular price is the listing's, not this finish's. */
function priceOf(entry: CatalogEntry): { now: string | null; was: string | null } {
  const { now, was } = entryPrices(entry);
  return { now, was: entry.sharedListing ? null : was };
}

/** The name, with a tick when it is the product this frame is, over what a row says about itself. */
function RowText({ name, current, children }: { name: string; current: boolean; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col text-xs leading-4">
      <span className="flex items-center gap-1.5">
        <span title={name} className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
          {name}
        </span>
        {current && <Check aria-hidden className="size-3.5 shrink-0 text-foreground" strokeWidth={2.5} />}
      </span>
      {children}
    </span>
  );
}

/** A product with one finish at this size: the whole row swaps the frame to it. */
function OneFinishRow({ entry, current, onChoose }: { entry: CatalogEntry; current: boolean; onChoose: (entry: CatalogEntry) => void }) {
  const { now, was } = priceOf(entry);
  return (
    <li className={current ? `rounded-md ${SELECTED_ROW}` : undefined}>
      <button
        type="button"
        // Named by what it shows (name, retailer and finish, price): a name of other words in another order fails "label in name".
        aria-current={current ? 'true' : undefined}
        // Not `disabled`: pressing a choice makes it the current one, and focus must stay where the person put it.
        aria-disabled={current || undefined}
        data-option={entry.id}
        onClick={() => {
          if (!current) onChoose(entry);
        }}
        className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${ENTRY} ${current ? 'cursor-default hover:bg-transparent' : ''}`}
      >
        <FinishDisc color={entry.item.frameColor} />
        {/* The name has the whole width; the price shares the second line, so a long name is not cut for it. */}
        <RowText name={entry.row.product} current={current}>
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{retailerAndFinish(entry.row.retailer, entry.row.finish)}</span>
            <Price now={now} was={was} shared={entry.sharedListing} />
          </span>
        </RowText>
      </button>
    </li>
  );
}

/**
 * A product with several finishes at this size: its name and what it sells for, and a swatch
 * for each finish (the picker's), each of which swaps the frame to that finish. Arrow keys move
 * between the swatches without choosing; Enter or Space chooses.
 */
function FinishesRow({ entries, current, onChoose }: { entries: readonly CatalogEntry[]; current: string | null; onChoose: (entry: CatalogEntry) => void }) {
  const first = entries[0] as CatalogEntry;
  const shared = entries.some((e) => e.sharedListing);
  const prices = productPrices(entries);
  const stop = Math.max(0, entries.findIndex((e) => e.id === current));
  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    const keys: Record<string, (at: number, n: number) => number> = {
      ArrowRight: (at, n) => Math.min(n - 1, at + 1),
      ArrowDown: (at, n) => Math.min(n - 1, at + 1),
      ArrowLeft: (at) => Math.max(0, at - 1),
      ArrowUp: (at) => Math.max(0, at - 1),
      Home: () => 0,
      End: (_, n) => n - 1,
    };
    const go = keys[e.key];
    if (go === undefined) return;
    const swatches = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
    const at = swatches.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    e.stopPropagation();
    swatches[go(at, swatches.length)]?.focus();
  };
  return (
    <li className={current !== null ? `rounded-md ${SELECTED_ROW}` : undefined}>
      <div className="flex flex-col gap-1 px-2 py-1.5">
        <RowText name={first.row.product} current={current !== null}>
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {first.row.retailer} · {entries.length} finishes
            </span>
            <Price now={prices.now} was={shared ? null : prices.was} sale={shared ? false : prices.sale} shared={shared} />
          </span>
        </RowText>
        <div role="radiogroup" aria-label={`${first.row.product}, finish`} className="-ml-1 flex flex-wrap gap-1" onKeyDown={move}>
          {entries.map((e, i) => {
            const label = finishLabel(e.row.finish) || first.row.product;
            return (
              <FinishSwatch
                key={e.id}
                disc={e.item.frameColor}
                aria-checked={e.id === current}
                aria-posinset={i + 1}
                aria-setsize={entries.length}
                aria-label={optionName(e)}
                title={label}
                tabIndex={i === stop ? 0 : -1}
                data-option={e.id}
                onClick={() => {
                  if (e.id !== current) onChoose(e);
                }}
              />
            );
          })}
        </div>
      </div>
    </li>
  );
}

/** What stands in for the list of other frames while there is not one. */
function OtherFramesNote({ status, retry }: { status: string; retry: () => void }) {
  if (status === 'failed') {
    return (
      <div role="alert" className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>The frame list did not load.</span>
        <Button type="button" variant="outline" size="sm" onClick={retry}>
          Retry
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="text-xs text-muted-foreground">
      Loading other frames…
    </p>
  );
}

/** The list of other frames, scrolling inside its own box, with a soft fade at the bottom edge while there is more below. */
function ScrollBox({ id, children }: { id: string; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback((): void => {
    const el = list.current;
    if (el !== null) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
  }, []);
  useLayoutEffect(measure);
  return (
    <div className="relative -mx-1.5">
      <ul ref={list} id={id} aria-label="Other frames this size" onScroll={measure} className={`flex flex-col overflow-y-auto overscroll-contain ${OPTIONS_MAX_HEIGHT}`}>
        {children}
      </ul>
      {more && <span aria-hidden data-part="fade" className="pointer-events-none absolute inset-x-0 bottom-0 h-8 rounded-b-md bg-linear-to-t from-background to-transparent" />}
    </div>
  );
}

/**
 * The product a frame is: its picture, name, retailer and finish, the size it is sold as,
 * its price and the retailer's page, and a disclosure of the other frames of this size to
 * swap to, a row for each product with its finishes as swatches (`swapProduct`: the position,
 * turn, lock, owned mark, group, shelf and stacking all stay). Everything it says is what the
 * frame saved (`ProductRef`), so a product that has left the list still shows; the catalogue
 * adds the sale price, how the size is said and the choices.
 */
export function ProductFields({ item, product }: { item: FrameItem; product: ProductRef }) {
  const { status, catalog, retry } = useCatalogStatus();
  const listId = useId();
  const [open, setOpen] = useState(false);
  // The list keeps the order it had when it was opened, so choosing one never moves the rest under the hand.
  const [anchor, setAnchor] = useState(product);
  const [said, setSaid] = useState('');

  const entry = catalog?.byId.get(product.id);
  const key = sizeKey(item.rect.w, item.rect.h);
  // Which catalogue product each entry is of: the rows are products, and a name can be two (`Catalog.products`).
  const productOf = useMemo(() => new Map((catalog?.products ?? []).flatMap((p) => p.entries.map((e) => [e.id, p.key] as const))), [catalog]);
  const rows = useMemo(
    () => (catalog === null ? [] : swapRows(entriesOfSize(catalog.entries, key), anchor, (e) => productOf.get(e.id) ?? e.lineKey)),
    [catalog, key, anchor, productOf],
  );
  // The sale price is the list's: shown only while the list still has the price the frame saved, and not for a listing shared with other finishes.
  const prices =
    entry !== undefined && entry.priceCents === product.priceCents
      ? priceOf(entry)
      : { now: product.priceCents === null ? null : formatPrice(product.priceCents), was: null };
  // The tint of the picture is the product's, as in the picker.
  const productKey = productOf.get(product.id) ?? `${product.retailer}\u0000${product.product}`;
  const orientation = orientationOf(item.rect);
  const link = productLink(product);
  const note = sharedListingNote(product);
  const others = rows.reduce((n, r) => n + r.entries.filter((e) => e.id !== product.id).length, 0);
  const Chevron = open ? ChevronDown : ChevronRight;

  const choose = (next: CatalogEntry): void => {
    if (swapProduct(docStore, item.id, next)) setSaid(`Now ${next.row.product}${finishName(next.row.finish) === '' ? '' : `, ${finishName(next.row.finish)}`}`);
  };

  return (
    <Section title="Product" className="border-b">
      <div data-testid="product-fields" className="flex gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center">
          <FrameThumb w={item.rect.w} h={item.rect.h} frameColor={item.frameColor} matColor={item.mat?.color ?? null} artKey={productKey} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col text-xs leading-4">
          <span data-part="product-name" title={product.product} className="line-clamp-3 text-[13px] leading-4 font-medium break-words text-foreground">
            {product.product}
          </span>
          <span data-part="product-meta" className="text-muted-foreground">
            {retailerAndFinish(product.retailer, product.finish)}
          </span>
          <span data-part="product-size" className="text-muted-foreground">
            {soldSizeLine(product, entry, orientation)}
          </span>
          <span className="mt-0.5">
            <Price now={prices.now} was={prices.was} shared={product.sharedListing === true} />
          </span>
        </div>
      </div>
      {link !== null && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          View at {product.retailer}
          <ExternalLink aria-hidden className="size-3 text-muted-foreground" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
      {note !== null && (
        <p data-testid="shared-listing-note" className="text-xs text-muted-foreground">
          {note}
        </p>
      )}
      {catalog !== null && entry === undefined && (
        <p data-testid="product-gone-note" className="text-xs text-muted-foreground">
          This product is no longer in the frame list.
        </p>
      )}
      {catalog === null ? (
        <OtherFramesNote status={status} retry={retry} />
      ) : others === 0 ? (
        <p data-testid="no-other-frames" className="text-xs text-muted-foreground">
          No other frames come in this size.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => {
              if (!open) setAnchor(product);
              setOpen(!open);
            }}
            className="-ml-1 flex items-center gap-1 self-start rounded-sm text-left text-[13px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            Other frames this size
            <span className="font-normal text-muted-foreground tabular-nums">{others}</span>
          </button>
          {open && (
            <ScrollBox id={listId}>
              {rows.map((row) =>
                row.entries.length === 1 ? (
                  <OneFinishRow key={row.key} entry={row.entries[0] as CatalogEntry} current={row.entries[0]?.id === product.id} onChoose={choose} />
                ) : (
                  <FinishesRow key={row.key} entries={row.entries} current={row.entries.find((e) => e.id === product.id)?.id ?? null} onChoose={choose} />
                ),
              )}
            </ScrollBox>
          )}
        </div>
      )}
      <p data-testid="product-edit-note" className="text-xs text-muted-foreground">
        Changing the size, moulding, colour or mat makes this your own frame.
      </p>
      <p role="status" className="sr-only">
        {said}
      </p>
    </Section>
  );
}

/**
 * The name of the product a frame has just stopped being, while that is news: set when an edit
 * drops the product from the frame being looked at, cleared when the product comes back (an
 * undo) or another piece is selected. UI state only: it is never in the document.
 */
export function useUnlinkedFrom(id: ItemId, product: ProductRef | undefined): string | null {
  const [seen, setSeen] = useState<{ id: ItemId; productId: string | undefined; name: string | undefined; lost: string | null }>({
    id,
    productId: product?.id,
    name: product?.product,
    lost: null,
  });
  if (seen.id !== id) setSeen({ id, productId: product?.id, name: product?.product, lost: null });
  else if (seen.productId !== product?.id) {
    // Gone: say which. Anything else (another product swapped in, the product back) is nothing to report.
    setSeen({ id, productId: product?.id, name: product?.product, lost: product === undefined ? (seen.name ?? null) : null });
  }
  return seen.id === id ? seen.lost : null;
}

/** Where the Product section was: one quiet line saying the frame is no longer linked, and how to get it back. */
export function UnlinkedNote({ product }: { product: string }) {
  return (
    <div data-testid="unlinked-note" role="status" className="border-b p-3 text-xs text-muted-foreground">
      No longer linked to {product}. Undo to restore.
    </div>
  );
}
