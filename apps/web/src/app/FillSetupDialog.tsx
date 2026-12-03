import { FILL_FLOOR_DEFAULT, type FillLook, type SizePreference } from '@salon/layout';
import { Check } from 'lucide-react';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { artTint } from '../canvas/items/artTint';
import { canvasTheme } from '../canvas/theme';
import { areaOf, itemsInArea, layoutAreas } from '../doc/areas';
import { applyFilter, FINISH_FAMILIES, FINISH_FAMILY_NAMES, type FinishFamily } from '../doc/catalog';
import { formatDocLength, formatDocSize } from '../doc/display';
import { resolveColor } from '../doc/framing';
import { chooseFillFamily, hangsOnWall } from '../doc/fillMenu';
import { describeFillAnswers } from '../doc/fillMessages';
import { itemList, itemName } from '../doc/items';
import { DEFAULT_FILL_ANSWERS, fillGap, fillPlan, type FillAmount, type FillAnswers, type FillContents, type FillDensity, type FillScope } from '../doc/toFillRequest';
import type { FrameItem, WallDoc } from '../doc/types';
import { FIELD_LABEL } from '../panels/inspector/LengthField';
import { setOwned } from '../store/actions/items';
import { readFillPrefs, writeFillPrefs } from '../store/fillPrefs';
import { docStore, useDocStore } from '../store/useDocStore';
import { uiStore, useUiStore } from '../store/useUiStore';
import { SECTION_TITLE } from '../ui/headings';
import { PieceThumb } from '../ui/PieceThumb';
import { Segmented, SegmentedItem } from '../ui/Segmented';
import { CHOSEN } from '../ui/states';
import { ContentsArt, DensityArt, LookArt, SizeArt } from './fillIllustrations';
import { fillSession } from './fillSession';
import { safeLocalStorage } from './platform';
import { useCatalogStatus } from './useCatalog';

// ── Open or closed ────────────────────────────────────────────────
// Kept here, not in the UI store, as the shopping list keeps its own: nothing else reads it.

/** What the dialog is open for, or null; `opened` counts openings, so each one starts from the stored answers, on the first step. */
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
 * Opens the fill wizard for `scope` on its first step, with the wall's saved answers (or the
 * defaults). "Fill" keeps the answers for the wall (the seed goes back to 0 when they changed)
 * and runs the fill. The page does not have to render `<FillSetupDialog />`: when none is
 * mounted, one is put on the page in a root of its own, once, and stays there.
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
const SIZES: ReadonlyArray<{ value: SizePreference; text: string; about: string }> = [
  { value: 'medium', text: 'Mostly medium', about: 'More frames, each a modest size.' },
  { value: 'larger', text: 'Mostly larger', about: 'Fewer frames, with a few big statement pieces.' },
];
/** The looks, most regular first, each with the line shown under the track while it is chosen. */
const LOOKS: ReadonlyArray<{ value: FillLook; text: string; about: string }> = [
  { value: 'grid', text: 'Grid', about: 'Tidy rows that line up across the wall, with sizes that repeat.' },
  { value: 'mixed', text: 'Mixed', about: 'Rows of different heights. Sizes change along each row, so columns do not line up.' },
  { value: 'organic', text: 'Organic', about: 'A salon hang. No rows across the wall: a few large frames with smaller ones gathered around them.' },
];
/** The least the frames hang apart, most open first (the help line adds the distance). There is no number of frames to give: the fill adds as many as fit. */
const DENSITIES: ReadonlyArray<{ value: FillDensity; text: string; about: string }> = [
  { value: 'airy', text: 'Airy', about: 'Calm, with wall showing round every frame.' },
  { value: 'balanced', text: 'Balanced', about: 'Room to breathe between the frames.' },
  { value: 'packed', text: 'Packed', about: 'A tight hang that covers the most wall.' },
];
const CONTENTS: ReadonlyArray<{ value: FillContents; text: string; about: string }> = [
  { value: 'photos', text: 'All photos', about: 'Every frame is for a photograph: a mat, and a standard print shape at any size.' },
  { value: 'mostly-photos', text: 'Mostly photos', about: 'About three in four frames are for photographs, the rest for artwork.' },
  { value: 'even', text: 'Even mix', about: 'About half the frames are for photographs (a mat, a standard print shape) and half for artwork (more varied, often no mat).' },
  { value: 'mostly-art', text: 'Mostly art', about: 'About three in four frames are for artwork, the rest for photographs.' },
  { value: 'art', text: 'All art', about: 'Every frame is for artwork: more varied shapes, squares and large formats, often no mat.' },
];
const AMOUNTS: ReadonlyArray<{ value: FillAmount; text: string }> = [
  { value: 'none', text: 'None' },
  { value: 'few', text: 'A few' },
  { value: 'some', text: 'Some' },
  { value: 'many', text: 'Many' },
];
/** What a finish family's swatch is drawn in: the palette colour that stands for it, or a sign of several. */
const FAMILY_SWATCH: Readonly<Record<FinishFamily, string>> = {
  black: '#1f1f1f',
  white: '#f6f5f1',
  'natural-wood': '#c8a36e',
  'dark-wood': '#5c3d2a',
  'brass-gold': '#b9974f',
  'silver-chrome': '#b7babf',
  colour: 'conic-gradient(#c8553d, #e0a83a, #5a8f5a, #3f6ea8, #8a5aa0, #c8553d)',
  other: 'linear-gradient(135deg, #8a8d91 50%, #d9d6cf 50%)',
};

