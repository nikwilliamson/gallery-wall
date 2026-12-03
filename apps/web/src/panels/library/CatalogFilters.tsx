import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { FINISH_FAMILIES, FINISH_FAMILY_NAMES, SIZE_CLASS_NAMES, type Catalog, type CatalogFilter, type ShapeFilter } from '../../doc/catalog';
import { SIZE_CLASSES, type SizeClass } from '../../doc/frameCatalog';
import { priceLimitsCross } from '../../doc/productPicker';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { CheckField } from '../inspector/fields';
import { SELECT_CLASS } from '../inspector/itemFields';
import { FIELD_LABEL } from '../inspector/LengthField';
import { useBrowse, useBrowseNow } from './browseState';

/** The list's size classes, by the art they take. */
const SIZE_CLASS_HINTS: Readonly<Record<SizeClass, string>> = {
  xs: 'For 4 × 6 and 5 × 7 art',
  sm: 'For 8 × 10 art',
  md: 'For 11 × 14 to 18 × 24 art',
  lg: 'For 20 × 30 art and up',
};

const SHAPES: readonly { readonly shape: ShapeFilter; readonly name: string }[] = [
  { shape: 'any', name: 'Any shape' },
  { shape: 'square', name: 'Square' },
  { shape: 'rectangular', name: 'Rectangular' },
];

/** A group's name over its controls. */
const GROUP_TITLE = 'mb-1.5 text-xs font-medium text-foreground';

/** An art size key as it is read: `8x10` is `8 × 10`. */
const artSizeName = (key: string): string => key.replace('x', ' × ');

const toggled = <T,>(list: readonly T[], value: T, on: boolean, order: readonly T[]): T[] =>
  order.filter((v) => (v === value ? on : list.includes(v)));

/** Dollars typed into a box as cents: null for an empty box, undefined for anything that is not a price. */
function parseDollars(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  const dollars = Number(t);
  return Number.isFinite(dollars) && dollars >= 0 ? Math.round(dollars * 100) : undefined;
}

const dollarsText = (cents: number | null): string => (cents === null ? '' : String(cents / 100));

/** A price limit in whole dollars (cents allowed). It filters as it is typed; a box left empty is no limit. */
function PriceInput({ id, label, cents, onChange }: { id: string; label: string; cents: number | null; onChange: (cents: number | null) => void }) {
  const [text, setText] = useState(() => dollarsText(cents));
  // A change from elsewhere (Clear filters) shows in the box; the box's own typing already agrees.
  useEffect(() => {
    setText((current) => (parseDollars(current) === cents ? current : dollarsText(cents)));
  }, [cents]);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step={1}
        placeholder="Any"
        value={text}
        aria-invalid={parseDollars(text) === undefined || undefined}
        className="tabular-nums"
        onChange={(e) => {
          setText(e.target.value);
          const next = parseDollars(e.target.value);
          if (next !== undefined) onChange(next);
        }}
      />
    </div>
  );
}

function CheckGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className={GROUP_TITLE}>{title}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-x-2 gap-y-1.5">{children}</div>
    </fieldset>
  );
}

/** Arrow keys on the size toggles move between them; they must not also nudge the selected piece on the wall. */
const keepArrows = (e: KeyboardEvent): void => {
  if (e.key.startsWith('Arrow')) e.stopPropagation();
};

/**
 * The catalogue's filters: finish family, size, retailer, price, art size, shape and "on
 * sale". Whoever shows them gives the way to clear them (`clearedFilters`). Reads and writes the browser's filter (`browseState`: the
 * ui store's for the Library, so the picker and Fill the wall see the same filters). `idPrefix` keeps the ids of two copies apart.
 */
export function CatalogFilters({ catalog, idPrefix }: { catalog: Catalog; idPrefix: string }) {
  const filter = useBrowse((s) => s.catalogFilter);
  const now = useBrowseNow();
  const set = (change: Partial<CatalogFilter>): void => now().setCatalogFilter({ ...filter, ...change });
  const id = (name: string): string => `${idPrefix}-filter-${name}`;

  return (
    <div className="flex flex-col gap-3.5">
      <CheckGroup title="Finish">
        {FINISH_FAMILIES.map((family) => (
          <CheckField
            key={family}
            label={FINISH_FAMILY_NAMES[family]}
            checked={filter.families.includes(family)}
            onChange={(on) => set({ families: toggled(filter.families, family, on, FINISH_FAMILIES) })}
          />
        ))}
      </CheckGroup>

      <div className="flex flex-col" onKeyDown={keepArrows}>
        <span id={id('size')} className={GROUP_TITLE}>
          Size
        </span>
        <Segmented
          type="multiple"
          aria-labelledby={id('size')}
          className="w-full"
          value={[...filter.sizeClasses]}
          onValueChange={(value: string[]) => set({ sizeClasses: SIZE_CLASSES.filter((c) => value.includes(c)) })}
        >
          {SIZE_CLASSES.map((c) => (
            // Widths by their words, so "Extra small" is not squeezed to a quarter of the track.
            <SegmentedItem key={c} value={c} title={SIZE_CLASS_HINTS[c]} className="px-2 group-[.w-full]/segmented:flex-auto">
              {SIZE_CLASS_NAMES[c]}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>

      <CheckGroup title="Retailer">
        {catalog.retailers.map((retailer) => (
          <CheckField
            key={retailer}
            label={retailer}
            checked={filter.retailers.includes(retailer)}
            onChange={(on) => set({ retailers: toggled(filter.retailers, retailer, on, catalog.retailers) })}
          />
        ))}
      </CheckGroup>

      <fieldset className="min-w-0">
        <legend className={GROUP_TITLE}>Price</legend>
        <div className="grid grid-cols-2 gap-2">
          <PriceInput id={id('min-price')} label="Min $" cents={filter.minPriceCents} onChange={(cents) => set({ minPriceCents: cents })} />
          <PriceInput id={id('max-price')} label="Max $" cents={filter.maxPriceCents} onChange={(cents) => set({ maxPriceCents: cents })} />
        </div>
        {/* Limits that cross filter nothing (`effectiveFilter`); this says why. */}
        {priceLimitsCross(filter) && (
          <p data-part="price-note" aria-live="polite" className="mt-1.5 text-xs text-muted-foreground">
            Min is above max
          </p>
        )}
      </fieldset>

      <div className="grid grid-cols-2 gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={id('art-size')} className={FIELD_LABEL}>
            Art size
          </label>
          <select id={id('art-size')} value={filter.artSize ?? ''} onChange={(e) => set({ artSize: e.target.value === '' ? null : e.target.value })} className={SELECT_CLASS}>
            <option value="">Any art size</option>
            {catalog.artSizes.map((key) => (
              <option key={key} value={key}>
                {artSizeName(key)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={id('shape')} className={FIELD_LABEL}>
            Shape
          </label>
          <select
            id={id('shape')}
            value={filter.shape}
            onChange={(e) => set({ shape: SHAPES.find((s) => s.shape === e.target.value)?.shape ?? 'any' })}
            className={SELECT_CLASS}
          >
            {SHAPES.map(({ shape, name }) => (
              <option key={shape} value={shape}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <CheckField label="On sale" checked={filter.onSale} onChange={(on) => set({ onSale: on })} />
    </div>
  );
}
