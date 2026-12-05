import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useCatalogStatus } from '../../app/useCatalog';
import { filteredProducts, sortProducts, type CatalogEntry } from '../../doc/catalog';
import type { ColorFamily } from '../../doc/colorFamilies';
import type { Orientation } from '../../doc/framing';
import { wallFinishes } from '../../doc/product';
import { activeFilterCount, clearedFilters, countLine, effectiveFilter } from '../../doc/productPicker';
import type { GalleryItem, ItemId } from '../../doc/types';
import { docStore, useDocStore } from '../../store/useDocStore';
import { useUiStore } from '../../store/useUiStore';
import { Callout } from '../../ui/Callout';
import { useBrowse, useBrowseNow } from './browseState';
import { CatalogFilters } from './CatalogFilters';
import { ProductList } from './ProductList';
import { scrollParent } from './scrollParent';

/** What a size chip does when it is clicked or dragged. */
export interface ChipProps {
  onClick?(e: MouseEvent<HTMLElement>): void;
  onPointerDown?(e: PointerEvent<HTMLElement>): void;
  onPointerMove?(e: PointerEvent<HTMLElement>): void;
  onPointerUp?(e: PointerEvent<HTMLElement>): void;
  onPointerCancel?(e: PointerEvent<HTMLElement>): void;
}

/** How tall the loading, failed and nothing-found messages stand, so the groups under them do not jump. */
const PLACEHOLDER_PX = 240;

function SearchBox({ id }: { id: string }) {
  const text = useBrowse((s) => s.catalogFilter.text);
  const now = useBrowseNow();
  const setText = (next: string): void => {
    const { catalogFilter, setCatalogFilter } = now();
    setCatalogFilter({ ...catalogFilter, text: next });
  };
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative min-w-0 flex-1">
      <label htmlFor={id} className="sr-only">
        Search frames
      </label>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        id={id}
        type="search"
        placeholder="Search frames"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && text !== '') {
            e.stopPropagation();
            setText('');
          }
        }}
        // Room at the right for the clear button only while there is something to clear, so the placeholder fits beside a Filters button with its count.
        className={`${text === '' ? 'pr-2' : 'pr-7'} pl-7 [&::-webkit-search-cancel-button]:appearance-none`}
      />
      {text !== '' && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => {
            setText('');
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}

/** A box the height of a few tiles, holding a sentence in the list's place: loading, failed, nothing found. */
function ListPlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-3 flex flex-col items-center justify-center gap-3 px-6 text-center" style={{ height: PLACEHOLDER_PX }}>
      {children}
    </div>
  );
}

type Finishes = { readonly productKeys: ReadonlySet<string>; readonly families: ReadonlySet<ColorFamily> };
const finishesKey = (f: Finishes): string => `${[...f.productKeys].sort().join('\u0001')}\u0002${[...f.families].sort().join(',')}`;

/** How many frames of each catalogue entry are on the wall. */
function countOnWall(items: Readonly<Record<ItemId, GalleryItem>>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of Object.values(items)) {
    if (item.type === 'frame' && item.productRef !== undefined) counts.set(item.productRef.id, (counts.get(item.productRef.id) ?? 0) + 1);
  }
  return counts;
}

/**
 * The retailers' frames: a search box and a Filters button (with how many are on) that stick
 * to the top of the library while the list is in view, with a line saying what is shown;
 * the filters in a popover to the right, over the wall, so the results stay in sight and
 * change as they are set; and the products as a windowed list whose size chips hand out the
 * frame (`chipProps`).
 *
 * The pieces step shows it too, in a panel of its own (`orientation` is then its own, the
 * filters open to the left, and only the chosen brand's products are listed, `retailer`).
 *
 * Products already on the wall come first, then those in a finish the wall has, then the
 * cheapest (`sortProducts`). When the wall's finishes change the list is sorted again, but
 * not while the pointer is over it or focus is in it: then it waits until they leave, so
 * nothing moves under the hand.
 */
