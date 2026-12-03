import { Check } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { finishKey, type CatalogEntry, type CatalogFinish, type CatalogProduct, type FinishFamily } from '../../doc/catalog';
import { formatDocSize } from '../../doc/display';
import { oriented, resolveColor, type Orientation } from '../../doc/framing';
import {
  CHIP_KEYS,
  chipLabel,
  chipMove,
  defaultFinish,
  distinctSizes,
  entryPrices,
  finishName,
  outsideText,
  productPrices,
  type ChipAt,
  type ChipKey,
  type SizeChoice,
} from '../../doc/productPicker';
import type { UnitSystem } from '../../doc/types';
import { chipGrid, tileHeight, tileOffsets, tileText, windowRange, type ChipCell, type TileText } from '../../doc/windowRange';
import { artTint } from '../../canvas/items/artTint';
import { canvasTheme } from '../../canvas/theme';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { PieceThumb } from '../../ui/PieceThumb';
import { ENTRY } from './entryStyle';
import type { ChipProps } from './ProductBrowser';
import { scrollParent } from './scrollParent';

/** How far past the part of the library in view tiles are kept rendered, above and below. */
const OVERSCAN_PX = 400;
/** A size chip is never narrower than this; the list's width decides how many columns fit. */
const CHIP_MIN_PX = 72;
/** Between chips, across and down (the down gap is part of `CHIP_ROW_PX`). */
const CHIP_GAP_PX = 4;
/** A tile's padding at each side (`px-3`). */
const TILE_PAD_X_PX = 12;
/** The picture's box (`size-8`) and the gap after it (`gap-2.5`). */
const THUMB_BOX_PX = 32;
const THUMB_GAP_PX = 10;
/** The picture's longer side. */
const THUMB_LONG_PX = 30;
/** Between a one-line name and the price beside it (`gap-2`). */
const NAME_PRICE_GAP_PX = 8;
/** A chip's padding (`px-1.5`). */
const CHIP_PAD_PX = 12;
/** A finish swatch (`size-6`) and the gap between swatches (`gap-1`). */
const SWATCH_PX = 24;
const SWATCH_GAP_PX = 4;
/** Text measured in a canvas is allowed this much over, for what the page sets differently (kerning, tabular figures). */
const SLACK_PX = 4;

/** How many chip columns fit across a list `width` pixels wide. */
export function chipColumnsFor(width: number): number {
  return Math.max(1, Math.floor((width - 2 * TILE_PAD_X_PX + CHIP_GAP_PX) / (CHIP_MIN_PX + CHIP_GAP_PX)));
}

// ── Measuring text before it is drawn ─────────────────────────────

let canvas: HTMLCanvasElement | null = null;
const widths = new Map<string, number>();

