import { rect } from '@salon/geometry';
import { useId, type ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import type { GalleryItem, Rect, Sx, UnitSystem } from '../../doc/types';
import type { Check } from '../../doc/validate';
import type { ItemChange } from '../../store/actions/items';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';

/** What the per-type field groups are given. */
export interface ItemFieldsProps<T extends GalleryItem> {
  item: T;
  unit: UnitSystem;
  change: (change: ItemChange) => void;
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
 * Where the piece is and how big. Position is measured to its left and bottom edges, and
 * the labels say so: a tape measure finds an edge, not a centre. Typing a new size keeps
 * those two edges where they are. All of it is disabled while the piece is locked.
 */
export function PlacementFields({
  item,
  unit,
  change,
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
      <LengthField
        label="From left (left edge)"
        value={x}
        unit={unit}
        allowNegative
        disabled={disabled}
        onCommit={(to) => change({ rect: rect(to, y, w, h) })}
      />
      <LengthField
        label="From floor (bottom edge)"
        value={y}
        unit={unit}
        allowNegative
        disabled={disabled}
        onCommit={(to) => change({ rect: rect(x, to, w, h) })}
      />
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
  'h-7 w-full min-w-0 rounded-md border border-input bg-transparent px-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50';
