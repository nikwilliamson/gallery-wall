import { fixtureRect, sx } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { formatDocLength, formatDocSize } from '../../doc/display';
import type { FixtureId, ItemId } from '../../doc/types';
import { boundsOf } from '../../interaction/move';
import { selectedItems } from '../../interaction/selection';
import { deleteSelection, setItemsLocked } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';

/**
 * Shown in the inspector when more than one thing is selected: how many, the size and
 * position of the selection as a whole, and the two things that apply to all of it, lock
 * and remove. Editing shared values ("Mixed") arrives with M1.8.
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

  return (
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
          when the rest move, and Delete leaves them.
        </p>
      )}
      <div className="flex gap-2">
        {items.length > 0 && (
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
        )}
        <Button variant="outline" size="sm" onClick={() => deleteSelection(docStore, uiStore)}>
          Remove
        </Button>
      </div>
    </section>
  );
}
