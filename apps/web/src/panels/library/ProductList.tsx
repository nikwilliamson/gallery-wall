import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatPrice, type CatalogEntry, type CatalogProduct } from '../../doc/catalog';
import { formatDocSize } from '../../doc/display';
import { oriented, resolveColor, type Orientation } from '../../doc/framing';
import type { UnitSystem } from '../../doc/types';
import { productTileHeight, tileOffsets, windowRange } from '../../doc/windowRange';
import { artTint } from '../../canvas/items/artTint';
import { canvasTheme } from '../../canvas/theme';
import { PieceThumb } from '../../ui/PieceThumb';
import { ENTRY } from './entryStyle';
import type { ChipProps } from './ProductBrowser';

/** How far past the visible part of the list tiles are kept rendered, above and below: Tab and a quick scroll find them there. */
const OVERSCAN_PX = 400;
/** A size chip is never narrower than this; the row's width decides how many fit. */
const CHIP_MIN_PX = 72;
/** Between chips, across and down (the down gap is part of `CHIP_ROW_PX`). */
const CHIP_GAP_PX = 4;
/** A tile's padding at each side (`px-3`). */
const TILE_PAD_X_PX = 12;
/** The picture's longer side. */
const THUMB_LONG_PX = 38;

/** How many chips fit on a row of a tile in a list `width` pixels wide. */
export function chipsPerRowFor(width: number): number {
  return Math.max(1, Math.floor((width - 2 * TILE_PAD_X_PX + CHIP_GAP_PX) / (CHIP_MIN_PX + CHIP_GAP_PX)));
}

/** A price or a price range: `$40`, `$40-$63`, `No price`. */
export function priceRangeText(min: number | null, max: number | null): string {
  if (min === null || max === null) return 'No price';
  return min === max ? formatPrice(min) : `${formatPrice(min)}-${formatPrice(max)}`;
}

const entryPrice = (entry: CatalogEntry): string => (entry.priceCents === null ? 'No price' : formatPrice(entry.priceCents));

/** The product in its own frame and mat colours, its smallest size's shape, turned with the library. */
function ProductThumb({ product, orientation }: { product: CatalogProduct; orientation: Orientation }) {
  const first = product.entries[0];
  if (first === undefined) return null;
  const { item } = first;
  const size = oriented(item.rect, orientation);
  const scale = THUMB_LONG_PX / Math.max(size.w, size.h);
  const art = artTint(product.key, canvasTheme.artTints);
  return (
    <PieceThumb
      w={Math.max(4, Math.round(size.w * scale))}
      h={Math.max(4, Math.round(size.h * scale))}
      // No mat: the picture comes right up to the frame.
      look={{ kind: 'frame', frame: resolveColor(item.frameColor), mat: item.mat === null ? art : resolveColor(item.mat.color), art }}
    />
  );
}

interface TileProps {
  product: CatalogProduct;
  position: number;
  count: number;
  height: number;
  chipsPerRow: number;
  orientation: Orientation;
  unit: UnitSystem;
  chipProps: (entry: CatalogEntry) => ChipProps;
  onChipFocus: (chip: HTMLElement) => void;
}

