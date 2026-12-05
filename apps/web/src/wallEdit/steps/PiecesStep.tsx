import { ArrowLeft, Minus, Plus } from 'lucide-react';
import { inches, rect, sx } from '@salon/geometry';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useCatalogStatus } from '../../app/useCatalog';
import { createCanvas, createEmptyDoc, createFrame, createMirror, createObject } from '../../doc/defaults';
import { formatDocSize } from '../../doc/display';
import { defaultMat, sizePresetFor } from '../../doc/framing';
import { ITEM_TYPE_NAMES, nextItemLabel } from '../../doc/items';
import { createPiece, productPiece } from '../../doc/library';
import { ownedPieces } from '../../doc/myFrames';
import { finishLabel } from '../../doc/productPicker';
import type { GalleryItem, ItemId, Pt, Sx, UnitSystem, WallDoc } from '../../doc/types';
import { CanvasPlacement, CanvasStyle } from '../../panels/inspector/CanvasFields';
import { WholeNumberField } from '../../panels/inspector/fields';
import { FramePlacement, FrameStyle } from '../../panels/inspector/FrameFields';
import { MirrorPlacement, MirrorStyle } from '../../panels/inspector/MirrorFields';
import { ObjectPlacement, ObjectStyle } from '../../panels/inspector/ObjectFields';
import { BrowseProvider, createBrowseSource } from '../../panels/library/browseState';
import { MyFrames } from '../../panels/library/MyFrames';
import { ProductBrowser } from '../../panels/library/ProductBrowser';
import { updateItem, type ItemChange } from '../../store/actions/items';
import { addOwnedPieces } from '../../store/actions/owned';
import { createDocStore } from '../../store/docStore';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { SECTION } from '../../ui/headings';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { firstInvalidField } from '../WallControls';

/** The most of one piece one Add makes: the stepper stops here. */
const PICKER_MAX_QUANTITY = 20;

/** A quantity held to a whole number from 1 to `PICKER_MAX_QUANTITY`. Anything that is not a number is 1. */
function clampQuantity(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(PICKER_MAX_QUANTITY, Math.trunc(n)));
}

/**
 * Where the step is: the pieces added so far, who made the next one, which of that brand's
 * products it is, what it is (a piece no brand lists), and how many.
 */
type Screen =
  | { at: 'list' }
  | { at: 'brand' }
  | { at: 'product'; brand: string }
  | { at: 'details'; draft: GalleryItem }
  | { at: 'quantity'; draft: GalleryItem };

type OtherKind = 'frame' | 'canvas' | 'mirror' | 'object';

const KINDS: readonly { value: OtherKind; text: string }[] = [
  { value: 'frame', text: 'Frame' },
  { value: 'canvas', text: 'Canvas' },
  { value: 'mirror', text: 'Mirror' },
  { value: 'object', text: 'Object' },
];

/** A draft is not on the wall: `addOwnedPieces` gives it its place. */
const ORIGIN: Pt = { x: sx(0), y: sx(0) };

/** Where "Other" starts: a frame of a common size. */
const OTHER_SIZE = { w: inches(11), h: inches(14) };

/**
 * A piece no brand lists, of `kind` and size `w` × `h`, made as the library makes a piece of
 * that kind. A frame is matted like any frame of its size (no mat when no standard size has one).
 */
function otherDraft(doc: WallDoc, kind: OtherKind, w: Sx, h: Sx): GalleryItem {
  const box = rect(ORIGIN.x, ORIGIN.y, w, h);
  const label = nextItemLabel(doc, kind);
  switch (kind) {
    case 'frame': {
      const sizePreset = sizePresetFor(w, h);
      const frame = createFrame(box, { label, sizePreset });
      return { ...frame, mat: defaultMat({ w, h }, frame.frameWidth, sizePreset) };
    }
    case 'canvas':
      return createCanvas(box, { label });
    case 'mirror':
      return createMirror(box, { label });
    case 'object':
      return createObject(box, { label });
  }
}

/**
 * The draft with an inspector field's change applied by the inspector's own rule
 * (`updateItem`: only the fields its type has, a frame's standard size following its size, a
 * shape only where it fits), on a wall of its own that holds nothing else.
 */
function changedDraft(draft: GalleryItem, change: ItemChange): GalleryItem {
  const scratch = createDocStore({ ...createEmptyDoc(), items: { [draft.id]: draft }, itemOrder: [draft.id] });
  updateItem(scratch, draft.id, change);
  return scratch.getState().doc.items[draft.id] ?? draft;
}

/**
 * `n` copies of the draft, each labelled as the library would label it on `doc` (`Frame 3`, `Frame 4`…).
 * `addOwnedPieces` gives each its own id.
 */