/** The wizard's steps, in order: the name in the step indicator, and the heading over the step. */
const STEPS: ReadonlyArray<{ id: string; short: string; title: string }> = [
  { id: 'have', short: 'What you have', title: 'What you have' },
  { id: 'wall', short: 'On the wall', title: 'What goes on the wall' },
  { id: 'frames', short: 'Frames', title: 'Frames' },
  { id: 'arrangement', short: 'Arrangement', title: 'Arrangement' },
];
/** The step the budget is on: an amount that cannot be read holds the wizard there. */
const FRAMES_STEP = 2;

/** The answers the wizard starts from: the stored ones, as it can show them. */
function startingAnswers(stored: FillAnswers | null): FillAnswers {
  const answers = stored ?? DEFAULT_FILL_ANSWERS;
  return { ...answers, sizePreference: answers.sizePreference === 'smaller' ? 'medium' : answers.sizePreference };
}

const sameAnswers = (a: FillAnswers, b: FillAnswers): boolean =>
  a.keepLayout === b.keepLayout &&
  a.sizePreference === b.sizePreference &&
  a.look === b.look &&
  a.density === b.density &&
  a.budgetCents === b.budgetCents &&
  a.aboveFloor === b.aboveFloor &&
  a.contents === b.contents &&
  a.canvases === b.canvases &&
  a.mirrors === b.mirrors &&
  a.objects === b.objects &&
  a.families.length === b.families.length &&
  a.families.every((f, i) => f === b.families[i]);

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
function removalSentence(removed: number): string {
  if (removed === 0) return 'Nothing will be removed: every frame is locked or yours.';
  return removed === 1 ? '1 frame that is neither locked nor yours will be removed and replaced.' : `${removed} frames that are neither locked nor yours will be removed and replaced.`;
}

/** The frames the checklist lists: every frame on the wall, or in the area. */
function framesIn(doc: WallDoc, scope: FillScope) {
  const ids = scope.kind === 'area' ? new Set<string>(itemsInArea(doc, scope.id)) : null;
  return itemList(doc).filter((item): item is FrameItem => item.type === 'frame' && (ids === null || ids.has(item.id)));
}

// ── The dialog ────────────────────────────────────────────────────

/**
 * "Fill the wall", as a wizard of four short steps: what you have (the frames on the wall to
 * tick as already owned, and whether the layout stays), what goes on the wall (photographs or
 * artwork, and canvases, mirrors and objects), the frames (their colours and a budget), and the arrangement (size, look, density, how far down). Every step
 * has an answer already, so any step can be gone to at any time and "Fill" on the last one
 * always works. Ticking a frame marks it at once (its own undo step, as in the inspector); the
 * other answers are kept only when "Fill" is pressed.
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
        className="max-h-[min(48rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-2xl"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        // The wizard has no trigger button of its own for focus to return to, so it is put back by hand.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const was = opener.current;
          opener.current = null;
          if (was instanceof HTMLElement && was.isConnected && was !== document.body) was.focus();
        }}
      >
        {open !== null && <FillSetupBody key={open.opened} scope={open.scope} />}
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

/**
 * A one-of-several answer as a row of cards, each with a drawing of what it does: a radio
 * group (arrow keys move between cards). Two to a row, a card puts its drawing beside its
 * words; more, over them. The card's name is its title alone; its line of
 * help, when it has one, is its description.
 */