function ProductTile({ product, position, count, height, chipsPerRow, orientation, unit, chipProps, onChipFocus }: TileProps) {
  const price = priceRangeText(product.minPriceCents, product.maxPriceCents);
  const finish = product.finish.trim();
  return (
    <div
      role="listitem"
      data-testid="product-tile"
      data-family={product.family}
      aria-setsize={count}
      aria-posinset={position}
      className="box-border flex flex-col border-b px-3 pt-2.5"
      style={{ height }}
    >
      <div className="flex h-12 items-center gap-2.5">
        <span className="flex h-12 w-10 shrink-0 items-center justify-center">
          <ProductThumb product={product} orientation={orientation} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span data-part="name" title={product.product} className="line-clamp-2 text-[13px] leading-4 font-medium text-foreground">
            {product.product}
          </span>
          <span className="flex items-baseline gap-2 text-xs leading-4 text-muted-foreground">
            <span className="min-w-0 flex-1 truncate" title={finish === '' ? product.retailer : `${product.retailer}, ${finish}`}>
              <span data-part="retailer">{product.retailer}</span>
              {finish !== '' && (
                <>
                  {' · '}
                  <span data-part="finish">{finish}</span>
                </>
              )}
            </span>
            <span data-part="price" className="shrink-0 tabular-nums">
              {price}
            </span>
          </span>
        </div>
      </div>
      <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${chipsPerRow}, minmax(0, 1fr))` }}>
        {product.entries.map((entry) => {
          const outer = oriented(entry.item.rect, orientation);
          const each = entryPrice(entry);
          return (
            <button
              key={entry.id}
              type="button"
              data-product-size={entry.id}
              aria-label={`${product.product}, ${entry.row.sizeLabel}, ${each}`}
              title={`${entry.row.sizeLabel} frame, ${formatDocSize(outer.w, outer.h, unit)} outside, ${each}`}
              className={`h-6 min-w-0 cursor-grab truncate rounded-md bg-muted/50 px-1.5 text-xs text-muted-foreground tabular-nums hover:text-foreground active:cursor-grabbing active:bg-muted ${ENTRY}`}
              onFocus={(e) => onChipFocus(e.currentTarget)}
              {...chipProps(entry)}
            >
              {entry.row.sizeLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The products as a windowed list: one tile each (picture, name, retailer, finish, price,
 * a chip per size), in a box `height` pixels tall that scrolls on its own. Only the tiles
 * near the part scrolled into view are rendered; spacers keep the scrollbar honest. Tile
 * heights are known before they render (`productTileHeight`), from how many chips fit on a
 * row at the list's width. A new set of products starts at the top.
 */
export function ProductList({
  products,
  height,
  orientation,
  unit,
  chipProps,
}: {
  products: readonly CatalogProduct[];
  height: number;
  orientation: Orientation;
  unit: UnitSystem;
  chipProps: (entry: CatalogEntry) => ChipProps;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Another search or filter: back to the top of the new list.
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
    setScrollTop(0);
  }, [products]);

  /**
   * Tab walks the whole list: the chip it lands on comes into view, and the window is moved
   * to where that left the list at once, not at the next scroll event, so the tiles past the
   * chip are there before the next Tab looks for them.
   */
  const onChipFocus = (chip: HTMLElement): void => {
    chip.scrollIntoView({ block: 'nearest' });
    if (scroller.current !== null) setScrollTop(scroller.current.scrollTop);
  };

  const chipsPerRow = chipsPerRowFor(width);
  const offsets = useMemo(() => tileOffsets(products.map((p) => productTileHeight(p.entries.length, chipsPerRow))), [products, chipsPerRow]);
  const { start, end } = windowRange(offsets, scrollTop, height, OVERSCAN_PX);
  const total = offsets[offsets.length - 1] ?? 0;

  return (
    <div
      ref={scroller}
      data-part="product-list"
      // The box is closed top and bottom; the last tile's own rule would double the bottom one.
      className="-mx-3 overflow-y-auto border-y [&_[role=listitem]:last-child]:border-b-0"
      style={{ height }}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <div aria-hidden style={{ height: offsets[start] ?? 0 }} />
      <div role="list" aria-label="Real frames">
        {products.slice(start, end).map((product, i) => (
          <ProductTile
            key={product.key}
            product={product}
            position={start + i + 1}
            count={products.length}
            height={(offsets[start + i + 1] ?? 0) - (offsets[start + i] ?? 0)}
            chipsPerRow={chipsPerRow}
            orientation={orientation}
            unit={unit}
            chipProps={chipProps}
            onChipFocus={onChipFocus}
          />
        ))}
      </div>
      <div aria-hidden style={{ height: total - (offsets[end] ?? total) }} />
    </div>
  );
}