function copiesOf(doc: WallDoc, draft: GalleryItem, n: number): GalleryItem[] {
  const out: GalleryItem[] = [];
  let working = doc;
  for (let i = 0; i < n; i++) {
    const copy: GalleryItem = { ...draft, label: nextItemLabel(working, draft.type) };
    out.push(copy);
    working = { ...working, items: { ...working.items, [`copy-${i}` as ItemId]: copy } };
  }
  return out;
}

/** What the draft is, in a line: the product's name, or the kind of piece. */
function draftName(draft: GalleryItem): string {
  if (draft.type === 'frame' && draft.productRef !== undefined) return draft.productRef.product;
  return ITEM_TYPE_NAMES[draft.type];
}

/** Its size, and a product's finish: `16" × 20" · Black`. */
function draftDetail(draft: GalleryItem, unit: UnitSystem): string {
  const size = formatDocSize(draft.rect.w, draft.rect.h, unit);
  if (draft.type !== 'frame' || draft.productRef === undefined) return size;
  const finish = finishLabel(draft.productRef.finish);
  return finish === '' ? size : `${size} · ${finish}`;
}

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** A brand, or Other: a button the width of the panel, its name over a line about it. */
const CHOICE = [
  'flex w-full flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left outline-none hover:bg-muted',
  'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70',
].join(' ');

function Choice({ name, meta, onClick }: { name: string; meta: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className={CHOICE} onClick={onClick}>
        <span className="text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>
      </button>
    </li>
  );
}

/** Who made it: the catalogue's retailers, each with how many products it has, then Other. */
function BrandScreen({
  headingId,
  onBrand,
  onOther,
}: {
  headingId: string;
  onBrand: (brand: string) => void;
  onOther: () => void;
}) {
  const { status, catalog, retry } = useCatalogStatus();
  const brands = catalog === null ? [] : [...catalog.retailers].sort((a, b) => a.localeCompare(b));
  const count = (brand: string): number => catalog?.products.filter((p) => p.retailer === brand).length ?? 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3">
      {catalog === null &&
        (status === 'failed' ? (
          <div role="alert" className="flex flex-col items-start gap-2 text-sm">
            <p>Brands did not load. Try again, or choose Other.</p>
            <Button variant="outline" size="sm" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Loading brands…
          </p>
        ))}
      <ul aria-labelledby={headingId} className="flex flex-col gap-1.5">
        {brands.map((brand) => (
          <Choice key={brand} name={brand} meta={plural(count(brand), 'product')} onClick={() => onBrand(brand)} />
        ))}
        <Choice name="Other" meta="Not listed, or not a frame" onClick={onOther} />
      </ul>
    </div>
  );
}