export function ProductBrowser({
  chipProps,
  idPrefix,
  onOtherPieces,
  orientation: orientationOverride,
  filtersSide = 'right',
  filtersAnchor,
  retailer,
}: {
  chipProps: (entry: CatalogEntry) => ChipProps;
  idPrefix: string;
  /** Which way up the sizes read; the library's own toggle when not given. */
  orientation?: Orientation;
  /** Which side of the list the filters open on: away from the wall's edge the list is next to. */
  filtersSide?: 'left' | 'right';
  /** Given, the filters open clear of this box (the panel the list is in) rather than just beside their button, which sits inside it. */
  filtersAnchor?: RefObject<HTMLElement | null>;
  /** Given, a search that finds nothing offers the pieces that are not retailers' frames. */
  onOtherPieces?: () => void;
  /** Given, only that retailer's products are listed (the pieces step, once a brand is chosen). */
  retailer?: string;
}) {
  const { status, catalog, retry } = useCatalogStatus();
  const stored = useBrowse((s) => s.catalogFilter);
  // A browser for one retailer has no retailer choice: any retailers ticked in its filter are not applied or counted.
  const filter = useMemo(
    () => (retailer === undefined || stored.retailers.length === 0 ? stored : { ...stored, retailers: [] }),
    [stored, retailer],
  );
  const now = useBrowseNow();
  const libraryOrientation = useUiStore((s) => s.libraryOrientation);
  const orientation = orientationOverride ?? libraryOrientation;
  const unit = useDocStore((s) => s.doc.displayUnit);
  const items = useDocStore((s) => s.doc.items);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** How far from the Filters button the popover stands to clear the anchor box: across, and along (so it starts level with the box's top). */
  const [clear, setClear] = useState({ side: 16, align: 0 });
  const sticky = useRef<HTMLDivElement>(null);
  const [stickyPx, setStickyPx] = useState(88);
  const [stuck, setStuck] = useState(false);

  useLayoutEffect(() => {
    const el = sticky.current;
    if (el === null) return;
    // Where the bar sticks and how tall it is: a chip brought into view clears it.
    const measure = (): void => setStickyPx((parseFloat(getComputedStyle(el).top) || 0) + el.offsetHeight);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(el);
    // Once the list has scrolled under the bar, the bar casts a soft shadow, so the cut tile has an edge.
    const box = scrollParent(el);
    const onScroll = (): void => setStuck((box?.scrollTop ?? 0) > 0);
    box?.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      observer.disconnect();
      box?.removeEventListener('scroll', onScroll);
    };
  }, []);

  // The wall's finishes now, and the ones the list is sorted by: they differ only while the list is held.
  const live = useMemo(() => wallFinishes({ ...docStore.getState().doc, items }, catalog), [items, catalog]);
  const [applied, setApplied] = useState(live);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!held && finishesKey(applied) !== finishesKey(live)) setApplied(live);
  }, [held, live, applied]);

  // As applied: a $0 minimum, or limits that cross, filter nothing (`effectiveFilter`).
  const applying = useMemo(() => effectiveFilter(filter), [filter]);
  const products = useMemo(
    () => {
      if (catalog === null) return [];
      const sorted = sortProducts(filteredProducts(catalog, applying), applied);
      return retailer === undefined ? sorted : sorted.filter((p) => p.retailer === retailer);
    },
    [catalog, applying, applied, retailer],
  );
  const onWallById = useMemo(() => countOnWall(items), [items]);
  const finishContext = useMemo(() => ({ families: applying.families, wallFamilies: applied.families }), [applying.families, applied.families]);
  const on = activeFilterCount(filter);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const openFilters = (open: boolean): void => {
    const box = filtersAnchor?.current?.getBoundingClientRect();
    const button = filtersButton.current?.getBoundingClientRect();
    if (open && box !== undefined && button !== undefined) {
      setClear({ side: Math.round(filtersSide === 'left' ? button.left - box.left : box.right - button.right) + 16, align: Math.round(box.top - button.top) });
    }
    setFiltersOpen(open);
  };
  const popover = useRef<HTMLDivElement>(null);

  // While the filters are open, a press on the wall only closes them: it must not place,
  // select or start a drag there. Caught before the canvas hears it, with the click after it.
  useEffect(() => {
    if (!filtersOpen) return;
    let swallowing = false;
    const onWall = (e: Event): boolean => e.target instanceof Element && e.target.closest('[data-testid="canvas"]') !== null;
    const press = (e: Event): void => {
      if (!onWall(e)) return;
      swallowing = true;
      e.stopPropagation();
      e.preventDefault();
      setFiltersOpen(false);
    };
    const rest = (e: Event): void => {
      if (!swallowing) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.type === 'click') swallowing = false;
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('mousedown', rest, true);
    window.addEventListener('pointerup', rest, true);
    window.addEventListener('mouseup', rest, true);
    window.addEventListener('click', rest, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('mousedown', rest, true);
      window.removeEventListener('pointerup', rest, true);
      window.removeEventListener('mouseup', rest, true);
      window.removeEventListener('click', rest, true);
    };
  }, [filtersOpen]);

  let body: ReactNode;
  if (catalog === null) {
    body =
      status === 'failed' ? (
        <ListPlaceholder>
          <Callout role="alert" className="flex w-full flex-col items-center gap-2 rounded-lg px-3 py-3 text-[13px]">
            <p>The frame list did not load.</p>
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </Callout>
        </ListPlaceholder>
      ) : (
        <ListPlaceholder>
          <p role="status" className="text-[13px] text-muted-foreground">
            Loading frames…
          </p>
        </ListPlaceholder>
      );
  } else if (products.length === 0) {
    body = (
      <ListPlaceholder>
        <p className="text-[13px] text-muted-foreground">No frames match. Clear a filter or change the search.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => now().setCatalogFilter(on > 0 ? clearedFilters(filter) : { ...filter, text: '' })}
        >
          {on > 0 ? 'Clear filters' : 'Clear search'}
        </Button>
        {onOtherPieces !== undefined && filter.text.trim() !== '' && (
          <p className="text-xs text-muted-foreground">
            Looking for a mirror, canvas or a custom size? See{' '}
            <button
              type="button"
              onClick={onOtherPieces}
              className="rounded-sm font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Other pieces
            </button>
            .
          </p>
        )}
      </ListPlaceholder>
    );
  } else {
    body = (
      <ProductList
        products={products}
        orientation={orientation}
        unit={unit}
        onWallById={onWallById}
        stickyPx={stickyPx}
        resetKey={filter}
        search={filter.text}
        finishContext={finishContext}
        chipProps={chipProps}
        onHold={setHeld}
      />
    );
  }

  return (
    <div data-part="product-browser" className="flex flex-col px-3">
      <div
        ref={sticky}
        data-part="product-search"
        data-stuck={stuck || undefined}
        className="sticky top-0 z-10 -mx-3 flex flex-col gap-2 border-b bg-background px-3 pb-2 transition-shadow data-stuck:shadow-sm"
      >
        <div className="flex items-center gap-1.5">
          <SearchBox id={`${idPrefix}-search`} />
          {/* Not modal: the list beside it scrolls and its sizes can be added while it is open. */}
          <Popover open={filtersOpen && catalog !== null} onOpenChange={openFilters}>
            <PopoverTrigger asChild>
              <Button
                ref={filtersButton}
                type="button"
                variant="outline"
                size="sm"
                // "Filters, 2 on" to a screen reader; to the eye, the count is a badge. The space after
                // "Filters" keeps the words seen ("Filters 2") inside the name heard.
                aria-label={on > 0 ? `Filters, ${on} on` : undefined}
                disabled={catalog === null}
              >
                <SlidersHorizontal aria-hidden />
                Filters{' '}
                {on > 0 && (
                  <span className="min-w-4 rounded-full bg-foreground px-1 text-center text-[11px] leading-4 font-semibold text-background tabular-nums">{on}</span>
                )}
              </Button>
            </PopoverTrigger>
            {catalog !== null && (
              // Beside the list, over the wall: the list stays in sight and changes as filters are set.
              <PopoverContent
                ref={popover}
                side={filtersSide}
                align="start"
                sideOffset={clear.side}
                alignOffset={clear.align}
                collisionPadding={8}
                aria-label="Filters"
                className="flex flex-col p-0"
                // Working in the list (searching, scrolling, adding a size) leaves the filters open.
                onInteractOutside={(e) => {
                  if (e.target instanceof Element && e.target.closest('[data-part="product-browser"]') !== null) e.preventDefault();
                }}
                // Back to the button when focus was in the filters (Escape, or a click on nothing that takes focus).
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  const at = document.activeElement;
                  if (at === null || at === document.body || popover.current?.contains(at) === true) filtersButton.current?.focus();
                }}
              >
                <div className="p-3">
                  <CatalogFilters catalog={catalog} idPrefix={idPrefix} retailers={retailer === undefined} />
                </div>
                <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t bg-popover py-1.5 pr-1.5 pl-3">
                  <span data-part="filter-count" aria-live="polite" className="text-xs text-muted-foreground tabular-nums">
                    {products.length} {products.length === 1 ? 'product' : 'products'}
                  </span>
                  <Button type="button" variant="ghost" size="sm" disabled={on === 0} onClick={() => now().setCatalogFilter(clearedFilters(filter))}>
                    Clear filters
                  </Button>
                </div>
              </PopoverContent>
            )}
          </Popover>
        </div>
        <p aria-live="polite" data-part="count" className="min-h-4 truncate text-xs leading-4 text-muted-foreground">
          {catalog === null ? '' : countLine(filter, products.length)}
        </p>
      </div>
      {body}
    </div>
  );
}
