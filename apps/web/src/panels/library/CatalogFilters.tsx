import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EMPTY_FILTER, FINISH_FAMILIES, FINISH_FAMILY_NAMES, type Catalog, type CatalogFilter, type ShapeFilter, type SizeBand } from '../../doc/catalog';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { CheckField } from '../inspector/fields';
import { SELECT_CLASS } from '../inspector/itemFields';
import { FIELD_LABEL } from '../inspector/LengthField';

const SIZE_BANDS: readonly { readonly band: SizeBand; readonly name: string; readonly title: string }[] = [
  { band: 'small', name: 'Small', title: 'Under 14" on the long side' },
  { band: 'medium', name: 'Medium', title: '14" to 24" on the long side' },
  { band: 'large', name: 'Large', title: 'Over 24" on the long side' },
];

const SHAPES: readonly { readonly shape: ShapeFilter; readonly name: string }[] = [
  { shape: 'any', name: 'Any shape' },
  { shape: 'square', name: 'Square' },
  { shape: 'rectangular', name: 'Rectangular' },
];

/** A group's name over its controls. */
const GROUP_TITLE = 'mb-1.5 text-xs font-medium text-foreground';

/**
 * How many filters are on, counting each ticked retailer, finish and size once, and an art
 * size, a price limit (either end or both), "on sale" and a shape once each. The search is
 * not a filter: it has its own box.
 */
export function activeFilterCount(filter: CatalogFilter): number {
  return (
    filter.retailers.length +
    filter.families.length +
    filter.sizeBands.length +
    (filter.artSize !== null ? 1 : 0) +
    (filter.minPriceCents !== null || filter.maxPriceCents !== null ? 1 : 0) +
    (filter.onSale ? 1 : 0) +
    (filter.shape !== 'any' ? 1 : 0)
  );
}

/** Every filter off, the search kept. */
export function clearedFilters(filter: CatalogFilter): CatalogFilter {
  return { ...EMPTY_FILTER, text: filter.text };
}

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
 * sale", and a way to clear them. Reads and writes `uiStore.catalogFilter`, so the picker
 * and Fill the wall see the same filters. `idPrefix` keeps the ids of two copies apart.
 */
export function CatalogFilters({ catalog, idPrefix }: { catalog: Catalog; idPrefix: string }) {
  const filter = useUiStore((s) => s.catalogFilter);
  const set = (change: Partial<CatalogFilter>): void => uiStore.getState().setCatalogFilter({ ...filter, ...change });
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
          value={[...filter.sizeBands]}
          onValueChange={(value: string[]) => set({ sizeBands: SIZE_BANDS.map((s) => s.band).filter((band) => value.includes(band)) })}
        >
          {SIZE_BANDS.map(({ band, name, title }) => (
            <SegmentedItem key={band} value={band} title={title}>
              {name}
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

      <div className="flex items-center justify-between gap-2">
        <CheckField label="On sale" checked={filter.onSale} onChange={(on) => set({ onSale: on })} />
        <Button type="button" variant="ghost" size="sm" disabled={activeFilterCount(filter) === 0} onClick={() => uiStore.getState().setCatalogFilter(clearedFilters(filter))}>
          Clear filters
        </Button>
      </div>
    </div>
  );
}
