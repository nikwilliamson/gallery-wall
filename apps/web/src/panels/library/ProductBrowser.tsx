import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCatalogStatus } from '../../app/useCatalog';
import { describeFilter, filteredProducts, sortProducts, type CatalogEntry } from '../../doc/catalog';
import { wallFinishes } from '../../doc/product';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { Callout } from '../../ui/Callout';
import { activeFilterCount, CatalogFilters, clearedFilters } from './CatalogFilters';
import { ProductList } from './ProductList';

/** What a size chip does when it is clicked or dragged. */
export interface ChipProps {
  onClick?(e: MouseEvent<HTMLElement>): void;
  onPointerDown?(e: PointerEvent<HTMLElement>): void;
  onPointerMove?(e: PointerEvent<HTMLElement>): void;
  onPointerUp?(e: PointerEvent<HTMLElement>): void;
  onPointerCancel?(e: PointerEvent<HTMLElement>): void;
}

/** The list is never shorter than this: on a short window the library scrolls to show it whole. */
const LIST_MIN_PX = 240;
const LIST_MAX_PX = 560;
/** Left under the list when it is fitted to the library, so the next group's heading shows there is more below. */
const LIST_ROOM_BELOW_PX = 34;

/** The nearest ancestor that scrolls vertically. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at !== null; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if (overflowY === 'auto' || overflowY === 'scroll') return at;
  }
  return null;
}

/**
 * How tall the list can be and still fit the scrolling box it sits in, from where it starts
 * in that box: what is left under it, within the limits. Measured again when the box or what
 * is above the list (`above`, the search and the filters) changes size.
 */
function useFittedHeight(list: RefObject<HTMLElement | null>, above: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(LIST_MIN_PX);
  useLayoutEffect(() => {
    const el = list.current;
    const box = el === null ? null : scrollParent(el);
    if (el === null || box === null) return;
    const measure = (): void => {
      const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const room = box.clientHeight - top - LIST_ROOM_BELOW_PX;
      setHeight(Math.round(Math.min(LIST_MAX_PX, Math.max(LIST_MIN_PX, room))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (above.current !== null) observer.observe(above.current);
    return () => observer.disconnect();
  }, [list, above]);
  return height;
}

function SearchBox({ id }: { id: string }) {
  const text = useUiStore((s) => s.catalogFilter.text);
  const setText = (next: string): void => {
    const filter = uiStore.getState().catalogFilter;
    uiStore.getState().setCatalogFilter({ ...filter, text: next });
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
        <button
          type="button"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => {
            setText('');
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** A box the list's height, holding a sentence in its place: loading, failed, nothing found. */
function ListPlaceholder({ height, children }: { height: number; children: ReactNode }) {
  return (
    <div className="-mx-3 flex flex-col items-center justify-center gap-3 border-y px-6 text-center" style={{ height }}>
      {children}
    </div>
  );
}

/**
 * The retailers' frames: a search box, the filters folded under a button that says how
 * many are on, a sentence saying what is shown, and the products as a windowed list of
 * tiles whose size chips hand out the frame (`chipProps`). Products already on the wall
 * come first, then those in a finish the wall has, then the cheapest (`sortProducts`): the
 * wall is read when the list is made (a new search, filter or wall), not on every edit, so
 * the list does not reorder under the pointer as frames are added from it.
 */
export function ProductBrowser({ chipProps, idPrefix }: { chipProps: (entry: CatalogEntry) => ChipProps; idPrefix: string }) {
  const { status, catalog, retry } = useCatalogStatus();
  const filter = useUiStore((s) => s.catalogFilter);
  const orientation = useUiStore((s) => s.libraryOrientation);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const wallId = useDocStore((s) => s.doc.id);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const above = useRef<HTMLDivElement>(null);
  const listTop = useRef<HTMLDivElement>(null);
  const height = useFittedHeight(listTop, above);

  const products = useMemo(
    () => (catalog === null ? [] : sortProducts(filteredProducts(catalog, filter), wallFinishes(docStore.getState().doc))),
    // The wall's id stands for the wall: a different wall sorts afresh, edits to this one do not.
    [catalog, filter, wallId],
  );
  const on = activeFilterCount(filter);
  const filtersId = `${idPrefix}-filters`;

  let body: ReactNode;
  if (catalog === null) {
    body =
      status === 'failed' ? (
        <ListPlaceholder height={height}>
          <Callout role="alert" className="flex w-full flex-col items-center gap-2 rounded-lg px-3 py-3 text-[13px]">
            <p>The frame list did not load.</p>
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </Callout>
        </ListPlaceholder>
      ) : (
        <ListPlaceholder height={height}>
          <p role="status" className="text-[13px] text-muted-foreground">
            Loading frames…
          </p>
        </ListPlaceholder>
      );
  } else if (products.length === 0) {
    body = (
      <ListPlaceholder height={height}>
        <p className="text-[13px] text-muted-foreground">No frames match. Clear a filter or change the search.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => uiStore.getState().setCatalogFilter(on > 0 ? clearedFilters(filter) : { ...filter, text: '' })}
        >
          {on > 0 ? 'Clear filters' : 'Clear search'}
        </Button>
      </ListPlaceholder>
    );
  } else {
    body = <ProductList products={products} height={height} orientation={orientation} unit={unit} chipProps={chipProps} />;
  }

  return (
    <div data-part="product-browser" className="flex flex-col px-3">
      <div ref={above} className="flex flex-col gap-2 pb-2">
        <div className="flex items-center gap-1.5">
          <SearchBox id={`${idPrefix}-search`} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={filtersOpen}
            aria-controls={filtersOpen ? filtersId : undefined}
            // "Filters, 2 on" to a screen reader; to the eye, the count is a badge. The space after
            // "Filters" keeps the words seen ("Filters 2") inside the name heard.
            aria-label={on > 0 ? `Filters, ${on} on` : undefined}
            disabled={catalog === null}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal aria-hidden />
            Filters{' '}
            {on > 0 && (
              <span className="min-w-4 rounded-full bg-foreground px-1 text-center text-[11px] leading-4 font-semibold text-background tabular-nums">{on}</span>
            )}
          </Button>
        </div>
        {filtersOpen && catalog !== null && (
          // Full width, as a band of its own: two columns of options need every pixel the panel has.
          <div id={filtersId} className="-mx-3 border-y bg-muted/30 px-3 pt-2.5 pb-3">
            <CatalogFilters catalog={catalog} idPrefix={idPrefix} />
          </div>
        )}
        <p aria-live="polite" className="min-h-4 text-xs leading-4 text-muted-foreground">
          {catalog === null ? '' : describeFilter(filter, products.length)}
        </p>
      </div>
      <div ref={listTop}>{body}</div>
    </div>
  );
}