/** How wide `text` is set in `font` (a CSS font shorthand), from a canvas, remembered. */
function textWidth(text: string, font: string): number {
  const key = `${font}\u0000${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  canvas ??= document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (ctx === null) return text.length * 7;
  ctx.font = font;
  const w = ctx.measureText(text).width;
  widths.set(key, w);
  return w;
}

/** A number that changes when the page's fonts finish loading, so text is measured again in the real face. */
function useFontsVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    const bump = (): void => {
      if (!live) return;
      widths.clear();
      setVersion((v) => v + 1);
    };
    void document.fonts.ready.then(bump);
    document.fonts.addEventListener('loadingdone', bump);
    return () => {
      live = false;
      document.fonts.removeEventListener('loadingdone', bump);
    };
  }, []);
  return version;
}

// ── A tile, laid out ──────────────────────────────────────────────

interface TileLayout {
  readonly product: CatalogProduct;
  /** The finish shown, and its place among the product's finishes. */
  readonly finish: CatalogFinish;
  readonly chosen: number;
  /** One swatch per finish when there is more than one, in rows of this many. */
  readonly swatchRows: number;
  /** Whether any size of each finish is on the wall. */
  readonly swatchOnWall: readonly boolean[];
  /** The chosen finish's distinct sizes, their labels, and how many of each are on the wall. */
  readonly sizes: readonly SizeChoice[];
  readonly labels: readonly string[];
  readonly onWall: readonly number[];
  /** The chips' grid, rows counted from the first chip row. */
  readonly chipCells: readonly ChipCell[];
  readonly columns: number;
  /** For the arrow keys: the swatches, then the chips, rows from the top of the tile, middles in pixels. */
  readonly cells: readonly ChipCell[];
  readonly rows: number;
  /** Each cell's `data-chip-key`, in the order of `cells`. */
  readonly keys: readonly string[];
  readonly text: TileText;
  readonly meta: string;
  readonly price: { readonly now: string | null; readonly was: string | null; readonly sale: boolean };
  readonly height: number;
}

/** A finish swatch's key among a tile's cells. */
const swatchKey = (finish: CatalogFinish): string => `finish:${finishKey(finish.finish)}`;

function layoutTile(
  product: CatalogProduct,
  chosen: number,
  width: number,
  columns: number,
  orientation: Orientation,
  onWallById: ReadonlyMap<string, number>,
  family: string,
): TileLayout {
  const nameFont = `500 13px ${family}`;
  const smallFont = `12px ${family}`;
  const finish = product.finishes[chosen] ?? (product.finishes[0] as CatalogFinish);
  const sizes = distinctSizes(finish.entries);
  const labels = sizes.map((s) => chipLabel(s.entry.row.sizeLabel, orientation));
  const onWall = sizes.map((s) => s.entries.reduce((n, e) => n + (onWallById.get(e.id) ?? 0), 0));
  const inner = width - 2 * TILE_PAD_X_PX;
  const colWidth = (inner - (columns - 1) * CHIP_GAP_PX) / columns;
  // The on-the-wall mark sits on the chip's corner, so it never changes how wide the chip is.
  const spans = labels.map((label) => (textWidth(label, smallFont) + CHIP_PAD_PX + SLACK_PX <= colWidth ? 1 : 2));
  const chips = chipGrid(spans, columns);

  const swatches = product.finishes.length > 1 ? product.finishes : [];
  const swatchColumns = Math.max(1, Math.floor((inner + SWATCH_GAP_PX) / (SWATCH_PX + SWATCH_GAP_PX)));
  const swatchRows = Math.ceil(swatches.length / swatchColumns);
  const cells: ChipCell[] = [
    ...swatches.map((_, i) => {
      const col = i % swatchColumns;
      return { row: Math.floor(i / swatchColumns), col, span: 1, x: col * (SWATCH_PX + SWATCH_GAP_PX) + SWATCH_PX / 2 };
    }),
    ...chips.cells.map((c) => ({ ...c, row: c.row + swatchRows, x: c.col * (colWidth + CHIP_GAP_PX) + (c.span * colWidth + (c.span - 1) * CHIP_GAP_PX) / 2 })),
  ];
  const keys = [...swatches.map(swatchKey), ...sizes.map((s) => s.entry.id)];

  const name = finishName(finish.finish);
  const meta = name === '' ? product.retailer : `${product.retailer} · ${name}`;
  const price = productPrices(finish.entries);
  // A Sale tag is about as wide as `Sale` set a size smaller, with its padding.
  const priceText = `${price.now ?? 'No price'}${price.was === null ? '' : ` ${price.was}`}${price.sale ? ' Sale' : ''}`;
  const column = width - 2 * TILE_PAD_X_PX - THUMB_BOX_PX - THUMB_GAP_PX - SLACK_PX;
  const text = tileText({ name: textWidth(product.product, nameFont), meta: textWidth(meta, smallFont), price: textWidth(priceText, smallFont) }, column, NAME_PRICE_GAP_PX);
  return {
    product,
    finish,
    chosen,
    swatchRows,
    swatchOnWall: product.finishes.map((f) => f.entries.some((e) => (onWallById.get(e.id) ?? 0) > 0)),
    sizes,
    labels,
    onWall,
    chipCells: chips.cells,
    columns,
    cells,
    rows: swatchRows + chips.rows,
    keys,
    text,
    meta,
    price,
    height: tileHeight(text.lines, chips.rows, swatchRows),
  };
}

// ── Drawing a tile ────────────────────────────────────────────────

/** The product in the chosen finish's frame and mat colours, its smallest size's shape, turned with the library. */
function ProductThumb({ product, finish, orientation }: { product: CatalogProduct; finish: CatalogFinish; orientation: Orientation }) {
  const first = finish.entries[0];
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

/** A price; on sale, what it was struck through, or a small Sale tag (`productPrices`). */
function Price({ now, was, sale = false }: { now: string | null; was: string | null; sale?: boolean }) {
  return (
    <span data-part="price" className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {now === null ? (
        'No price'
      ) : (
        <>
          <span className={was === null && !sale ? undefined : 'text-foreground'}>{now}</span>
          {was !== null && (
            <>
              {' '}
              <span className="sr-only">was </span>
              <s>{was}</s>
            </>
          )}
          {sale && (
            <>
              {' '}
              <span data-part="sale" className="rounded-sm border px-1 align-[1px] text-[10px] leading-3 font-medium text-foreground">
                Sale
              </span>
            </>
          )}
        </>
      )}
    </span>
  );
}

/** The chip a tile is showing the details of: pointed at, in focus, or last pressed on a touch screen. */
interface ActiveChip {
  readonly product: string;
  readonly chip: string;
}

interface TileProps {
  layout: TileLayout;
  top: number;
  position: number;
  count: number;
  orientation: Orientation;
  unit: UnitSystem;
  current: ActiveChip | null;
  active: ActiveChip | null;
  scrollMargin: number;
  chipProps: (entry: CatalogEntry) => ChipProps;
  onChipPointer: (chip: ActiveChip | null, touch: boolean) => void;
}

function ProductTile({ layout, top, position, count, orientation, unit, current, active, scrollMargin, chipProps, onChipPointer }: TileProps) {
  const { product, finish, sizes, labels, onWall, chipCells, text } = layout;
  const isStop = (key: string): boolean => current !== null && current.product === product.key && current.chip === key;
  const shown = active !== null && active.product === product.key ? sizes.find((s) => s.entry.id === active.chip) : undefined;
  const price = shown === undefined ? layout.price : { ...entryPrices(shown.entry), sale: false };
  const outer = shown === undefined ? null : oriented(shown.entry.item.rect, orientation);
  const priceEl = <Price now={price.now} was={price.was} sale={price.sale} />;
  return (
    <div
      role="listitem"
      data-testid="product-tile"
      data-family={finish.family}
      data-finish={finish.finish}
      aria-setsize={count}
      aria-posinset={position}
      className="absolute inset-x-0 box-border flex flex-col overflow-hidden border-b px-3 pt-2"
      style={{ top, height: layout.height }}
    >
      <div className="flex gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center">
          <ProductThumb product={product} finish={finish} orientation={orientation} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col text-xs leading-4">
          <div className="flex items-baseline gap-2">
            <span
              data-part="name"
              title={product.product}
              className={`min-w-0 flex-1 text-[13px] leading-4 font-medium text-foreground ${text.nameLines === 2 ? 'line-clamp-2' : 'truncate'}`}
            >
              {product.product}
            </span>
            {text.priceBesideName && priceEl}
          </div>
          {/* The retailer and finish, or, while a size is pointed at or in focus, its outside size. */}
          <span className={`text-muted-foreground ${text.metaLines === 2 ? 'line-clamp-2' : 'truncate'}`} title={layout.meta}>
            {outer !== null ? (
              // In inches, the chips' style (`17¼ × 21¼`); in millimetres, the app's.
              <span data-part="outside">{unit === 'imperial' ? outsideText(outer.w, outer.h) : `Outside ${formatDocSize(outer.w, outer.h, unit)}`}</span>
            ) : (
              <>
                <span data-part="retailer">{product.retailer}</span>
                {finishName(finish.finish) !== '' && (
                  <>
                    {' · '}
                    <span data-part="finish">{finishName(finish.finish)}</span>
                  </>
                )}
              </>
            )}
          </span>
          {!text.priceBesideName && priceEl}
        </div>
      </div>
      {layout.swatchRows > 0 && (
        // The finishes it comes in: choosing one shows its picture, price and sizes, and is what its chips add.
        <div role="radiogroup" aria-label="Finish" className="mt-1 flex flex-wrap gap-1">
          {product.finishes.map((f, i) => {
            const key = swatchKey(f);
            const named = finishName(f.finish) || 'unnamed finish';
            const onWallToo = layout.swatchOnWall[i] === true;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={i === layout.chosen}
                aria-posinset={i + 1}
                aria-setsize={product.finishes.length}
                aria-label={onWallToo ? `${named}, on your wall` : named}
                title={named}
                tabIndex={isStop(key) ? 0 : -1}
                data-chip-key={key}
                data-finish={f.finish}
                className="relative flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] border-transparent outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-foreground"
                style={{ scrollMarginTop: scrollMargin, scrollMarginBottom: 8 }}
                onClick={() => uiStore.getState().chooseFinish(product.key, f.finish)}
              >
                <span aria-hidden className="block size-4 rounded-full" style={{ background: resolveColor(f.entries[0]?.item.frameColor ?? ''), boxShadow: 'inset 0 0 0 1px var(--thumb-edge)' }} />
                {onWallToo && <span aria-hidden data-part="on-wall" className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground ring-2 ring-background" />}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-1.5 grid gap-1" style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))` }}>
        {sizes.map((size, i) => {
          const cell = chipCells[i] ?? { row: 0, col: 0, span: 1 };
          const each = entryPrices(size.entry);
          const n = onWall[i] ?? 0;
          const handlers = chipProps(size.entry);
          const me = { product: product.key, chip: size.entry.id };
          const isCurrent = isStop(me.chip);
          return (
            <button
              key={size.entry.id}
              type="button"
              tabIndex={isCurrent ? 0 : -1}
              data-product-size={size.entry.id}
              data-chip-key={size.entry.id}
              data-on-wall={n > 0 || undefined}
              // Named by the size as it is shown (the label is in the name); `data-product-size` keeps the retailer's own.
              aria-label={`${product.product}, ${labels[i]}, ${each.now ?? 'No price'}${n === 0 ? '' : n === 1 ? ', on your wall' : `, ${n} on your wall`}`}
              className={`relative flex h-6 min-w-0 cursor-grab items-center justify-center rounded-md bg-muted/50 px-1.5 text-xs text-muted-foreground tabular-nums hover:text-foreground active:cursor-grabbing active:bg-muted ${ENTRY}`}
              style={{ gridColumn: `${cell.col + 1} / span ${cell.span}`, gridRow: cell.row + 1, scrollMarginTop: scrollMargin, scrollMarginBottom: 8 }}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch') onChipPointer(me, false);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== 'touch') onChipPointer(null, false);
              }}
              {...handlers}
              onPointerDown={(e: PointerEvent<HTMLElement>) => {
                if (e.pointerType === 'touch') onChipPointer(me, true);
                handlers.onPointerDown?.(e);
              }}
            >
              <span className="min-w-0 truncate">{labels[i]}</span>
              {/* On the wall: a tick on the chip's corner, or how many when more than one. */}
              {n > 0 && (
                <span
                  aria-hidden
                  data-part="on-wall"
                  className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-foreground px-0.5 text-[9px] leading-none font-semibold text-background"
                >
                  {n === 1 ? <Check className="size-2.5" strokeWidth={3} /> : n}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── The list ──────────────────────────────────────────────────────

interface View {
  readonly scrollTop: number;
  readonly height: number;
  readonly listTop: number;
  readonly width: number;
}

/**
 * The products as a windowed list inside the library's own scroller: one tile each (picture,
 * name, retailer and finish, price, a chip per distinct size), absolutely placed at heights
 * worked out before they are drawn (text measured in the page's font). Only the tiles near
 * the part of the scroller in view are rendered, and the one holding the list's Tab stop.
 *
 * The list is one Tab stop (a roving tabindex): the arrow keys, Home, End, Page Up and Page
 * Down move between chips (`chipMove`), Enter or Space adds the one in focus. The tile with
 * focus stays mounted however far the library is scrolled, so focus never drops to the page.
 *
 * `onHold` says whether the pointer is over the list or focus is inside it, so the picker
 * can hold back a re-sort until neither is. `resetKey` changing (a new search or filter)
 * brings the top of the list back into view if it was scrolled past.
 */
export function ProductList({
  products,
  orientation,
  unit,
  onWallById,
  stickyPx,
  resetKey,
  search,
  finishContext,
  chipProps,
  onHold,
}: {
  products: readonly CatalogProduct[];
  orientation: Orientation;
  unit: UnitSystem;
  onWallById: ReadonlyMap<string, number>;
  /** How tall the sticky search bar over the list is: a chip brought into view clears it. */
  stickyPx: number;
  resetKey: unknown;
  /** The search typed: a finish it names is the one a tile shows first. */
  search: string;
  /** The finish families ticked, and those on the wall: which finish a tile shows first, after the shopper's own choice and the search (`defaultFinish`). */
  finishContext: { readonly families: readonly FinishFamily[]; readonly wallFamilies: ReadonlySet<FinishFamily> };
  chipProps: (entry: CatalogEntry) => ChipProps;
  onHold: (held: boolean) => void;
}) {
  const helpId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ scrollTop: 0, height: 900, listTop: 0, width: 280 });
  const fontsVersion = useFontsVersion();
  const chosenFinishes = useUiStore((s) => s.chosenFinishes);
  const [current, setCurrent] = useState<ActiveChip | null>(null);
  const [focusInside, setFocusInside] = useState(false);
  const [pointerInside, setPointerInside] = useState(false);
  const [hovered, setHovered] = useState<ActiveChip | null>(null);
  const [touched, setTouched] = useState<ActiveChip | null>(null);
  const pendingFocus = useRef(false);
  /** While the tab is hidden the list has no width: it keeps its layout, and on its return puts the same tile at the top. */
  const hidden = useRef(false);
  const restoreAnchor = useRef(false);
  const anchor = useRef<{ index: number; delta: number } | null>(null);

  const measure = (): void => {
    const el = listRef.current;
    const box = el === null ? null : scrollParent(el);
    if (el === null || box === null) return;
    if (el.clientWidth === 0) {
      hidden.current = true;
      return;
    }
    if (hidden.current) {
      hidden.current = false;
      restoreAnchor.current = true;
    }
    const listTop = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const next: View = { scrollTop: box.scrollTop, height: box.clientHeight, listTop, width: el.clientWidth };
    setView((v) => (v.scrollTop === next.scrollTop && v.height === next.height && v.listTop === next.listTop && v.width === next.width ? v : next));
  };

  useLayoutEffect(() => {
    const el = listRef.current;
    const box = el === null ? null : scrollParent(el);
    if (el === null || box === null) return;
    measure();
    box.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(el);
    return () => {
      box.removeEventListener('scroll', measure);
      observer.disconnect();
    };
    // `measure` reads only refs and the state setter, so the first one serves.
  }, []);

  // A new search or filter: if the list was scrolled past its top, show its top again (not on the first render).
  const firstReset = useRef(true);
  useLayoutEffect(() => {
    if (firstReset.current) {
      firstReset.current = false;
      return;
    }
    const el = listRef.current;
    const box = el === null ? null : scrollParent(el);
    if (el === null || box === null) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - stickyPx;
    if (box.scrollTop > top) box.scrollTop = top;
    setCurrent(null);
  }, [resetKey]);

  // Read again once the fonts have loaded (`fontsVersion`).
  const family = useMemo(() => (fontsVersion >= 0 ? getComputedStyle(document.body).fontFamily : 'sans-serif'), [fontsVersion]);
  const columns = chipColumnsFor(view.width);
  const layouts = useMemo(
    () =>
      products.map((p) =>
        layoutTile(p, defaultFinish(p.finishes, { search, ...finishContext, chosen: chosenFinishes[p.key] }), view.width, columns, orientation, onWallById, family),
      ),
    [products, view.width, columns, orientation, onWallById, family, search, finishContext, chosenFinishes],
  );
  const offsets = useMemo(() => tileOffsets(layouts.map((l) => l.height)), [layouts]);
  const total = offsets[offsets.length - 1] ?? 0;
  const indexOf = useMemo(() => new Map(products.map((p, i) => [p.key, i])), [products]);

  // Where the Tab stop is: the chip last moved to or focused, else the first chip of the list.
  const at: ChipAt = (() => {
    const tile = current === null ? undefined : indexOf.get(current.product);
    const chip = tile === undefined ? -1 : (layouts[tile]?.keys.indexOf(current?.chip ?? '') ?? -1);
    return tile === undefined || chip < 0 ? { tile: 0, chip: 0 } : { tile, chip };
  })();
  const stop: ActiveChip | null = (() => {
    const layout = layouts[at.tile];
    const key = layout?.keys[at.chip];
    return layout === undefined || key === undefined ? null : { product: layout.product.key, chip: key };
  })();

  const { start, end } = windowRange(offsets, view.scrollTop, view.height, OVERSCAN_PX, view.listTop);
  const shown: number[] = [];
  for (let i = start; i < end; i++) shown.push(i);
  // The tile with the Tab stop is always there: Tab must find it, and focus in it must not fall to the page.
  if (layouts.length > 0 && (at.tile < start || at.tile >= end)) shown.push(at.tile);
  shown.sort((a, b) => a - b);

  // After a key has moved the Tab stop: focus that chip and bring it into view, clear of the sticky bar.
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    const chip = stop === null ? null : listRef.current?.querySelector<HTMLElement>(`[data-chip-key="${CSS.escape(stop.chip)}"]`);
    if (chip == null) return;
    chip.focus({ preventScroll: true });
    chip.scrollIntoView({ block: 'nearest' });
    measure();
  });

  useEffect(() => onHold(pointerInside || focusInside), [pointerInside, focusInside, onHold]);

  // Which tile is at the top of the view, and how far into it, kept while the list shows; on
  // coming back from a hidden tab (perhaps at another width), that tile is put back at the top.
  useLayoutEffect(() => {
    const el = listRef.current;
    const box = el === null ? null : scrollParent(el);
    if (box === null || hidden.current) return;
    if (restoreAnchor.current) {
      restoreAnchor.current = false;
      const a = anchor.current;
      if (a !== null && offsets[a.index] !== undefined) {
        box.scrollTop = view.listTop + (offsets[a.index] ?? 0) + a.delta - stickyPx;
        measure();
        return;
      }
    }
    const y = view.scrollTop + stickyPx - view.listTop;
    let index = 0;
    while (index < layouts.length - 1 && (offsets[index + 1] ?? 0) <= y) index += 1;
    anchor.current = { index, delta: Math.max(0, y - (offsets[index] ?? 0)) };
  });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (!CHIP_KEYS.includes(e.key) || !(e.target instanceof HTMLElement) || e.target.dataset.chipKey === undefined) return;
    // The list's own keys: they must not also scroll the library or nudge the selected piece.
    e.preventDefault();
    e.stopPropagation();
    const page = Math.max(80, view.height - stickyPx - 40);
    const next = chipMove(layouts, offsets, at, e.key as ChipKey, page);
    const layout = layouts[next.tile];
    const key = layout?.keys[next.chip];
    if (layout === undefined || key === undefined) return;
    setCurrent({ product: layout.product.key, chip: key });
    pendingFocus.current = true;
  };

  const onFocus = (e: FocusEvent<HTMLDivElement>): void => {
    setFocusInside(true);
    const key = e.target instanceof HTMLElement ? e.target.dataset.chipKey : undefined;
    const tile = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-testid="product-tile"]') : null;
    const index = tile === null ? undefined : Number(tile.getAttribute('aria-posinset')) - 1;
    const product = index === undefined ? undefined : products[index];
    if (key !== undefined && product !== undefined) setCurrent({ product: product.key, chip: key });
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>): void => {
    if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setFocusInside(false);
  };

  const onChipPointer = (chip: ActiveChip | null, touch: boolean): void => {
    if (touch) setTouched(chip);
    else setHovered(chip);
  };

  return (
    <div
      ref={listRef}
      data-part="product-list"
      className="relative -mx-3"
      style={{ height: total }}
      onPointerEnter={() => setPointerInside(true)}
      onPointerLeave={() => {
        setPointerInside(false);
        setHovered(null);
      }}
    >
      <p id={helpId} className="sr-only">
        The arrow keys move between sizes; Enter adds the size in focus to the wall.
      </p>
      <div role="list" aria-label="Real frames" aria-describedby={helpId} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur}>
        {shown.map((i) => {
          const layout = layouts[i];
          if (layout === undefined) return null;
          const inTile = (c: ActiveChip | null): ActiveChip | null => (c !== null && c.product === layout.product.key ? c : null);
          const active = inTile(hovered) ?? (focusInside ? inTile(stop) : null) ?? inTile(touched);
          return (
            <ProductTile
              key={layout.product.key}
              layout={layout}
              top={offsets[i] ?? 0}
              position={i + 1}
              count={products.length}
              orientation={orientation}
              unit={unit}
              current={stop}
              active={active}
              scrollMargin={stickyPx + 8}
              chipProps={chipProps}
              onChipPointer={onChipPointer}
            />
          );
        })}
      </div>
    </div>
  );
}
