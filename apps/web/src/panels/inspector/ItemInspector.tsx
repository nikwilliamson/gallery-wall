import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { collisionsForItem, describeCollision, selectCollisions } from '../../doc/collisions';
import { formatDocSize } from '../../doc/display';
import { framePrint } from '../../doc/framing';
import { isEffectivelyLocked, lockedChild, lockingGroup, lockingShelf } from '../../doc/groups';
import { canRotate, itemName, ITEM_TYPE_NAMES } from '../../doc/items';
import { WALL_OBJECT_CATEGORY_NOUN } from '../../doc/wallObjects';
import { parentShelf } from '../../doc/shelves';
import type { FrameItem, GalleryItem, ItemId, UnitSystem } from '../../doc/types';
import { removeItem, setOwned, updateItem, type ItemChange } from '../../store/actions/items';
import { rotatePieces, setItemsLocked, setMountFixed } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { ArrangeSection } from './ArrangeSection';
import { CanvasPlacement, CanvasStyle } from './CanvasFields';
import { CheckField, TextField } from './fields';
import { FramePlacement, FrameStyle } from './FrameFields';
import { LockedNote } from './itemFields';
import { OrderButtons } from './OrderButtons';
import { MirrorPlacement, MirrorStyle } from './MirrorFields';
import { ObjectPlacement, ObjectStyle } from './ObjectFields';
import { ProductFields, UnlinkedNote, useUnlinkedFrom } from './ProductFields';
import { ShelfPlacement, ShelfStyle } from './ShelfFields';
import { TvPlacement, TvStyle } from './TvFields';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

export function removeItemAndDeselect(id: ItemId): void {
  removeItem(docStore, id);
  const ui = uiStore.getState();
  ui.setSelection(ui.selection.filter((selected) => selected !== id));
}

// Told apart by shape as well as colour: an overlap is a solid dot, too close is a ring.
const DOT = { red: 'bg-overlap', amber: 'border-2 border-too-close' } as const;

/**
 * The selected piece's collisions in plain words, red first, straight under its name where
 * they can't be missed. Nothing when it has none.
 */
