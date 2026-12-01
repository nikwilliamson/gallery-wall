import { fixtureRect, sx } from '@salon/geometry';
import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDocLength, formatDocSize } from '../../doc/display';
import { canRotate } from '../../doc/items';
import type { FixtureId, ItemId } from '../../doc/types';
import { boundsOf } from '../../interaction/move';
import { selectedItems } from '../../interaction/selection';
import { deleteSelection, rotatePieces, setItemsLocked } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { ArrangeSection } from './ArrangeSection';
import { BulkFields } from './BulkFields';

/**
 * Shown in the inspector when more than one thing is selected, in the same order as one
 * piece's inspector: what is selected (how many, and the size and position of the
 * selection as a whole), lock and rotate, then Arrange, then the style fields the pieces
 * have in common with "Mixed" where they differ (SEL-4), and Remove last.
 */
export function SelectionSummary({ ids }: { ids: readonly string[] }) {
  const doc = useDocStore((s) => s.doc);
  const items = selectedItems(doc, ids);
  const rects = ids.flatMap((id) => {
    const item = doc.items[id as ItemId];
    if (item !== undefined) return [item.rect];
    const fixture = doc.fixtures[id as FixtureId];
    return fixture === undefined ? [] : [fixtureRect(fixture)];
  });
  const bounds = boundsOf(rects);
  const unit = doc.displayUnit;
  const allLocked = items.length > 0 && items.every((item) => item.locked);
  const lockedCount = items.filter((item) => item.locked).length;
  const turnable = items.filter((item) => !item.locked && canRotate(item));

  return (
    // Keyed on what is selected, so a draft or a refusal typed for one selection never shows on the next.
    <div key={ids.join(' ')} data-testid="selection-inspector">
      <section aria-labelledby="selection-heading" data-testid="selection-summary" className="flex flex-col gap-2.5 p-3">
        <h3 id="selection-heading" className="text-sm font-medium">
          {ids.length} pieces selected
        </h3>
        {bounds !== null && (
          <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs tabular-nums">
            <dt className="text-muted-foreground">Size</dt>
            <dd>{formatDocSize(sx(bounds.w), sx(bounds.h), unit)}</dd>
            <dt className="text-muted-foreground">From left</dt>
            <dd>{formatDocLength(sx(bounds.x), unit)}</dd>
            <dt className="text-muted-foreground">From floor</dt>
            <dd>{formatDocLength(sx(bounds.y), unit)}</dd>
          </dl>
        )}
        {lockedCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {lockedCount === items.length && items.length === ids.length ? 'All locked' : `${lockedCount} locked`}: locked pieces stay put
            when the rest move, and Delete leaves them. Their style still changes.
          </p>
        )}
        {items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setItemsLocked(
                  docStore,
                  items.map((item) => item.id),
                  !allLocked,
                )
              }
            >
              {allLocked ? 'Unlock' : 'Lock'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              title="Turn each unlocked piece a quarter turn about its own centre (R)"
              disabled={turnable.length === 0}
              onClick={() =>
                rotatePieces(
                  docStore,
                  turnable.map((item) => item.id),
                )
              }
            >
              <RotateCw data-icon="inline-start" />
              Rotate 90°
            </Button>
          </div>
        )}
      </section>
      <ArrangeSection ids={ids} />
      <BulkFields items={items} unit={unit} />
      <div className="border-t p-3">
        <Button variant="outline" size="sm" onClick={() => deleteSelection(docStore, uiStore)}>
          Remove
        </Button>
      </div>
    </div>
  );
}