/** What a piece no brand lists is: its kind, its size, then that kind's own fields, the inspector's, on the draft. */
function DetailsScreen({
  headingId,
  draft,
  unit,
  onDraft,
  onNext,
}: {
  headingId: string;
  draft: GalleryItem;
  unit: UnitSystem;
  onDraft: (draft: GalleryItem) => void;
  onNext: () => void;
}) {
  const fields = { unit, change: (change: ItemChange) => onDraft(changedDraft(draft, change)) };
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="px-3 pb-1">
        <Segmented
          type="single"
          aria-labelledby={headingId}
          className="w-full"
          value={draft.type}
          // Radix reports '' when the pressed item is pressed again; one kind is always on.
          onValueChange={(value) => {
            const kind = KINDS.find((k) => k.value === value);
            if (kind === undefined || kind.value === draft.type) return;
            onDraft(otherDraft(docStore.getState().doc, kind.value, draft.rect.w, draft.rect.h));
          }}
        >
          {KINDS.map((k) => (
            <SegmentedItem key={k.value} value={k.value}>
              {k.text}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <div className={SECTION}>
        {draft.type === 'frame' && <FramePlacement item={draft} position={false} {...fields} />}
        {draft.type === 'canvas' && <CanvasPlacement item={draft} position={false} {...fields} />}
        {draft.type === 'mirror' && <MirrorPlacement item={draft} position={false} {...fields} />}
        {draft.type === 'object' && <ObjectPlacement item={draft} position={false} {...fields} />}
      </div>
      {draft.type === 'frame' && <FrameStyle item={draft} {...fields} />}
      {draft.type === 'canvas' && <CanvasStyle item={draft} {...fields} />}
      {draft.type === 'mirror' && <MirrorStyle item={draft} {...fields} />}
      {draft.type === 'object' && <ObjectStyle item={draft} {...fields} />}
      <div className="border-t px-3 py-3">
        <Button size="sm" onClick={onNext}>
          Choose how many
        </Button>
      </div>
    </div>
  );
}

/** How many of the piece: a number from 1 to 20 with a button either side, and Add to wall. */
function QuantityScreen({ draft, unit, onAdd }: { draft: GalleryItem; unit: UnitSystem; onAdd: (n: number) => void }) {
  const [quantity, setQuantity] = useState(1);
  // The latest committed number: the field commits on blur, which comes just before Add's click.
  const latest = useRef(quantity);
  const set = (n: number): void => {
    latest.current = clampQuantity(n);
    setQuantity(latest.current);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3">
      <p className="flex flex-col">
        <span className="text-sm font-medium">{draftName(draft)}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{draftDetail(draft, unit)}</span>
      </p>
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <WholeNumberField
            label="Quantity"
            value={quantity}
            validate={(n) => (n < 1 || n > PICKER_MAX_QUANTITY ? `Enter a number from 1 to ${PICKER_MAX_QUANTITY}` : null)}
            onCommit={set}
          />
        </div>
        {/* At a limit the button is off; its reason is on a wrapper too, so it shows while disabled. */}
        <span title={quantity <= 1 ? 'One is the fewest.' : undefined}>
          <Button
            variant="outline"
            size="icon"
            aria-label="One fewer"
            aria-description={quantity <= 1 ? 'One is the fewest.' : undefined}
            disabled={quantity <= 1}
            onClick={() => set(quantity - 1)}
          >
            <Minus aria-hidden />
          </Button>
        </span>
        <span title={quantity >= PICKER_MAX_QUANTITY ? `${PICKER_MAX_QUANTITY} is the most.` : undefined}>
          <Button
            variant="outline"
            size="icon"
            aria-label="One more"
            aria-description={quantity >= PICKER_MAX_QUANTITY ? `${PICKER_MAX_QUANTITY} is the most.` : undefined}
            disabled={quantity >= PICKER_MAX_QUANTITY}
            onClick={() => set(quantity + 1)}
          >
            <Plus aria-hidden />
          </Button>
        </span>
      </div>
      <p className="text-xs text-muted-foreground">Nothing is added until you choose Add to wall.</p>
      <Button
        size="sm"
        className="self-start"
        onClick={(e) => {
          // A number still showing an error was not taken: fix it first.
          const invalid = firstInvalidField(e.currentTarget.parentElement);
          if (invalid !== null) return invalid.focus();
          onAdd(latest.current);
        }}
      >
        Add to wall
      </Button>
    </div>
  );
}

/**
 * Step 5: the pieces a person already owns, one at a time. Who made it (a brand from the
 * catalogue, or Other), which product (or, for Other, what it is and its details, in the
 * inspector's own fields), how many, then Add to wall: that many owned pieces go on the wall
 * at once, each beside the last (`addOwnedPieces`: no layout engine, nothing moves, one undo
 * step). Then the running list of what has been added, and again.
 *
 * Each screen has a way back to the one before, named for where it goes so it is not taken for
 * the panel's own Back, and moves focus to its heading. The step fills the panel's height and
 * each screen scrolls by itself.
 */
export function PiecesStep() {
  const doc = useDocStore((s) => s.doc);
  const unit = doc.displayUnit;
  const owned = ownedPieces(doc).length;
  const [screen, setScreen] = useState<Screen>(() =>
    ownedPieces(docStore.getState().doc).length === 0 ? { at: 'brand' } : { at: 'list' },
  );
  // The brand screen's search, filters and chosen finishes are its own (the Library's are untouched), fresh for each brand.
  const [browse, setBrowse] = useState(createBrowseSource);
  /** Said under the list's heading after an Add: how many went on the wall. */
  const [added, setAdded] = useState<string | null>(null);
  // The details form's latest draft: a field commits on blur, which comes just before the Next click.
  const latestDraft = useRef<GalleryItem | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  // Each screen after the first announces itself: focus goes to its heading. The step's own title has it on arrival.
  const shown = useRef(screen.at);
  useEffect(() => {
    if (shown.current === screen.at) return;
    shown.current = screen.at;
    heading.current?.focus();
  }, [screen.at]);

  const go = (next: Screen): void => {
    if (next.at !== 'list') setAdded(null);
    if (next.at === 'details') latestDraft.current = next.draft;
    setProblem(null);
    setScreen(next);
  };
  const toBrand: Screen = { at: 'brand' };

  let title: string;
  let back: { label: string; name: string; to: Screen } | null = null;
  let body: ReactNode;
  switch (screen.at) {
    case 'list':
      title = 'My frames';
      body = <ListScreen owned={owned} onAdd={() => go(toBrand)} />;
      break;
    case 'brand':
      title = 'Who made it?';
      if (owned > 0) back = { label: 'My frames', name: 'Back to My frames', to: { at: 'list' } };
      body = (
        <BrandScreen
          headingId={headingId}
          onBrand={(brand) => {
            setBrowse(createBrowseSource());
            go({ at: 'product', brand });
          }}
          onOther={() => {
            const draft = otherDraft(docStore.getState().doc, 'frame', OTHER_SIZE.w, OTHER_SIZE.h);
            go({ at: 'details', draft });
          }}
        />
      );
      break;
    case 'product':
      title = screen.brand;
      back = { label: 'Brands', name: 'Back to brands', to: toBrand };
      body = (
        <BrowseProvider source={browse}>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ProductBrowser
              idPrefix="pieces"
              retailer={screen.brand}
              orientation="portrait"
              filtersSide="left"
              filtersAnchor={panel}
              // A size picked is the frame the Library would add for it, in portrait: on to how many.
              chipProps={(entry) => ({
                onClick: () => {
                  const draft = createPiece(docStore.getState().doc, productPiece(entry), 'portrait', ORIGIN);
                  go({ at: 'quantity', draft });
                },
              })}
            />
          </div>
        </BrowseProvider>
      );
      break;
    case 'details':
      title = 'What is it?';
      back = { label: 'Brands', name: 'Back to brands', to: toBrand };
      body = (
        <>
          <DetailsScreen
            headingId={headingId}
            draft={screen.draft}
            unit={unit}
            onDraft={(draft) => {
              latestDraft.current = draft;
              setProblem(null);
              setScreen({ at: 'details', draft });
            }}
            onNext={() => {
              // A field still showing an error was not taken: the draft is not what it says.
              const invalid = firstInvalidField(panel.current);
              if (invalid !== null) {
                setProblem('Fix the field above, then choose how many.');
                return invalid.focus();
              }
              go({ at: 'quantity', draft: latestDraft.current ?? screen.draft });
            }}
          />
          {problem !== null && (
            <p role="alert" className="shrink-0 border-t px-3 py-2 text-xs text-destructive">
              {problem}
            </p>
          )}
        </>
      );
      break;
    case 'quantity': {
      title = 'How many?';
      const { draft } = screen;
      const ref = draft.type === 'frame' ? draft.productRef : undefined;
      back =
        ref !== undefined
          ? { label: ref.retailer, name: `Back to ${ref.retailer}`, to: { at: 'product', brand: ref.retailer } }
          : { label: 'Details', name: 'Back to details', to: { at: 'details', draft } };
      body = (
        <QuantityScreen
          draft={draft}
          unit={unit}
          onAdd={(n) => {
            const copies = copiesOf(docStore.getState().doc, draft, n);
            const ids = addOwnedPieces(docStore, uiStore, copies, n === 1 ? 'Add piece' : `Add ${n} pieces`);
            // A wall that cannot take that many more: nothing was added and the canvas says why. The screen stays, to take
            // fewer.
            if (ids.length === 0 && ids.notPlaced === 0) return;
            go({ at: 'list' });
            // Pieces with no spot left on the wall are in My frames, not hidden under others: say how many.
            const missed = ids.notPlaced;
            const notFit =
              missed === 0 ? '' : missed === 1 ? ' 1 did not fit: it is in My frames, not placed.' : ` ${missed} did not fit: they are in My frames, not placed.`;
            setAdded(`${ids.length} added to the wall.${notFit}`);
          }}
        />
      );
      break;
    }
  }

  const way = back;
  return (
    <div ref={panel} data-part="pieces-step" data-screen={screen.at} className="flex min-h-0 flex-1 flex-col pt-3">
      <div className="flex shrink-0 flex-col items-start px-3 pb-2">
        {way !== null && (
          <Button
            variant="link"
            size="sm"
            className="mb-1 h-auto px-0 py-0.5"
            aria-label={way.name}
            onClick={() => go(way.to)}
          >
            <ArrowLeft data-icon="inline-start" aria-hidden />
            {way.label}
          </Button>
        )}
        {/* A section of the step: an h3 under the step's title, the panel's h2, in onboarding and on its own alike. */}
        <h3 ref={heading} id={headingId} tabIndex={-1} className="text-sm font-semibold outline-none">
          {title}
        </h3>
        {/* Always there, so it is announced when it fills (after an Add, with the list); empty, it takes no room. */}
        <p role="status" className="mt-1 text-xs text-muted-foreground empty:mt-0">
          {added}
        </p>
      </div>
      {body}
    </div>
  );
}

/** The pieces added so far, as My frames lists them (no drag here), and Add another piece. */
function ListScreen({ owned, onAdd }: { owned: number; onAdd: () => void }) {
  const addButton = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {owned === 0 && <p className="px-3 text-sm text-muted-foreground">No pieces added yet.</p>}
      <MyFrames setup={{ fallback: addButton }} />
      <div className="px-3 pt-2 pb-3">
        <Button ref={addButton} variant="outline" size="sm" onClick={onAdd}>
          <Plus data-icon="inline-start" />
          {owned === 0 ? 'Add a piece' : 'Add another piece'}
        </Button>
      </div>
    </div>
  );
}