function Warnings({ id }: { id: ItemId }) {
  const doc = useDocStore((s) => s.doc);
  const own = collisionsForItem(selectCollisions(doc), id);
  if (own.length === 0) return null;
  return (
    <ul aria-label="Collisions" className="flex flex-col gap-1 rounded-md bg-muted/60 px-2 py-1.5">
      {own.map((c) => (
        <li key={`${c.kind}:${c.otherId ?? ''}`} data-severity={c.severity} className="flex items-baseline gap-2 text-xs">
          <span aria-hidden className={`size-2 shrink-0 -translate-y-px rounded-full ${DOT[c.severity]}`} />
          <span>{describeCollision(doc, c)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Shown in the inspector when a gallery piece is selected. */
export function ItemInspector({ item }: { item: GalleryItem }) {
  const unit = useDocStore((s) => s.doc.displayUnit);
  // A locked group around the piece pins it as its own lock would (LOCK-2).
  const holder = useDocStore((s) => (item.locked ? null : lockingGroup(s.doc, item.id)));
  const pinned = useDocStore((s) => isEffectivelyLocked(s.doc, item.id));
  // The shelf the piece sits on (A-12), and whether that shelf holds it in place.
  const shelf = useDocStore((s) => parentShelf(s.doc, item.id) ?? null);
  const shelfHolds = useDocStore((s) => !item.locked && lockingShelf(s.doc, item.id) !== null);
  // A shelf that is not locked itself, held where it is by a locked piece standing on it.
  const heldBy = useDocStore((s) => (item.locked || lockingGroup(s.doc, item.id) !== null ? null : lockedChild(s.doc, item.id)));
  const change = (c: ItemChange): void => updateItem(docStore, item.id, c);
  const fields = { unit, change };
  // A product frame leads with its product. An edit that makes it a frame of its own says so, in the product's place, until another piece is selected.
  const product = item.type === 'frame' ? item.productRef : undefined;
  const unlinkedFrom = useUnlinkedFrom(item.id, product);
  // The position and size fields read `locked` to know whether they can be typed in.
  const placed = pinned && !item.locked ? { ...item, locked: true } : item;
  // Rotate's hint, or why it is off: on a wrapper too, so it still shows while the button is disabled.
  const rotateHint =
    item.type === 'tv'
      ? 'TVs stay landscape'
      : pinned
        ? 'Locked, so it does not turn.'
        : shelf !== null
          ? 'Turn the piece a quarter turn; it stays standing on its shelf (R)'
          : 'Turn the piece a quarter turn about its centre (R)';

  return (
    // Keyed so a draft typed for one piece never lands on the next one selected.
    <div key={item.id} data-inspector-for={item.id}>
      {item.type === 'frame' && product !== undefined ? (
        <ProductFields item={item} product={product} />
      ) : (
        unlinkedFrom !== null && <UnlinkedNote product={unlinkedFrom} />
      )}
      <section aria-labelledby="item-heading" className={SECTION}>
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="item-heading" className={`min-w-0 truncate ${SECTION_TITLE}`}>
            {itemName(item)}
          </h3>
          <span className="shrink-0 text-xs text-muted-foreground">
            {item.type === 'object' && item.catalogRef !== null ? WALL_OBJECT_CATEGORY_NOUN[item.catalogRef.category] : ITEM_TYPE_NAMES[item.type]}
            {/* A tilt mount looks the same from the front: this tag is the only place it shows. */}
            {item.type === 'tv' && item.mount === 'tilt' && (
              <span data-testid="tv-mount-tag" className="ml-1.5 rounded-sm border px-1 py-px text-[0.6875rem] leading-none">
                tilt
              </span>
            )}
          </span>
        </div>
        {item.type === 'frame' && item.holds !== undefined && <HoldsNote item={item} unit={unit} />}
        <Warnings id={item.id} />
        <TextField label="Label" value={item.label} onCommit={(label) => change({ label })} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <CheckField
            label="Locked"
            title="Pins position and size. Colours, mat and label can still be changed."
            checked={item.locked}
            onChange={(locked) => setItemsLocked(docStore, [item.id], locked)}
          />
          <CheckField
            label="Already hung"
            title="It already hangs in your room. Ticking this locks it and ticks I have this."
            checked={item.mountFixed}
            onChange={(on) => setMountFixed(docStore, item.id, on)}
          />
          <CheckField
            label="I have this"
            title="Yours already. It stays in My frames and off the shopping list."
            checked={item.owned === true}
            onChange={(owned) => setOwned(docStore, [item.id], owned)}
          />
        </div>
        {placed.type === 'frame' && <FramePlacement item={placed} {...fields} />}
        {placed.type === 'canvas' && <CanvasPlacement item={placed} {...fields} />}
        {placed.type === 'mirror' && <MirrorPlacement item={placed} {...fields} />}
        {placed.type === 'tv' && <TvPlacement item={placed} {...fields} />}
        {placed.type === 'shelf' && <ShelfPlacement item={placed} {...fields} />}
        {placed.type === 'object' && <ObjectPlacement item={placed} {...fields} />}
        <OrderButtons id={item.id} />
        {(canRotate(item) || item.type === 'tv') && (
          <span title={rotateHint} className="self-start">
            <Button
              variant="outline"
              size="sm"
              aria-description={rotateHint}
              disabled={pinned || !canRotate(item)}
              onClick={() => rotatePieces(docStore, [item.id])}
            >
              <RotateCw data-icon="inline-start" />
              Rotate 90°
            </Button>
          </span>
        )}
        {item.locked && <LockedNote />}
        {shelf !== null && (
          <p data-testid="on-shelf-note" className="text-xs text-muted-foreground">
            On {itemName(shelf)}: it moves with the shelf. Drag it off to take it down.
            {shelfHolds && ' The shelf is locked, so this piece stays where it is.'}
          </p>
        )}
        {heldBy !== null && (
          <p data-testid="held-by-child-note" className="text-xs text-muted-foreground">
            Held in place by a locked piece on it: {itemName(heldBy)}. Unlock that piece to move the shelf.
          </p>
        )}
        {holder !== null && (
          <p data-testid="group-locked-note" className="text-xs text-muted-foreground">
            Held in place by {holder.name}, which is locked. Style still changes.
          </p>
        )}
      </section>
      <ArrangeSection ids={[item.id]} />
      {item.type === 'frame' && <FrameStyle item={item} {...fields} />}
      {item.type === 'canvas' && <CanvasStyle item={item} {...fields} />}
      {placed.type === 'mirror' && <MirrorStyle item={placed} {...fields} />}
      {placed.type === 'tv' && <TvStyle item={placed} {...fields} />}
      {placed.type === 'object' && <ObjectStyle item={placed} {...fields} />}
      {/* A locked shelf's brackets and gap are style, and still change. */}
      {placed.type === 'shelf' && <ShelfStyle item={placed} {...fields} />}
      <div className="border-t p-3">
        {/* Works on a locked piece too: a lock guards against the Delete key, not this button. A piece the person owns
            comes off the wall into My frames, so the button says so. */}
        <Button
          variant="outline"
          size="sm"
          title={item.owned === true ? 'Off the wall. It stays in My frames.' : undefined}
          onClick={() => removeItemAndDeselect(item.id)}
        >
          {item.owned === true ? 'Take down' : 'Remove'}
        </Button>
      </div>
    </div>
  );
}

/** What a frame Fill the wall added is for, and the print it takes: `For a photograph · 8" × 10" print`. */
function HoldsNote({ item, unit }: { item: FrameItem; unit: UnitSystem }) {
  const print = framePrint(item);
  return (
    <p data-testid="frame-holds" data-holds={item.holds} className="text-xs text-muted-foreground">
      {item.holds === 'photo' ? 'For a photograph' : 'For artwork'}
      {print !== null && ` · ${formatDocSize(print.w, print.h, unit)} print`}
    </p>
  );
}
