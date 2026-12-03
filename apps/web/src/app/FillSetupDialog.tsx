import { FILL_FLOOR_DEFAULT, type SizePreference } from '@salon/layout';
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { areaOf, itemsInArea, layoutAreas } from '../doc/areas';
import { describeFilter, filteredProducts } from '../doc/catalog';
import { formatDocLength, formatDocSize } from '../doc/display';
import { itemList, itemName } from '../doc/items';
import { suggestAreas } from '../doc/suggestAreas';
import { usableAreas } from '../doc/toAreasRequest';
import { DEFAULT_FILL_ANSWERS, fillPlan, type FillAnswers, type FillScope } from '../doc/toFillRequest';
import type { WallDoc } from '../doc/types';
import { CatalogFilters } from '../panels/library/CatalogFilters';
import { CheckField } from '../panels/inspector/fields';
import { FIELD_LABEL } from '../panels/inspector/LengthField';
import { addSuggestedAreas } from '../store/actions/areas';
import { setOwned } from '../store/actions/items';
import { readFillPrefs, writeFillPrefs } from '../store/fillPrefs';
import { docStore, useDocStore } from '../store/useDocStore';
import { uiStore, useUiStore } from '../store/useUiStore';
import { Callout } from '../ui/Callout';
import { SECTION_TITLE } from '../ui/headings';
import { Segmented, SegmentedItem } from '../ui/Segmented';
import { fillSession } from './fillSession';
import { safeLocalStorage } from './platform';
import { useCatalogStatus } from './useCatalog';

// ── Open or closed ────────────────────────────────────────────────
// Kept here, not in the UI store, as the shopping list keeps its own: nothing else reads it.

/** What the dialog is open for, or null; `opened` counts openings, so each one starts from the stored answers. */
let current: { readonly scope: FillScope; readonly opened: number } | null = null;
let openings = 0;
const listeners = new Set<() => void>();
/** How many `<FillSetupDialog />` are on the page. */
let mounted = 0;