function ChoiceCards<T extends string>({
  label,
  value,
  options,
  art,
  columns,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; text: string; about?: string }>;
  art: (value: T) => ReactNode;
  columns: 2 | 3 | 5;
  onChange: (value: T) => void;
}) {
  const ids = useId();
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label={label}
      value={value}
      // Radix reports '' when the pressed card is pressed again.
      onValueChange={(next) => {
        const option = options.find((o) => o.value === next);
        if (option !== undefined) onChange(option.value);
      }}
      className={`grid gap-2 ${CARD_COLUMNS[columns]}`}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <ToggleGroupPrimitive.Item
            key={o.value}
            value={o.value}
            aria-label={o.text}
            aria-describedby={o.about === undefined ? undefined : `${ids}-${o.value}`}
            className={`flex min-w-0 rounded-lg border p-1.5 text-left ${columns === 2 ? 'flex-row items-center gap-3' : 'flex-col items-stretch gap-1.5'} outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/70 ${on ? `${CHOSEN} text-foreground` : 'border-input text-muted-foreground hover:border-foreground/30 hover:text-foreground'}`}
          >
            {columns === 2 ? <span className="w-28 shrink-0">{art(o.value)}</span> : art(o.value)}
            <span className="flex min-w-0 flex-col gap-0.5 px-0.5 pb-0.5">
              <span className={`text-[13px] leading-tight text-foreground ${on ? 'font-medium' : ''}`}>{o.text}</span>
              {o.about !== undefined && (
                <span id={`${ids}-${o.value}`} className="text-[11.5px] leading-snug text-muted-foreground">
                  {o.about}
                </span>
              )}
            </span>
          </ToggleGroupPrimitive.Item>
        );
      })}
    </ToggleGroupPrimitive.Root>
  );
}
const CARD_COLUMNS = { 2: 'grid-cols-2', 3: 'grid-cols-3', 5: 'grid-cols-5' } as const;

/** The largest a frame's thumbnail is drawn on its card, along its longer side. */
const OWNED_THUMB_PX = 36;
/** And the smallest. */
const OWNED_THUMB_MIN_PX = 14;

/**
 * The frames to tick as already yours: a card for each, the frame drawn as it looks on the
 * wall (to one scale for the cards, by the square root of its share of the largest, so small
 * ones still show their mat), its name and size, and a tick when it is yours. Ticking marks it
 * at once, its own undo step, as in the inspector.
 */
