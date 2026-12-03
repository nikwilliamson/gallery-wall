import { Check, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useCatalogStatus } from '../../app/useCatalog';
import { entriesOfSize, formatPrice, sizeKey, type CatalogEntry } from '../../doc/catalog';
import { orientationOf } from '../../doc/framing';
import { productLink, sharedListingNote, swapOptions } from '../../doc/product';
import { chipLabel, entryPrices, finishName } from '../../doc/productPicker';
import type { FrameItem, ProductRef } from '../../doc/types';
import { swapProduct } from '../../store/actions/products';
import { docStore } from '../../store/useDocStore';
import { ENTRY } from '../library/entryStyle';
import { FinishDisc, FrameThumb, Price } from '../library/ProductParts';
import { SELECTED_ROW } from '../../ui/states';
import { Section } from './fields';

/** The most rows of other frames shown before the list scrolls: a row is 40px, so this leaves the next one half in view. */
const OPTIONS_MAX_HEIGHT = 'max-h-[15.5rem]';

/** `retailer · finish`, or the retailer alone for a product the list gives no finish. */
const retailerAndFinish = (retailer: string, finish: string): string => {
  const named = finishName(finish);
  return named === '' ? retailer : `${retailer} · ${named}`;
};

/** The name a swap choice is announced by: `CB2 · Abel Brass Picture Frame · Brass · $63`. */
function optionName(entry: CatalogEntry): string {
  const { retailer, product, finish } = entry.row;
  const named = finishName(finish);
  const price = entry.priceCents === null ? 'No price' : formatPrice(entry.priceCents);
  return [retailer, product, ...(named === '' ? [] : [named]), price].join(' · ');
}

/** One other frame of this size: its finish as a disc, its name, retailer and finish, and its price. */
function Option({ entry, current, onChoose }: { entry: CatalogEntry; current: boolean; onChoose: () => void }) {
  const { now, was } = entryPrices(entry);
  return (
    // The current choice is the selected row of the list; its button has no hover of its own over that.
    <li className={current ? `rounded-md ${SELECTED_ROW}` : undefined}>
      <button
        type="button"
        aria-label={optionName(entry)}
        aria-current={current ? 'true' : undefined}
        // Not `disabled`: pressing a choice makes it the current one, and focus must stay where the person put it.
        aria-disabled={current || undefined}
        data-option={entry.id}
        onClick={() => {
          if (!current) onChoose();
        }}
        className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${ENTRY} ${current ? 'cursor-default hover:bg-transparent' : ''}`}
      >
        <FinishDisc color={entry.item.frameColor} />
        {/* The name has the whole width; the price shares the second line, so a long name is not cut for it. */}
        <span className="flex min-w-0 flex-1 flex-col text-xs leading-4">
          <span className="flex items-center gap-1.5">
            <span title={entry.row.product} className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
              {entry.row.product}
            </span>
            {current && <Check aria-hidden className="size-3.5 shrink-0 text-foreground" strokeWidth={2.5} />}
          </span>
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{retailerAndFinish(entry.row.retailer, entry.row.finish)}</span>
            <Price now={now} was={was} shared={entry.sharedListing} />
          </span>
        </span>
      </button>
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

/**
 * The product a frame is: its picture, name, retailer and finish, the size it is sold as,
 * its price and the retailer's page, and a disclosure of the other frames of this size to
 * swap to (`swapProduct`: the position, turn, lock and owned mark stay). Everything it says
 * is what the frame saved (`ProductRef`), so a product that has left the list still shows;
 * the catalogue adds the sale price and the choices.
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
  const options = useMemo(() => (catalog === null ? [] : swapOptions(entriesOfSize(catalog.entries, key), anchor)), [catalog, key, anchor]);
  // The sale price is the list's: shown only while the list still has the price the frame saved.
  const prices = entry !== undefined && entry.priceCents === product.priceCents ? entryPrices(entry) : { now: product.priceCents === null ? null : formatPrice(product.priceCents), was: null };
  // The tint of the picture is the product's, as in the picker.
  const productKey = useMemo(() => catalog?.products.find((p) => p.entries.some((e) => e.id === product.id))?.key ?? `${product.retailer}\u0000${product.product}`, [catalog, product.id, product.retailer, product.product]);
  const size = orientationOf(item.rect);
  const note = sharedListingNote(product);
  const others = options.filter((o) => o.id !== product.id).length;
  const Chevron = open ? ChevronDown : ChevronRight;

  const choose = (next: CatalogEntry): void => {
    if (swapProduct(docStore, item.id, next)) setSaid(`Now ${next.row.product}${finishName(next.row.finish) === '' ? '' : `, ${finishName(next.row.finish)}`}`);
  };

  return (
    <Section title="Product">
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
            Sold as {chipLabel(product.sizeLabel, size)}
          </span>
          <span className="mt-0.5">
            <Price now={prices.now} was={prices.was} shared={product.sharedListing === true} />
          </span>
        </div>
      </div>
      <a
        href={productLink(product)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        View at {product.retailer}
        <ExternalLink aria-hidden className="size-3 text-muted-foreground" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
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
            <ul id={listId} aria-label="Other frames this size" className={`-mx-1.5 flex flex-col overflow-y-auto overscroll-contain ${OPTIONS_MAX_HEIGHT}`}>
              {options.map((o) => (
                <Option key={o.id} entry={o} current={o.id === product.id} onChoose={() => choose(o)} />
              ))}
            </ul>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
    </Section>
  );
}