function setCurrent(next: typeof current): void {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Opens the setup step for `scope` with the wall's saved answers (or the defaults). "Fill" keeps
 * the answers for the wall (the seed goes back to 0 when they changed) and runs the fill. The
 * page does not have to render `<FillSetupDialog />`: when none is mounted, one is put on the
 * page in a root of its own, once, and stays there.
 */
export function openFillSetup(scope: FillScope): void {
  if (mounted === 0) {
    const host = document.createElement('div');
    host.dataset['host'] = 'fill-setup';
    document.body.append(host);
    mounted++;
    createRoot(host).render(<FillSetupDialog selfMounted />);
  }
  setCurrent({ scope, opened: ++openings });
}

// ── The answers ───────────────────────────────────────────────────

/** "Mostly smaller" is not offered: its fills read as rows of tiny frames. A stored 'smaller' shows (and fills) as medium. */
const SIZES: ReadonlyArray<{ value: SizePreference; text: string }> = [
  { value: 'medium', text: 'Mostly medium' },
  { value: 'larger', text: 'Mostly larger' },
];
const CAPS: ReadonlyArray<{ value: string; text: string }> = [
  { value: '20', text: '20' },
  { value: '40', text: '40' },
  { value: '60', text: '60' },
  { value: 'none', text: 'No limit' },
];

/** The answers the step starts from: the stored ones, as the step can show them. */
function startingAnswers(stored: FillAnswers | null): FillAnswers {
  const answers = stored ?? DEFAULT_FILL_ANSWERS;
  // Dense salon is not offered either: only mosaic is built.
  return { ...answers, style: 'mosaic', sizePreference: answers.sizePreference === 'smaller' ? 'medium' : answers.sizePreference };
}

const sameAnswers = (a: FillAnswers, b: FillAnswers): boolean =>
  a.keepLayout === b.keepLayout &&
  a.sizePreference === b.sizePreference &&
  a.style === b.style &&
  a.budgetCents === b.budgetCents &&
  a.mixedFinishes === b.mixedFinishes &&
  a.aboveFloor === b.aboveFloor &&
  a.maxFrames === b.maxFrames;

/** Dollars typed into the budget box, as whole cents: null when empty, undefined when it is not an amount. */
function parseBudget(text: string): number | null | undefined {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '');
  if (t === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  const cents = Math.round(Number(t) * 100);
  return cents > 0 && Number.isSafeInteger(cents) ? cents : undefined;
}

const budgetText = (cents: number | null): string => (cents === null ? '' : cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

/** What "No" would take off the wall, said for the step. */
function removalSentence(removed: number, outside: number): string {
  if (removed === 0) return 'Nothing will be removed: every frame is locked or yours.';
  const what = removed === 1 ? '1 frame that is neither locked nor yours will be removed' : `${removed} frames that are neither locked nor yours will be removed`;
  if (outside === 0) return `${what} and replaced.`;
  const where = removed === 1 ? 'It hangs' : outside === 1 ? '1 of them hangs' : `${outside} of them hang`;
  return `${what}. ${where} outside the layout areas and ${outside === 1 ? 'is' : 'are'} not replaced.`;
}

/** The frames the checklist lists: every frame on the wall, or in the area. */
function framesIn(doc: WallDoc, scope: FillScope) {
  const ids = scope.kind === 'area' ? new Set<string>(itemsInArea(doc, scope.id)) : null;
  return itemList(doc).filter((item) => item.type === 'frame' && (ids === null || ids.has(item.id)));
}

// ── The dialog ────────────────────────────────────────────────────

/**
 * "Fill the wall": the few questions a fill needs (spec section 5), the frames on the wall to tick
 * as already owned, and the pool the fill draws from. Ticking a frame marks it at once (its own
 * undo step, as in the inspector); the other answers are kept only when "Fill" is pressed.
 */
export function FillSetupDialog({ selfMounted = false }: { selfMounted?: boolean }) {
  const open = useSyncExternalStore(subscribe, () => current);
  /** What had focus when the dialog opened (the Fill button, or Change answers). Focus goes back there. */
  const opener = useRef<Element | null>(null);

  // Counted while the page renders one, so `openFillSetup` does not add a second.
  useEffect(() => {
    if (selfMounted) return undefined;
    mounted++;
    return () => {
      mounted--;
    };
  }, [selfMounted]);

  return (
    <Dialog
      open={open !== null}
      onOpenChange={(next) => {
        if (!next) setCurrent(null);
      }}
    >
      <DialogContent
        data-testid="fill-setup"
        className="max-h-[min(44rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        // The step has no trigger button of its own for focus to return to, so it is put back by hand.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const was = opener.current;
          opener.current = null;
          if (was instanceof HTMLElement && was.isConnected && was !== document.body) was.focus();
        }}
      >
        {open !== null && (
<FillSetupBody key={open.opened} scope={open.scope} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** One question: its words over its control. */
function Question({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1.5">
      <p id={id} className={SECTION_TITLE}>
        {title}
      </p>
      {children}
    </div>
  );
}

/** A one-of-several answer on the segmented track. One answer is always on. */
function OneOf<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ value: T; text: string; title?: string }>; onChange: (value: T) => void }) {
  return (
    <Segmented
      type="single"
      className="w-full"
      aria-label={label}
      value={value}
      // Radix reports '' when the pressed item is pressed again.
      onValueChange={(next) => {
        const option = options.find((o) => o.value === next);
        if (option !== undefined) onChange(option.value);
      }}
    >
      {options.map((o) => (
        <SegmentedItem key={o.value} value={o.value} title={o.title}>
          {o.text}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}

function FillSetupBody({ scope }: { scope: FillScope }) {
  const doc = useDocStore((s) => s.doc);
  const filter = useUiStore((s) => s.catalogFilter);
  const { status: catalogStatus, catalog, retry } = useCatalogStatus();
  const storage = safeLocalStorage();
  const [stored] = useState(() => readFillPrefs(storage, doc.id));
  const [answers, setAnswers] = useState<FillAnswers>(() => startingAnswers(stored?.answers ?? null));
  const [budget, setBudget] = useState(() => budgetText(answers.budgetCents));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const fillButton = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const unit = doc.displayUnit;
  const set = (change: Partial<FillAnswers>): void => setAnswers((a) => ({ ...a, ...change }));

  const area = scope.kind === 'area' ? areaOf(doc, scope.id) : undefined;
  const frames = framesIn(doc, scope);
  const plan = useMemo(() => fillPlan(doc, scope, false), [doc, scope]);
  const budgetCents = parseBudget(budget);
  const wholeWall = scope.kind === 'wall' && Object.keys(doc.areas).length === 0;
  const unusableAreas = scope.kind === 'wall' && layoutAreas(doc).length > 0 && usableAreas(doc).length === 0;
  const suggestions = useMemo(() => (wholeWall ? suggestAreas(doc).length : 0), [doc, wholeWall]);
  const floorLine = formatDocLength(FILL_FLOOR_DEFAULT, unit);

  const fill = (): void => {
    if (budgetCents === undefined) return;
    const chosen: FillAnswers = { ...answers, budgetCents };
    const same = stored !== null && sameAnswers(stored.answers, chosen);
    writeFillPrefs(storage, doc.id, { answers: chosen, seed: same ? stored.seed : 0 });
    // A whole-wall fill fills the wall's own pieces, so it starts from the wall, not from inside a group.
    if (scope.kind === 'wall') uiStore.getState().setEnteredGroup(null);
    void fillSession.run(scope);
    setCurrent(null);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{area === undefined ? 'Fill the wall' : `Fill ${area.name}`}</DialogTitle>
        <DialogDescription>Salon uses every frame you already have, then chooses frames you can buy to fill the space.</DialogDescription>
      </DialogHeader>

      <div className="-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-1">
        <Question id={`${ids}-owned`} title="Have you marked every frame you already have?">
          {frames.length === 0 ? (
            <p className="text-xs text-muted-foreground">There are no frames here yet.</p>
          ) : (
            <div data-part="owned-list" className="flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-lg border border-input px-2.5 py-2">
              {frames.map((item) => (
                <CheckField
                  key={item.id}
                  label={`${itemName(item)} · ${formatDocSize(item.rect.w, item.rect.h, unit)}`}
                  checked={item.owned === true}
                  onChange={(on) => setOwned(docStore, [item.id], on)}
                />
              ))}
            </div>
          )}
        </Question>

        <Question id={`${ids}-keep`} title="Keep your current layout where it is?">
          <OneOf
            label="Keep your current layout where it is?"
            value={answers.keepLayout ? 'yes' : 'no'}
            options={[
              { value: 'yes', text: 'Yes' },
              { value: 'no', text: 'No' },
            ]}
            onChange={(v) => set({ keepLayout: v === 'yes' })}
          />
          <p data-testid="fill-removals" aria-live="polite" className="text-xs text-muted-foreground">
            {answers.keepLayout ? 'Every piece stays where it is, and the fill grows around them.' : removalSentence(plan.removals.length, plan.outsideAreas.length)}
          </p>
        </Question>

        <Question id={`${ids}-size`} title="Frame size">
          <OneOf label="Frame size" value={answers.sizePreference} options={SIZES} onChange={(sizePreference) => set({ sizePreference })} />
        </Question>

        <Question id={`${ids}-floor`} title="How far down">
          <OneOf
            label="How far down"
            value={answers.aboveFloor ? 'above' : 'floor'}
            options={[
              { value: 'above', text: `Above ${floorLine}`, title: `No added frame hangs lower than ${floorLine} above the floor` },
              { value: 'floor', text: 'Floor to ceiling' },
            ]}
            onChange={(v) => set({ aboveFloor: v === 'above' })}
          />
        </Question>

        <Question id={`${ids}-cap`} title="Up to how many frames">
          <OneOf
            label="Up to how many frames"
            value={answers.maxFrames === null ? 'none' : String(answers.maxFrames)}
            options={CAPS}
            onChange={(v) => set({ maxFrames: v === 'none' ? null : Number(v) })}
          />
        </Question>

        <Question id={`${ids}-pool`} title="Frames to choose from">
          <p data-testid="fill-pool" className="text-xs text-muted-foreground">
            {catalog !== null
              ? describeFilter(filter, filteredProducts(catalog, filter).length)
              : catalogStatus === 'failed'
                ? 'The frame list did not load.'
                : 'Loading the frame list…'}
          </p>
          {catalogStatus === 'failed' && (
            <Button variant="outline" size="sm" className="self-start" onClick={retry}>
              Try again
            </Button>
          )}
          {catalog !== null && (
            <>
              <Button
                variant="ghost"
                size="xs"
                className="-ml-2 self-start"
                aria-expanded={filtersOpen}
                aria-controls={`${ids}-filters`}
                onClick={() => setFiltersOpen((o) => !o)}
              >
                {filtersOpen ? <ChevronDown data-icon="inline-start" /> : <ChevronRight data-icon="inline-start" />}
                Edit filters
              </Button>
              {filtersOpen && (
                <div id={`${ids}-filters`} className="rounded-lg border border-input p-3">
                  <CatalogFilters catalog={catalog} idPrefix="fill" />
                </div>
              )}
            </>
          )}
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${ids}-budget`} className={FIELD_LABEL}>
                Budget (optional)
              </label>
              <div className="relative">
                <span aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-muted-foreground">
                  $
                </span>
                <Input
                  id={`${ids}-budget`}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="None"
                  value={budget}
                  aria-invalid={budgetCents === undefined || undefined}
                  aria-describedby={budgetCents === undefined ? `${ids}-budget-error` : undefined}
                  className="pl-5 tabular-nums"
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>
            </div>
            <div className="pb-2">
              <CheckField label="Mixed finishes" title="Choose frames in more than one finish" checked={answers.mixedFinishes} onChange={(mixedFinishes) => set({ mixedFinishes })} />
            </div>
          </div>
          {budgetCents === undefined && (
            <p id={`${ids}-budget-error`} className="text-xs text-destructive">
              Type an amount in dollars, like 400 or 399.99.
            </p>
          )}
        </Question>

        {wholeWall && (
          <Callout data-testid="fill-whole-wall" role="note" className="flex flex-col gap-2 rounded-md px-2.5 py-2 text-xs">
            <p>
              {answers.aboveFloor
                ? `The fill will cover the whole wall, from ${floorLine} above the floor to the ceiling margin.`
                : 'The fill will cover the whole wall, from just above the baseboard to the ceiling margin.'}{' '}
              Mark areas to keep clear first, or let Salon suggest layout areas.
            </p>
            <span title={suggestions === 0 ? 'Nothing to suggest: no clear stretch of this wall is big enough for a layout area.' : undefined} className="self-start">
              <Button
                variant="outline"
                size="sm"
                className="bg-background"
                disabled={suggestions === 0}
                onClick={() => {
                  addSuggestedAreas(docStore, uiStore);
                  // The note goes with the areas it asked for; focus stays in the step.
                  fillButton.current?.focus();
                }}
              >
                <Sparkles data-icon="inline-start" />
                Suggest areas
              </Button>
            </span>
          </Callout>
        )}
        {unusableAreas && (
          <Callout role="note" className="rounded-md px-2.5 py-2 text-xs">
            None of this wall’s layout areas can be filled (they overlap, or sit above the ceiling margin), so the fill will cover the whole wall.
          </Callout>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" size="sm" onClick={() => setCurrent(null)}>
          Cancel
        </Button>
        <Button ref={fillButton} size="sm" disabled={budgetCents === undefined} onClick={fill}>
          Fill
        </Button>
      </DialogFooter>
    </>
  );
}