function OwnedFrames({ frames, unit }: { frames: readonly FrameItem[]; unit: WallDoc['displayUnit'] }) {
  const largest = Math.max(...frames.map((f) => Math.max(f.rect.w, f.rect.h)));
  return (
    <div data-part="owned-list" className="-mx-0.5 grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto px-0.5 py-0.5 sm:grid-cols-3">
      {frames.map((item) => {
        const on = item.owned === true;
        const longer = Math.max(item.rect.w, item.rect.h);
        const long = Math.min(OWNED_THUMB_PX, Math.max(OWNED_THUMB_MIN_PX, Math.round(Math.sqrt(longer / largest) * OWNED_THUMB_PX)));
        const short = Math.max(4, Math.round((Math.min(item.rect.w, item.rect.h) / longer) * long));
        const size = item.rect.w >= item.rect.h ? { w: long, h: short } : { w: short, h: long };
        // The same tint as the frame's opening on the wall; with no mat, the picture fills the frame.
        const art = artTint(item.id, canvasTheme.artTints);
        const name = itemName(item);
        const dims = formatDocSize(item.rect.w, item.rect.h, unit);
        return (
          <button
            key={item.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            aria-label={`${name} · ${dims}`}
            className={`relative flex min-w-0 items-center gap-2.5 rounded-lg border py-2 pr-7 pl-2 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/70 ${on ? CHOSEN : 'border-input hover:border-foreground/30'}`}
            onClick={() => setOwned(docStore, [item.id], !on)}
          >
            <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted/60">
              <PieceThumb w={size.w} h={size.h} look={{ kind: 'frame', frame: resolveColor(item.frameColor), mat: item.mat !== null ? resolveColor(item.mat.color) : art, art }} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] text-foreground">{name}</span>
              <span className="truncate text-[11.5px] text-muted-foreground tabular-nums">{dims}</span>
            </span>
            <span
              aria-hidden
              className={`absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full border ${on ? 'border-foreground bg-foreground text-background' : 'border-input bg-background'}`}
            >
              {on && <Check className="size-3" strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** How much of one kind of piece: its name beside the track. */
function AmountRow({ label, value, onChange }: { label: string; value: FillAmount; onChange: (value: FillAmount) => void }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2">
      <span aria-hidden className="text-[13px] text-foreground">
        {label}
      </span>
      <OneOf label={label} value={value} options={AMOUNTS} onChange={onChange} />
    </div>
  );
}

/** A line of plain help under a control. */
function Help({ children, ...p }: { children: ReactNode; 'data-testid'?: string; 'aria-live'?: 'polite' }) {
  return (
    <p className="text-xs text-muted-foreground" {...p}>
      {children}
    </p>
  );
}

function FillSetupBody({ scope }: { scope: FillScope }) {
  const doc = useDocStore((s) => s.doc);
  const filter = useUiStore((s) => s.catalogFilter);
  const layoutGap = useUiStore((s) => s.layoutGap);
  const { status: catalogStatus, catalog, retry } = useCatalogStatus();
  const storage = safeLocalStorage();
  const [stored] = useState(() => readFillPrefs(storage, doc.id));
  const [answers, setAnswers] = useState<FillAnswers>(() => startingAnswers(stored?.answers ?? null));
  /** The colours ticked, in the order they were ticked; null until one is touched on a wall with no answers yet, which shows the colour Salon would choose. */
  const [picked, setPicked] = useState<readonly FinishFamily[] | null>(() => stored?.answers.families ?? null);
  const [budget, setBudget] = useState(() => budgetText(answers.budgetCents));
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const budgetBox = useRef<HTMLInputElement>(null);
  const ids = useId();
  const unit = doc.displayUnit;
  const set = (change: Partial<FillAnswers>): void => setAnswers((a) => ({ ...a, ...change }));

  const area = scope.kind === 'area' ? areaOf(doc, scope.id) : undefined;
  const frames = framesIn(doc, scope);
  const plan = useMemo(() => fillPlan(doc, scope, false), [doc, scope]);
  const budgetCents = parseBudget(budget);
  const budgetSet = typeof budgetCents === 'number';
  const hasLayoutAreas = layoutAreas(doc).length > 0;
  const floorLine = formatDocLength(FILL_FLOOR_DEFAULT, unit);
  const wallGap = area?.gap ?? layoutGap ?? doc.constraints.minGap;

  // The colours the pool offers, and the one Salon would choose by itself.
  const pool = useMemo(() => (catalog === null ? null : applyFilter(catalog, filter).filter(hangsOnWall)), [catalog, filter]);
  const offered = useMemo(() => new Set(pool?.map((e) => e.family)), [pool]);
  const own = useMemo(() => (pool === null || pool.length === 0 ? null : chooseFillFamily(doc, pool, budgetSet)), [doc, pool, budgetSet]);
  const families: readonly FinishFamily[] = picked ?? (own === null ? [] : [own]);
  const toggleFamily = (family: FinishFamily): void => setPicked(families.includes(family) ? families.filter((f) => f !== family) : [...families, family]);

  // A step that has just been gone to is announced by its heading. The first is announced by the dialog itself.
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);
  const go = (to: number): void => {
    // An amount that cannot be read is put right before anything after its step.
    const next = budgetCents === undefined && to > FRAMES_STEP ? FRAMES_STEP : Math.min(Math.max(to, 0), STEPS.length - 1);
    if (next === step) {
      if (budgetCents === undefined) budgetBox.current?.focus();
      return;
    }
    moved.current = true;
    setStep(next);
  };

  const fill = (): void => {
    if (budgetCents === undefined) return;
    const chosen: FillAnswers = { ...answers, budgetCents, families };
    const same = stored !== null && sameAnswers(stored.answers, chosen);
    writeFillPrefs(storage, doc.id, { answers: chosen, seed: same ? stored.seed : 0 });
    // A whole-wall fill fills the wall's own pieces, so it starts from the wall, not from inside a group.
    if (scope.kind === 'wall') uiStore.getState().setEnteredGroup(null);
    void fillSession.run(scope);
    setCurrent(null);
  };

  const shown = STEPS[step] as (typeof STEPS)[number];
  const last = step === STEPS.length - 1;
  const where = area === undefined ? (answers.aboveFloor ? `the whole wall above ${floorLine}` : 'the whole wall') : area.name;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{area === undefined ? 'Fill the wall' : `Fill ${area.name}`}</DialogTitle>
        <DialogDescription>Salon uses every frame you already have, then chooses frames you can buy to fill the space.</DialogDescription>
        <nav aria-label="Steps" className="pt-1">
          <ol data-testid="fill-steps" className="flex items-center gap-1 text-xs">
            {STEPS.map((s, i) => (
              <li key={s.id} className="flex min-w-0 items-center gap-1">
                {i > 0 && <span aria-hidden className="h-px w-3 shrink-0 bg-border" />}
                <button
                  type="button"
                  aria-current={i === step ? 'step' : undefined}
                  className="group/step flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 pl-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/70 aria-[current=step]:font-medium aria-[current=step]:text-foreground"
                  onClick={() => go(i)}
                >
                  <span
                    aria-hidden
                    className="flex size-[1.125rem] shrink-0 items-center justify-center rounded-full border border-input text-[0.6875rem] leading-none tabular-nums group-aria-[current=step]/step:border-foreground group-aria-[current=step]/step:bg-foreground group-aria-[current=step]/step:text-background"
                  >
                    {i + 1}
                  </span>
                  <span className="truncate">{s.short}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </DialogHeader>

      <div data-testid="fill-step" data-step={shown.id} className="-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-1">
        <h3 ref={heading} tabIndex={-1} className="text-[15px] font-semibold text-foreground outline-none">
          <span className="sr-only">{`Step ${step + 1} of ${STEPS.length}: `}</span>
          {shown.title}
        </h3>

        {step === 0 && (
          <>
            <Question id={`${ids}-owned`} title="Have you marked every frame you already have?">
              {frames.length === 0 ? (
                <Help>There are no frames here yet.</Help>
              ) : (
                <>
                  <OwnedFrames frames={frames} unit={unit} />
                  <Help>{`${frames.filter((f) => f.owned === true).length} of ${frames.length} marked as yours. Salon keeps these and buys nothing for them.`}</Help>
                </>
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
              <Help data-testid="fill-removals" aria-live="polite">
                {answers.keepLayout ? 'Every piece stays where it is, and the fill grows around them.' : removalSentence(plan.removals.length)}
              </Help>
            </Question>
          </>
        )}

        {step === 1 && (
          <>
            <Question id={`${ids}-contents`} title="Photographs or artwork">
              <ChoiceCards
                label="Photographs or artwork"
                value={answers.contents}
                options={CONTENTS.map(({ value, text }) => ({ value, text }))}
                art={(v) => <ContentsArt value={v} />}
                columns={5}
                onChange={(contents) => set({ contents })}
              />
              <Help data-testid="fill-contents-about" aria-live="polite">
                {CONTENTS.find((c) => c.value === answers.contents)?.about}
              </Help>
            </Question>

            <Question id={`${ids}-others`} title="Other pieces among the frames">
              <AmountRow label="Canvases" value={answers.canvases} onChange={(canvases) => set({ canvases })} />
              <AmountRow label="Mirrors" value={answers.mirrors} onChange={(mirrors) => set({ mirrors })} />
              <AmountRow label="Objects" value={answers.objects} onChange={(objects) => set({ objects })} />
              <Help>Plain pieces with no product or price, each in a place the fill would give a frame. You choose the real ones later.</Help>
            </Question>
          </>
        )}

        {step === 2 && (
          <>
            <Question id={`${ids}-colours`} title="Frame colours">
              <div className="grid grid-cols-2 gap-1.5">
                {FINISH_FAMILIES.map((family) => {
                  const rank = families.indexOf(family);
                  const on = rank >= 0;
                  const missing = pool !== null && !offered.has(family);
                  return (
                    <button
                      key={family}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      data-family={family}
                      disabled={missing && !on}
                      title={missing ? 'None of the frames you are choosing from are in this colour' : undefined}
                      className={`flex h-9 min-w-0 items-center gap-2 rounded-lg border px-2.5 text-left text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/70 disabled:opacity-45 ${on ? CHOSEN : 'border-input hover:bg-muted/60'}`}
                      onClick={() => toggleFamily(family)}
                    >
                      <span aria-hidden className="size-4 shrink-0 rounded-full border border-foreground/20" style={{ background: FAMILY_SWATCH[family] }} />
                      <span className="min-w-0 flex-1 truncate">{FINISH_FAMILY_NAMES[family]}</span>
                      {on && (
                        <span
                          data-part="rank"
                          className={`shrink-0 rounded-sm px-1.5 py-0.5 text-[0.6875rem] leading-none ${rank === 0 ? 'bg-foreground font-medium text-background' : 'border border-input text-muted-foreground'}`}
                        >
                          {rank === 0 ? 'Main' : 'Accent'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <Help data-testid="fill-colours-about" aria-live="polite">
                {families.length === 0
                  ? 'No colour picked: Salon chooses one that suits the wall.'
                  : families.length === 1
                    ? 'Every frame is in this colour. Pick more to add accents.'
                    : 'The first colour you picked is the main one, about two in three frames. The others are accents.'}
              </Help>
            </Question>

            {catalogStatus === 'failed' && (
              <div className="flex items-center gap-2">
                <Help data-testid="fill-catalog-failed">The frame list did not load, so the colours cannot be checked.</Help>
                <Button variant="outline" size="xs" onClick={retry}>
                  Try again
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-budget`} className={FIELD_LABEL}>
                Budget (optional)
              </label>
              <div className="relative w-40">
                <span aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-muted-foreground">
                  $
                </span>
                <Input
                  ref={budgetBox}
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
              {budgetCents === undefined && (
                <p id={`${ids}-budget-error`} className="text-xs text-destructive">
                  Type an amount in dollars, like 400 or 399.99.
                </p>
              )}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <Question id={`${ids}-size`} title="Frame size">
              <ChoiceCards label="Frame size" value={answers.sizePreference} options={SIZES} art={(v) => <SizeArt value={v} />} columns={2} onChange={(sizePreference) => set({ sizePreference })} />
            </Question>

            <Question id={`${ids}-look`} title="Look">
              <ChoiceCards label="Look" value={answers.look} options={LOOKS} art={(v) => <LookArt value={v} />} columns={3} onChange={(look) => set({ look })} />
            </Question>

            <Question id={`${ids}-density`} title="Density">
              <ChoiceCards label="Density" value={answers.density} options={DENSITIES} art={(v) => <DensityArt value={v} />} columns={3} onChange={(density) => set({ density })} />
              <Help data-testid="fill-density-about" aria-live="polite">
                {`Frames hang at least ${formatDocLength(fillGap(wallGap, answers.density), unit)} apart, and the fill adds as many as fit.`}
              </Help>
            </Question>

            <Question id={`${ids}-floor`} title="How far down">
              <OneOf
                label="How far down"
                value={answers.aboveFloor ? 'above' : 'floor'}
                options={[
                  { value: 'floor', text: 'Floor to ceiling' },
                  { value: 'above', text: `Above ${floorLine}`, title: `No added frame hangs lower than ${floorLine} above the floor` },
                ]}
                onChange={(v) => set({ aboveFloor: v === 'above' })}
              />
            </Question>

            <div data-testid="fill-review" role="note" className="flex flex-col gap-1 rounded-lg border border-input bg-muted/40 px-3 py-2 text-xs">
              <p className="text-foreground">{describeFillAnswers(answers, families, where)}</p>
              {scope.kind === 'wall' && (
                <p data-testid="fill-whole-wall" className="text-muted-foreground">
                  {hasLayoutAreas ? 'Mark areas to keep clear first. To fill one layout area only, select it and choose Fill this area.' : 'Mark areas to keep clear first.'}
                </p>
              )}
            </div>
          </>
        )}
      </div>

      <DialogFooter className="sm:justify-between">
        <Button variant="ghost" size="sm" onClick={() => setCurrent(null)}>
          Cancel
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          {step > 0 && (
            <Button variant="outline" size="sm" onClick={() => go(step - 1)}>
              Back
            </Button>
          )}
          {last ? (
            <Button size="sm" disabled={budgetCents === undefined} onClick={fill}>
              Fill
            </Button>
          ) : (
            <Button size="sm" onClick={() => go(step + 1)}>
              Next
            </Button>
          )}
        </div>
      </DialogFooter>
    </>
  );
}
