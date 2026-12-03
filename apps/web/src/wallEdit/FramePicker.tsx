import { ChevronDown, ChevronRight, Minus, Plus, RectangleHorizontal, RectangleVertical, Trash2, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { inches } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCatalog } from '../app/useCatalog';
import type { Catalog, CatalogEntry, CatalogProduct } from '../doc/catalog';
import { formatDocLength, formatDocSize } from '../doc/display';
import {
  addCustomRow,
  describeTotal,
  orientationOfRow,
  parseQuantity,
  PICKER_MAX_QUANTITY,
  PICKER_SECTIONS,
  pickedEntries,
  pickerProblem,
  pickerTotal,
  productQuantityOf,
  productRowKey,
  quantityOf,
  removeCustomRow,
  setCustomQuantity,
  setOrientation,
  setProductQuantity,
  setQuantity,
  type PickedEntry,
  type PickerSection,
  type PickerState,
} from '../doc/framePicker';
import { oriented, type Orientation } from '../doc/framing';
import { pieceName, pieceSize, type LibraryPiece } from '../doc/library';
import { chipLabel, entryPrices, finishLabel } from '../doc/productPicker';
import type { Sx, UnitSystem } from '../doc/types';
import { CheckField } from '../panels/inspector/fields';
import { LengthField } from '../panels/inspector/LengthField';
import { ProductBrowser } from '../panels/library/ProductBrowser';
import { FrameThumb, Price } from '../panels/library/ProductParts';
import { useDocStore } from '../store/useDocStore';
import { useWallEditStore, wallEditStore } from './useWallEditStore';
import { SEGMENT_ON } from '../ui/states';

const STEP_BASE =
  'flex shrink-0 items-center justify-center rounded-md border bg-background text-foreground outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 disabled:pointer-events-none disabled:opacity-40';
const STEP_BUTTON = `size-6 ${STEP_BASE}`;
/** The same in a list row that is 28px tall. */
const STEP_BUTTON_TALL = `h-7 w-6 ${STEP_BASE}`;

/** How long after the minus turns into a bin that a press on it is taken for a press on the minus. */
const REMOVE_GUARD_MS = 300;

/**
 * A quantity from `min` (0 unless said) to 20: minus, a box to type in, plus. With `onRemove`, the
 * minus at the least becomes a bin that takes the row away (a row that cannot go below one).
 */
function Stepper({
  value,
  onChange,
  min = 0,
  tall = false,
  onRemove,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  tall?: boolean;
  onRemove?: () => void;
}) {
  const removing = onRemove !== undefined && value <= min;
  // A second press meant for the minus, landing just after it became a bin, must not take the row away.
  const becameBin = useRef(0);
  const wasRemoving = useRef(removing);
  useEffect(() => {
    if (removing && !wasRemoving.current) becameBin.current = performance.now();
    wasRemoving.current = removing;
  }, [removing]);
  return (
    <div className="flex shrink-0 items-center gap-1">
      {removing ? (
        <button
          type="button"
          aria-label="Remove"
          title="Remove this frame"
          data-part="step-down"
          className={tall ? STEP_BUTTON_TALL : STEP_BUTTON}
          onClick={() => {
            if (performance.now() - becameBin.current >= REMOVE_GUARD_MS) onRemove();
          }}
        >
          <Trash2 className="size-3" aria-hidden />
        </button>
      ) : (
        <button type="button" aria-label="Fewer" data-part="step-down" className={tall ? STEP_BUTTON_TALL : STEP_BUTTON} disabled={value <= min} onClick={() => onChange(value - 1)}>
          <Minus className="size-3" aria-hidden />
        </button>
      )}
      <input
        aria-label="Quantity"
        inputMode="numeric"
        autoComplete="off"
        value={String(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          // Digits only; anything else is not typed, nor a number under the least. The store holds it to the range.
          const parsed = parseQuantity(e.target.value);
          if (parsed !== null && parsed >= min) onChange(parsed);
        }}
        className={`${tall ? 'h-7 w-7' : 'h-6 w-8'} rounded-md border border-input bg-transparent text-center text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 ${
          value > 0 ? 'font-medium text-foreground' : 'text-muted-foreground'
        }`}
      />
      <button type="button" aria-label="More" className={tall ? STEP_BUTTON_TALL : STEP_BUTTON} disabled={value >= PICKER_MAX_QUANTITY} onClick={() => onChange(value + 1)}>
        <Plus className="size-3" aria-hidden />
      </button>
    </div>
  );
}

