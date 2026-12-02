import { rect as makeRect, sx } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { layoutSession } from '../../app/layoutSession';
import { itemName } from '../../doc/items';
import { bracketSpec, describeShelfFit, MAX_BRACKETS, MIN_BRACKETS, shelfArrangeBlocked, shelfBrackets, shelfChildren } from '../../doc/shelves';
import type { ItemId, ShelfItem, Sx } from '../../doc/types';
import { checkBracketInset } from '../../doc/validate';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { Section } from './fields';
import { FieldRow, SELECT_CLASS, type ItemFieldsProps } from './itemFields';
import { LengthField } from './LengthField';
import { PositionFields } from './PositionFields';
import { Callout } from '../../ui/Callout';

const BRACKET_COUNTS = Array.from({ length: MAX_BRACKETS - MIN_BRACKETS + 1 }, (_, i) => MIN_BRACKETS + i);

/**
 * Where the shelf is and how big: its length is the piece's width and its thickness the
 * height. Typing a thickness keeps the top surface where it is, so what is on the shelf
 * stays put; a shelf that moves takes its pieces with it.
 */
export function ShelfPlacement({ item, unit, change }: ItemFieldsProps<ShelfItem>) {
  const { x, y, w, h } = item.rect;
  const disabled = item.locked;
  return (
    <>
      <PositionFields id={item.id} rect={item.rect} allowNegative disabled={disabled} onMove={(to) => change({ rect: to })} />
      <LengthField label="Length" value={w} unit={unit} disabled={disabled} onCommit={(length) => change({ rect: makeRect(x, y, length, h) })} />
      <LengthField label="Thickness" value={h} unit={unit} disabled={disabled} onCommit={(thickness) => change({ rect: makeRect(x, y + h - thickness, w, thickness) })} />
    </>
  );
}

/** How the last run along this shelf ended. Outcomes for an earlier state of the wall are not shown. */
function ArrangeStatus({ item }: { item: ShelfItem }) {
  const layout = useUiStore((s) => s.layout);
  const revision = useDocStore((s) => s.revision);
  const unit = useDocStore((s) => s.doc.displayUnit);
  if (layout.status === 'idle' || layout.groupId !== item.id) return null;
  if (layout.status === 'running') return null;
  if (layout.revision !== revision) return null;
  if (layout.status === 'done') {
    const n = layout.summary.pieces;
    return (
      <p role="status" data-testid="shelf-arrange-status" data-status="done" className="text-xs text-muted-foreground">
        Arranged {n} {n === 1 ? 'piece' : 'pieces'} along the shelf.
      </p>
    );
  }
  if (layout.status === 'failed') {
    const { failure } = layout;
    const message = describeShelfFit({ reason: failure.reason, overflowW: failure.overflowW, pieces: failure.pieces, gap: failure.gaps.gap, gapThatFits: failure.gapThatFits }, unit);
    const gap = failure.gapThatFits;
    return (
      <Callout role="status" data-testid="shelf-arrange-status" data-status="failed" className="flex flex-col gap-1.5 rounded-md px-2 py-1.5 text-xs">
        <p className="font-medium">Nothing was moved.</p>
        <p>{message.text}</p>
        {gap !== null && message.gapAction !== null && (
          // The gap that fits becomes the shelf's gap, in the same undo step as the move.
          <Button variant="outline" size="sm" className="self-start bg-background" onClick={() => void layoutSession.run({ kind: 'shelf', id: item.id }, 'row', { gap })}>
            {message.gapAction}
          </Button>
        )}
      </Callout>
    );
  }
  return (
    <p role="alert" data-testid="shelf-arrange-status" data-status="error" className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
      {layout.message}
    </p>
  );
}

/**
 * The shelf itself: how far it stands out, its brackets, and what is on it. The brackets
 * are stored now and drawn under the board; they become wall marks with the hang guide
 * (v1.1). "Arrange pieces along the shelf" spaces what is on it at the shelf's own gap,
 * centered along it, bottoms on its top edge: one undo step.
 */
export function ShelfStyle({ item, unit, change }: ItemFieldsProps<ShelfItem>) {
  const doc = useDocStore((s) => s.doc);
  const children = shelfChildren(doc, item.id);
  const { w, h } = item.rect;
  const { count, inset } = bracketSpec(item);
  const setBrackets = (nextCount: number, nextInset: Sx): void => change({ hangPoints: shelfBrackets(w, h, nextCount, nextInset) });
  const blocked = shelfArrangeBlocked(doc, item.id, item.locked);
  const select = (id: ItemId): void => {
    uiStore.getState().setEnteredGroup(null);
    uiStore.getState().setSelection([id]);
  };

  return (
    <Section title="Shelf">
      <LengthField label="Depth" value={item.depth ?? sx(0)} unit={unit} allowZero onCommit={(depth) => change({ depth })} />
      <FieldRow label="Brackets">
        {(labelId) => (
          <select aria-labelledby={labelId} value={count} onChange={(e) => setBrackets(Number(e.target.value), inset)} className={SELECT_CLASS}>
            {/* A shelf from elsewhere may have a number the list does not offer: it is shown, not chosen. */}
            {!BRACKET_COUNTS.includes(count) && (
              <option value={count} disabled>
                {count}
              </option>
            )}
            {BRACKET_COUNTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
      </FieldRow>
      <LengthField
        label="End inset"
        value={inset}
        unit={unit}
        allowZero
        validate={checkBracketInset(w, unit)}
        onCommit={(next) => setBrackets(BRACKET_COUNTS.includes(count) ? count : MIN_BRACKETS, next)}
      />
      <LengthField label="Gap between pieces on the shelf" value={item.childGap} unit={unit} allowZero onCommit={(childGap) => change({ childGap })} />

      <div className="flex flex-col gap-1">
        <h4 id={`on-shelf-${item.id}`} className="text-xs text-muted-foreground">
          On this shelf
        </h4>
        {children.length === 0 ? (
          <p data-testid="shelf-empty" className="text-xs text-muted-foreground">
            Nothing yet. Drag a piece onto the shelf’s top edge.
          </p>
        ) : (
          <ul aria-labelledby={`on-shelf-${item.id}`} className="flex flex-col">
            {children.map((child) => (
              <li key={child.id}>
                <button
                  type="button"
                  data-shelf-child={child.id}
                  title="Select this piece"
                  onClick={() => select(child.id)}
                  className="w-full truncate rounded-sm px-1.5 py-0.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {itemName(child)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* Not `disabled` away: the title says why it cannot run. */}
      <span title={blocked ?? 'Space the pieces at the shelf’s gap, centered along it, bottoms on its top edge'} className="self-start">
        <Button variant="outline" size="sm" disabled={blocked !== null} onClick={() => void layoutSession.run({ kind: 'shelf', id: item.id }, 'row')}>
          Arrange pieces along the shelf
        </Button>
      </span>
      <ArrangeStatus item={item} />
    </Section>
  );
}
