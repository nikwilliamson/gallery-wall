import { fixtureRect, sx } from '@salon/geometry';
import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sharedValue } from '../../doc/bulk';
import { formatDocLength, formatDocSize } from '../../doc/display';
import { GROUP_REFUSALS, groupItems, isEffectivelyLocked, selectionUnits, withEffectiveLocks } from '../../doc/groups';
import { canRotate } from '../../doc/items';
import { HORIZONTAL_REF_LABELS, VERTICAL_REF_LABELS } from '../../doc/position';
import type { FixtureId } from '../../doc/types';
import { boundsOf } from '../../interaction/move';
import { lockedFixtureIds, removableIds, selectedItems } from '../../interaction/selection';
import { groupSelection, ungroupSelection } from '../../store/actions/groups';
import { setOwned } from '../../store/actions/items';
import { deleteSelection, rotatePieces, setItemsLocked } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { useWallEditStore, wallEditStore } from '../../wallEdit/useWallEditStore';
import { ArrangeSection } from './ArrangeSection';
import { BulkFields } from './BulkFields';
import { CheckField } from './fields';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

/**
 * Shown in the inspector when more than one thing is selected, in the same order as one
 * piece's inspector: the selection as a whole, headed "Selection" (how many is the
 * inspector's heading), with its size and position, lock, rotate, group and ungroup, then Arrange, then the style
 * fields the pieces have in common with "Mixed" where they differ (SEL-4), and Remove
 * last. A selected group counts as one thing here; its style fields are those of the
 * pieces in it.
 */
export function SelectionSummary({ ids }: { ids: readonly string[] }) {
  const doc = useDocStore((s) => s.doc);
  const setup = useWallEditStore((s) => s);
  // Each selected piece and group, once; and every gallery piece they stand for.
  const units = selectionUnits(doc, ids);
  const items = units.flatMap((u) => u.leaves);
  // Wall features in the selection: outside the wall-features step they never move and Delete leaves them.
  const fixedFeatures = lockedFixtureIds(doc, ids, setup).length;
  // Why Remove is off, or null when something selected can be removed.
  const removeBlocked =
    removableIds(doc, ids, setup).length === 0 ? 'Nothing selected can be removed: locked pieces and wall features stay.' : null;
  const rects = [
    ...units.map((u) => u.rect),
    ...ids.flatMap((id) => {
      const fixture = doc.fixtures[id as FixtureId];
      return fixture === undefined ? [] : [fixtureRect(fixture)];
    }),
  ];
  const bounds = boundsOf(rects);
  const unit = doc.displayUnit;
  const allLocked = units.length > 0 && units.every((u) => u.locked);
  const lockedCount = units.filter((u) => u.pinned).length;
  // Rotate turns the pieces picked one by one; a group does not rotate.
  const turnable = selectedItems(doc, ids).filter((item) => !isEffectivelyLocked(doc, item.id) && canRotate(item));
  const hasGroup = units.some((u) => u.kind === 'group');
  const grouping = groupItems(doc, ids);
  // Whatever the pieces are: owning one is not a matter of its type.
  const owned = sharedValue(items.map((item) => item.owned === true));
  const groupBlocked = grouping.ok ? null : units.length < 2 ? GROUP_REFUSALS['too-few'] : grouping.message;

  return (
    // Keyed on what is selected, so a draft or a refusal typed for one selection never shows on the next.
    <div key={ids.join(' ')} data-testid="selection-inspector">
      <section aria-labelledby="selection-heading" data-testid="selection-summary" className={SECTION}>
        <h3 id="selection-heading" className={SECTION_TITLE}>
          Selection
        </h3>
        {bounds !== null && (
          // Of the selection's bounding box: its left and bottom edges, said in full as on one piece.
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 text-xs tabular-nums">
            <dt className="text-muted-foreground">Size</dt>
            <dd>{formatDocSize(sx(bounds.w), sx(bounds.h), unit)}</dd>
            <dt className="text-muted-foreground">{HORIZONTAL_REF_LABELS.left}</dt>
            <dd>{formatDocLength(sx(bounds.x), unit)}</dd>
            <dt className="text-muted-foreground">{VERTICAL_REF_LABELS.floor}</dt>
            <dd>{formatDocLength(sx(bounds.y), unit)}</dd>
          </dl>
        )}
        {lockedCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {lockedCount === units.length && units.length === ids.length ? 'All locked' : `${lockedCount} locked`}: locked pieces stay put
            when the rest move, and Delete leaves them. Their style still changes.
          </p>
        )}
        {fixedFeatures > 0 && (
          <p data-testid="wall-feature-note" className="text-xs text-muted-foreground">
            {fixedFeatures === 1 ? '1 wall feature is' : `${fixedFeatures} wall features are`} part of the wall and{' '}
            {fixedFeatures === 1 ? 'stays' : 'stay'} put.
          </p>
        )}
        {units.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setItemsLocked(
                  docStore,
                  units.map((u) => u.id),
                  !allLocked,
                )
              }
            >
              {allLocked ? 'Unlock' : 'Lock'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              title={turnable.length === 0 && hasGroup ? 'A group does not rotate. Double-click it to rotate a piece inside it.' : 'Turn each unlocked piece a quarter turn about its own centre (R)'}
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
            {/* Not `disabled` when it can't be done: the click then says why, over the canvas. */}
            <Button
              variant="outline"
              size="sm"
              title={groupBlocked ?? 'Group these pieces so they select and move as one (Cmd/Ctrl+G)'}
              aria-disabled={groupBlocked !== null || undefined}
              className={groupBlocked !== null ? 'opacity-45' : undefined}
              onClick={() => groupSelection(docStore, uiStore)}
            >
              Group
            </Button>
            {hasGroup && (
              <Button variant="outline" size="sm" title="Dissolve the selected groups; their pieces stay where they are (Shift+Cmd/Ctrl+G)" onClick={() => ungroupSelection(docStore, uiStore)}>
                Ungroup
              </Button>
            )}
          </div>
        )}
        {items.length > 0 && (
          <CheckField
            label="I have these"
            title="Yours already. They stay in My frames and off the shopping list."
            checked={owned.kind === 'same' && owned.value}
            mixed={owned.kind === 'mixed'}
            onChange={(on) =>
              setOwned(
                docStore,
                items.map((item) => item.id),
                on,
              )
            }
          />
        )}
      </section>
      <ArrangeSection ids={ids} />
      <BulkFields items={withEffectiveLocks(doc, items)} unit={unit} />
      <div className="border-t p-3">
        {/* Off when only locked pieces and wall features are selected; the wrapper shows why while it is disabled. */}
        <span title={removeBlocked ?? undefined} className="inline-block">
          <Button
            variant="outline"
            size="sm"
            disabled={removeBlocked !== null}
            aria-description={removeBlocked ?? undefined}
            onClick={() => deleteSelection(docStore, uiStore, wallEditStore.getState())}
          >
            Remove
          </Button>
        </span>
      </div>
    </div>
  );
}
