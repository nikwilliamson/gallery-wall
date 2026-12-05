import { rect } from '@salon/geometry';
import { useId, type ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import type { GalleryItem, Rect, Sx, UnitSystem } from '../../doc/types';
import type { Check } from '../../doc/validate';
import type { ItemChange } from '../../store/actions/items';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';
import { PositionFields } from './PositionFields';

/** What the per-type field groups are given. */
export interface ItemFieldsProps<T extends GalleryItem> {
  item: T;
  unit: UnitSystem;
  change: (change: ItemChange) => void;
  /** False for a piece not on the wall yet (the pieces step's draft): its size only, no position. */
  position?: boolean;
}

/** Said under a locked piece's position and size, which are shown but can't be edited (LOCK-1). */
export function LockedNote() {
  return (
    <p data-testid="locked-note" className="text-xs text-muted-foreground">
      Locked: unlock to move or resize. Style still changes.
    </p>
  );
}

/**
 * Where the piece is and how big. Position is measured the way the piece's own reference
 * says (`PositionFields`): to its left and bottom edges unless that was changed. Typing a
 * new size keeps the left and bottom edges where they are. The inputs are disabled while
 * the piece is locked. With `position` false, only the size.
 */
export function PlacementFields({
  item,
  unit,
  change,
  position = true,
  checkWidth,
  checkHeight,
  diameter = false,
}: ItemFieldsProps<GalleryItem> & {
  checkWidth?: Check;
  checkHeight?: Check;
  /** A round piece: one Diameter field sets both width and height. */
  diameter?: boolean;
}) {
  const { x, y, w, h } = item.rect;
  const disabled = item.locked;
  const resize = (width: Sx, height: Sx): Rect => rect(x, y, width, height);
  return (
    <>
      {position && <PositionFields id={item.id} rect={item.rect} allowNegative disabled={disabled} onMove={(to) => change({ rect: to })} />}
      {diameter ? (
        <LengthField label="Diameter" value={w} unit={unit} validate={checkWidth} disabled={disabled} onCommit={(d) => change({ rect: resize(d, d) })} />
      ) : (
        <>
          <LengthField label="Width" value={w} unit={unit} validate={checkWidth} disabled={disabled} onCommit={(width) => change({ rect: resize(width, h) })} />
          <LengthField
            label="Height"
            value={h}
            unit={unit}
            validate={checkHeight}
            disabled={disabled}
            onCommit={(height) => change({ rect: resize(w, height) })}
          />
        </>
      )}
    </>
  );
}

/** A labelled row holding any control, lined up with the length fields. */
export function FieldRow({ label, children }: { label: string; children: (labelId: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={FIELD_ROW}>
      <Label id={id} className={FIELD_LABEL}>
        {label}
      </Label>
      {children(id)}
    </div>
  );
}

export const SELECT_CLASS =
  'h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 disabled:cursor-not-allowed disabled:opacity-50';