// The segmented look (`ui/Segmented`), compact for a list row, on two pressed-state buttons.
const TURN_BUTTON = `flex w-6 items-center justify-center rounded-[5px] outline-none hover:text-foreground focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/70 ${SEGMENT_ON}`;

/** Which way up this row's frames hang. */
function Turn({ value, onChange, tall = false }: { value: Orientation; onChange: (value: Orientation) => void; tall?: boolean }) {
  return (
    <div role="group" aria-label="Orientation" className="flex shrink-0 gap-0.5 rounded-md bg-muted p-0.5 text-muted-foreground">
      <button type="button" aria-label="Portrait" title="Portrait" aria-pressed={value === 'portrait'} className={`${TURN_BUTTON} ${tall ? 'h-6' : 'h-5'}`} onClick={() => onChange('portrait')}>
        <RectangleVertical className="size-3.5" aria-hidden />
      </button>
      <button type="button" aria-label="Landscape" title="Landscape" aria-pressed={value === 'landscape'} className={`${TURN_BUTTON} ${tall ? 'h-6' : 'h-5'}`} onClick={() => onChange('landscape')}>
        <RectangleHorizontal className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

/** A piece's real size beside its name, where the name is not already the size. */
function detailOf(piece: LibraryPiece, orientation: Orientation, unit: UnitSystem): string | null {
  // An inch frame or canvas is named by its size.
  if ((piece.kind === 'frame' || piece.kind === 'canvas') && piece.name.includes('×')) return null;
  const { w, h } = pieceSize(piece, orientation);
  return piece.shape === 'round' || piece.objectShape === 'circle' ? `${formatDocLength(w, unit)} dia.` : formatDocSize(w, h, unit);
}

const ROW = 'flex h-7 items-center gap-2';

function PieceRow({ piece, section, picker, unit }: { piece: LibraryPiece; section: PickerSection; picker: PickerState; unit: UnitSystem }) {
  const orientation = section.turnable ? orientationOfRow(picker, piece.id) : 'portrait';
  const quantity = quantityOf(picker, piece.id);
  const detail = detailOf(piece, orientation, unit);
  const update = (next: PickerState): void => wallEditStore.getState().setPicker(next);
  return (
    <li>
      {/* Named for the piece as listed, whichever way it is turned, so the row can always be found by its size. */}
      <div role="group" aria-label={`${piece.name} ${section.noun}`} data-row={piece.id} data-quantity={quantity} className={ROW}>
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className={`truncate text-sm tabular-nums ${quantity > 0 ? 'font-medium' : ''}`}>{pieceName(piece, orientation)}</span>
          {detail !== null && <span className="truncate text-xs text-muted-foreground tabular-nums">{detail}</span>}
        </span>
        {section.turnable && <Turn value={orientation} onChange={(next) => update(setOrientation(wallEditStore.getState().picker, piece.id, next))} />}
        <Stepper value={quantity} onChange={(next) => update(setQuantity(wallEditStore.getState().picker, piece.id, next))} />
      </div>
    </li>
  );
}

function SectionRows({ section, picker, unit }: { section: PickerSection; picker: PickerState; unit: UnitSystem }) {
  const headingId = useId();
  return (
    <div data-section={section.id} className="flex flex-col gap-0.5">
      <h4 id={headingId} className="text-xs font-medium text-muted-foreground">
        {section.title}
      </h4>
      <ul aria-labelledby={headingId} className="flex flex-col">
        {section.pieces.map((piece) => (
          <PieceRow key={piece.id} piece={piece} section={section} picker={picker} unit={unit} />
        ))}
      </ul>
    </div>
  );
}

/** A width and a height to type, and a button that adds a frame of that size as a row of its own. */
function CustomSize({ picker, unit }: { picker: PickerState; unit: UnitSystem }) {
  const [size, setSize] = useState<{ w: Sx; h: Sx }>({ w: inches(12), h: inches(18) });
  // The latest committed size: a field commits on blur, which comes just before the Add button's click.
  const latest = useRef(size);
  const change = (next: { w: Sx; h: Sx }): void => {
    latest.current = next;
    setSize(next);
  };
  const headingId = useId();
  return (
    <div data-section="custom" className="flex flex-col gap-1.5">
      <h4 id={headingId} className="text-xs font-medium text-muted-foreground">
        Custom size
      </h4>
      {picker.custom.length > 0 && (
        <ul aria-labelledby={headingId} className="flex flex-col">
          {picker.custom.map((row) => {
            const name = formatDocSize(row.w, row.h, unit);
            return (
              <li key={row.key}>
                <div role="group" aria-label={`${name} custom frame`} data-row={row.key} data-quantity={row.quantity} className={ROW}>
                  <span className={`min-w-0 flex-1 truncate text-sm tabular-nums ${row.quantity > 0 ? 'font-medium' : ''}`}>{name}</span>
                  <button
                    type="button"
                    aria-label="Remove"
                    title="Remove this size"
                    className={`${STEP_BUTTON} border-transparent text-muted-foreground`}
                    onClick={() => wallEditStore.getState().setPicker(removeCustomRow(wallEditStore.getState().picker, row.key))}
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                  <Stepper value={row.quantity} onChange={(next) => wallEditStore.getState().setPicker(setCustomQuantity(wallEditStore.getState().picker, row.key, next))} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div role="group" aria-label="Add a custom size" className="flex flex-col gap-1.5">
        <LengthField label="Width" value={size.w} unit={unit} onCommit={(w) => change({ ...latest.current, w })} />
        <LengthField label="Height" value={size.h} unit={unit} onCommit={(h) => change({ ...latest.current, h })} />
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={(e) => {
            // A size still showing an error was not taken: fix it first.
            const invalid = e.currentTarget.parentElement?.querySelector<HTMLElement>('[aria-invalid="true"]');
            if (invalid != null) return invalid.focus();
            wallEditStore.getState().setPicker(addCustomRow(wallEditStore.getState().picker, latest.current.w, latest.current.h));
          }}
        >
          <Plus data-icon="inline-start" />
          Add custom size
        </Button>
      </div>
    </div>
  );
}

/** A real frame chosen, as `pickedEntries` lists it. */
type ProductEntry = Extract<PickedEntry, { kind: 'product' }>;

/** One chosen frame's row is this tall, border included: the list is cut between rows. */
const CHOSEN_ROW_PX = 36;
/** The list's heading. */
const CHOSEN_HEADING_PX = 22;
/** The list shows this many rows at least, however short the window. */
const CHOSEN_MIN_ROWS = 3;
/** The list takes at most this share of the picker (the rest is the list of frames to choose from). */
const CHOSEN_SHARE = 0.4;

/**
 * One real frame chosen, on one row: its picture, its name over its finish, size and price
 * (as the library's tile writes them), then its way up and its count; the count's minus is a
 * bin at one, which takes the frame off.
 */
function ChosenRow({ picked, product, onRemove }: { picked: ProductEntry; product: CatalogProduct | undefined; onRemove: () => void }) {
  const { entry, orientation, quantity } = picked;
  const name = product?.product ?? entry.row.product;
  const finish = finishLabel(entry.row.finish);
  const size = chipLabel(entry.row.sizeLabel, orientation);
  const outside = oriented(entry.item.rect, orientation);
  const prices = entryPrices(entry);
  const detail = [size, finish].filter((part) => part !== '').join(' · ');
  const update = (next: PickerState): void => wallEditStore.getState().setPicker(next);
  const picker = (): PickerState => wallEditStore.getState().picker;
  return (
    <li className="shrink-0 snap-start" style={{ height: CHOSEN_ROW_PX }}>
      {/* Named for the frame as it is chosen, finish and size included: two sizes or two finishes of one product are two rows. */}
      <div
        role="group"
        aria-label={[name, finish, size].filter((part) => part !== '').join(', ')}
        data-row={productRowKey(entry.id)}
        data-quantity={quantity}
        className="flex h-full items-center gap-1.5 border-b"
      >
        <span className="flex w-[30px] shrink-0 items-center justify-center">
          <FrameThumb w={outside.w} h={outside.h} frameColor={entry.item.frameColor} matColor={entry.item.mat?.color ?? null} artKey={product?.key ?? entry.lineKey} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span title={name} className="truncate text-[13px] leading-4 font-medium text-foreground">
            {name}
          </span>
          <span className="flex items-baseline gap-1 text-xs leading-4 text-muted-foreground">
            <span title={`${entry.row.retailer} · ${detail}`} className="truncate">
              {detail} ·
            </span>
            <Price now={prices.now} was={prices.was} sale={false} shared={entry.sharedListing} />
          </span>
        </div>
        {/* A square frame has no other way up. */}
        {entry.item.rect.w !== entry.item.rect.h && <Turn tall value={orientation} onChange={(next) => update(setOrientation(picker(), productRowKey(entry.id), next))} />}
        <Stepper
          tall
          min={1}
          value={quantity}
          onChange={(next) => update(setProductQuantity(picker(), entry.id, next))}
          onRemove={onRemove}
        />
      </div>
    </li>
  );
}

/** A mask that fades the list out at its foot while there are more rows below. */
const FADE_BELOW = 'linear-gradient(to bottom, black calc(100% - 12px), transparent)';

/**
 * The real frames chosen so far, under the list they were chosen from, in the order they were
 * chosen. A box of its own: a heading, then rows that scroll under it, cut between rows (the
 * height is a whole number of them, at least three) with a fade at the foot while there are more.
 */
function ChosenFrames({ picker, catalog }: { picker: PickerState; catalog: Catalog | null }) {
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [capRows, setCapRows] = useState(CHOSEN_MIN_ROWS);
  const [moreBelow, setMoreBelow] = useState(false);
  const rows = useMemo(() => pickedEntries(picker, catalog).filter((e): e is ProductEntry => e.kind === 'product'), [picker, catalog]);
  const productOf = useMemo(() => {
    const byEntry = new Map<string, CatalogProduct>();
    for (const product of catalog?.products ?? []) for (const entry of product.entries) byEntry.set(entry.id, product);
    return byEntry;
  }, [catalog]);
  const shown = rows.length > 0;

  // How many rows the picker can spare: a share of its height, in whole rows.
  useLayoutEffect(() => {
    const picker = section.current?.parentElement;
    if (!shown || picker == null) return;
    const measure = (): void => setCapRows(Math.max(CHOSEN_MIN_ROWS, Math.floor((picker.clientHeight * CHOSEN_SHARE - CHOSEN_HEADING_PX) / CHOSEN_ROW_PX)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(picker);
    return () => observer.disconnect();
  }, [shown]);

  const readEdges = (): void => {
    const el = list.current;
    if (el === null) return;
    setMoreBelow(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  // A frame added is the last row: bring it into view. Whether there is more below is read again whenever the rows or the room change.
  const count = useRef(rows.length);
  useLayoutEffect(() => {
    if (rows.length > count.current) list.current?.scrollTo({ top: list.current.scrollHeight });
    count.current = rows.length;
    readEdges();
  }, [rows.length, capRows]);

  // After a frame is taken off, keyboard focus goes to the same control of the next row, else the previous, else the search box: never to the page.
  const refocus = useRef<string | null>(null);
  const remove = (id: string): void => {
    const at = rows.findIndex((r) => r.entry.id === id);
    refocus.current = (rows[at + 1] ?? rows[at - 1])?.entry.id ?? '';
    const current = wallEditStore.getState().picker;
    wallEditStore.getState().setPicker(setProductQuantity(current, id, 0));
  };
  useLayoutEffect(() => {
    const target = refocus.current;
    if (target === null) return;
    refocus.current = null;
    const button = target === '' ? null : list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(productRowKey(target))}"] [data-part="step-down"]`);
    (button ?? document.getElementById('onboarding-search'))?.focus();
  }, [rows]);

  if (!shown) return null;
  return (
    <section ref={section} aria-labelledby={headingId} data-part="chosen-frames" className="flex shrink-0 flex-col border-t bg-background">
      <h4 id={headingId} className="flex shrink-0 items-center px-3 text-xs font-medium text-muted-foreground" style={{ height: CHOSEN_HEADING_PX }}>
        Chosen frames
      </h4>
      <ul
        ref={list}
        onScroll={readEdges}
        className="snap-y snap-mandatory overflow-y-auto px-3"
        style={{ maxHeight: capRows * CHOSEN_ROW_PX, maskImage: moreBelow ? FADE_BELOW : undefined }}
      >
        {rows.map((row) => (
          <ChosenRow key={row.entry.id} picked={row} product={productOf.get(row.entry.id)} onRemove={() => remove(row.entry.id)} />
        ))}
      </ul>
    </section>
  );
}

/** How many of a tab's pieces are chosen, as a small count after its name. */
function TabCount({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <>
      <span aria-hidden className="min-w-4 rounded-full bg-foreground px-1 text-center text-[11px] leading-4 font-semibold text-background tabular-nums">
        {n}
      </span>
      <span className="sr-only">, {n} chosen</span>
    </>
  );
}

/**
 * Onboarding's frame picker, in two tabs. "Real frames" (first) is the retailers' frames, the
 * library's own list of them: a size is clicked to choose one, and the ones chosen are listed
 * under it, each with its way up and its count. "Any size" is every piece the library has, by
 * quantity: the frame sizes first with a portrait/landscape toggle each, then custom frame
 * sizes, and the other kinds folded under "More pieces". Every rule is in `doc/framePicker.ts`;
 * the state is in the wall-edit store, so Back and Next do not empty it. The running total is
 * `FramePickerSummary`, which the panel keeps in view under the picker.
 */
export function FramePicker({ onCapped }: { onCapped: () => void }) {
  const picker = useWallEditStore((s) => s.picker);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const catalog = useCatalog();
  const [tab, setTab] = useState<'real' | 'any'>('real');
  // The panel's own edge: the filters open to its left, over the wall, not over the list they filter.
  const panel = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const more = PICKER_SECTIONS.filter((s) => s.more);
  const moreCount = more.reduce((sum, s) => sum + s.pieces.reduce((n, p) => n + quantityOf(picker, p.id), 0), 0);
  const realCount = Object.values(picker.products).reduce((sum, n) => sum + n, 0);
  const anyCount = pickerTotal(picker) - realCount;
  const Chevron = moreOpen ? ChevronDown : ChevronRight;
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (value === 'real' || value === 'any') setTab(value);
      }}
      data-part="frame-picker"
      className="min-h-0 flex-1 gap-0"
      ref={panel}
    >
      <div className="shrink-0 px-3 pb-2">
        <TabsList aria-label="Frames" className="w-full">
          <TabsTrigger value="real">
            Real frames
            <TabCount n={realCount} />
          </TabsTrigger>
          <TabsTrigger value="any">
            Any size
            <TabCount n={anyCount} />
          </TabsTrigger>
        </TabsList>
      </div>
      {/* Both stay mounted, hidden while the other shows, so each keeps its place and its folds. */}
      <TabsContent value="real" tabIndex={-1} forceMount data-part="real-frames-picker" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ProductBrowser
            idPrefix="onboarding"
            orientation="portrait"
            filtersSide="left"
            filtersAnchor={panel}
            counted={{ byId: new Map(Object.entries(picker.products)), phrase: 'chosen' }}
            chipProps={(entry: CatalogEntry) => ({
              onClick: () => {
                const current = wallEditStore.getState().picker;
                const had = productQuantityOf(current, entry.id);
                if (had >= PICKER_MAX_QUANTITY) onCapped();
                else wallEditStore.getState().setPicker(setProductQuantity(current, entry.id, had + 1));
              },
            })}
          />
        </div>
        <ChosenFrames picker={picker} catalog={catalog} />
      </TabsContent>
      <TabsContent value="any" tabIndex={-1} forceMount className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 data-[state=inactive]:hidden">
        {PICKER_SECTIONS.filter((s) => !s.more).map((section) => (
          <SectionRows key={section.id} section={section} picker={picker} unit={unit} />
        ))}
        <CustomSize picker={picker} unit={unit} />
        <div className="flex flex-col gap-2 border-t pt-2">
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-controls={moreId}
            onClick={() => setMoreOpen(!moreOpen)}
            className="-ml-1 flex items-center gap-1 self-start rounded-sm pr-1 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            More pieces
            {moreCount > 0 && <span className="text-xs font-normal text-muted-foreground tabular-nums">({moreCount} chosen)</span>}
          </button>
          {moreOpen && (
            <div id={moreId} className="flex flex-col gap-3">
              {more.map((section) => (
                <SectionRows key={section.id} section={section} picker={picker} unit={unit} />
              ))}
            </div>
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}

/** The picker's running total, why it cannot be added if it cannot, and whether to arrange the pieces once they are on the wall. */
export function FramePickerSummary({ note }: { note: string | null }) {
  const picker = useWallEditStore((s) => s.picker);
  const arrange = useWallEditStore((s) => s.arrange);
  const problem = pickerProblem(picker);
  return (
    <div data-part="picker-summary" className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p role="status" data-testid="picker-total" className="text-sm font-medium tabular-nums">
          {describeTotal(pickerTotal(picker))}
        </p>
        {/* Always there, so it is announced when it fills; it empties itself. */}
        <p role="status" data-testid="picker-note" className="min-w-0 truncate text-xs text-muted-foreground">
          {note}
        </p>
      </div>
      {problem !== null && (
        <p role="alert" data-testid="picker-problem" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      <CheckField label="Arrange them on the wall for me" checked={arrange} onChange={(on) => wallEditStore.getState().setArrange(on)} />
    </div>
  );
}
