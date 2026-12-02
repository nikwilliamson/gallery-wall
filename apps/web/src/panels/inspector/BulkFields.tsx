import { sx } from '@salon/geometry';
import { useState } from 'react';
import { bulkKind, bulkUpdate, sharedOr, sharedValue, type BulkChange } from '../../doc/bulk';
import { FRAME_COLORS, isUniformMat, MAT_COLORS } from '../../doc/framing';
import type { CanvasItem, FrameItem, GalleryItem, MirrorItem, ObjectItem, Sx, TvItem, UnitSystem } from '../../doc/types';
import type { Check } from '../../doc/validate';
import { bulkEdit } from '../../store/actions/items';
import { docStore } from '../../store/useDocStore';
import { CheckField, Section } from './fields';
import { LengthField } from './LengthField';
import { PaletteField } from './PaletteField';
import { MountField } from './TvFields';

interface BulkProps<T extends GalleryItem> {
  items: readonly T[];
  unit: UnitSystem;
}

/** The value all of `values` share, or null for "Mixed". */
const shared = <T,>(values: readonly T[]): T | null => sharedOr(sharedValue(values), null);

/**
 * What a group of bulk fields uses to edit the selection. `set` commits one field on every
 * piece as one undo step and returns the refusal, if the value would break some of them.
 * `check` is the same test without committing, for a length field to show under its box.
 */
function useBulk(items: readonly GalleryItem[]) {
  const ids = items.map((item) => item.id);
  const set = (change: BulkChange): string | null => {
    const result = bulkEdit(docStore, ids, change);
    return result.ok ? null : result.message;
  };
  const check =
    (change: (value: Sx) => BulkChange): Check =>
    (value) => {
      const result = bulkUpdate(items, change(value));
      return result.ok ? null : result.message;
    };
  return { set, check };
}

function Refusal({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-xs text-destructive">
      {message}
    </p>
  );
}

/** Every selected piece is a frame: moulding, frame colour, and the mat. */
function FramesBulk({ items, unit }: BulkProps<FrameItem>) {
  const { set, check } = useBulk(items);
  const [error, setError] = useState<string | null>(null);
  const mats = items.flatMap((item) => (item.mat === null ? [] : [item.mat]));
  // "Same width all round" is a way of looking at the mats, as it is for one frame: it
  // starts on when every mat is uniform, and switching it changes no frame.
  const [split, setSplit] = useState(() => mats.some((mat) => !isUniformMat(mat)));
  const uniform = mats.every(isUniformMat) ? shared(mats.map((mat) => mat.side)) : null;

  return (
    <>
      <Section title="Frames">
        <LengthField
          label="Moulding"
          limit="band"
          value={shared(items.map((item) => item.frameWidth))}
          unit={unit}
          validate={check((value) => ({ field: 'frameWidth', value }))}
          onCommit={(value) => set({ field: 'frameWidth', value })}
        />
        <PaletteField
          label="Frame colour"
          palette={FRAME_COLORS}
          value={shared(items.map((item) => item.frameColor))}
          onCommit={(value) => set({ field: 'frameColor', value })}
        />
      </Section>
      <Section title="Mats">
        <CheckField
          label="Use a mat"
          checked={mats.length === items.length}
          mixed={mats.length > 0 && mats.length < items.length}
          onChange={(on) => setError(set({ field: 'mat', on }))}
        />
        <Refusal message={error} />
        {mats.length > 0 && (
          <>
            <PaletteField
              label="Mat colour"
              palette={MAT_COLORS}
              value={shared(mats.map((mat) => mat.color))}
              onCommit={(value) => set({ field: 'matColor', value })}
            />
            <CheckField label="Same width all round" checked={!split} onChange={(same) => setSplit(!same)} />
            {split ? (
              <>
                <LengthField
                  label="Mat top"
                  limit="band"
                  value={shared(mats.map((mat) => mat.top))}
                  unit={unit}
                  allowZero
                  validate={check((value) => ({ field: 'matTop', value }))}
                  onCommit={(value) => set({ field: 'matTop', value })}
                />
                <LengthField
                  label="Mat sides"
                  limit="band"
                  value={shared(mats.map((mat) => mat.side))}
                  unit={unit}
                  allowZero
                  validate={check((value) => ({ field: 'matSide', value }))}
                  onCommit={(value) => set({ field: 'matSide', value })}
                />
                <LengthField
                  label="Mat bottom"
                  limit="band"
                  value={shared(mats.map((mat) => mat.bottom))}
                  unit={unit}
                  allowZero
                  validate={check((value) => ({ field: 'matBottom', value }))}
                  onCommit={(value) => set({ field: 'matBottom', value })}
                />
              </>
            ) : (
              <LengthField
                label="Mat width"
                limit="band"
                value={uniform}
                unit={unit}
                allowZero
                validate={check((value) => ({ field: 'matWidth', value }))}
                onCommit={(value) => set({ field: 'matWidth', value })}
              />
            )}
            {mats.length < items.length && (
              <p className="text-xs text-muted-foreground">
                Applies to the {mats.length} of {items.length} frames that have a mat.
              </p>
            )}
          </>
        )}
      </Section>
    </>
  );
}

/** Every selected piece is a mirror: frame width and frame colour. */
function MirrorsBulk({ items, unit }: BulkProps<MirrorItem>) {
  const { set, check } = useBulk(items);
  return (
    <Section title="Mirrors">
      <LengthField
        label="Frame width"
        limit="band"
        value={shared(items.map((item) => item.frameWidth))}
        unit={unit}
        allowZero
        validate={check((value) => ({ field: 'frameWidth', value }))}
        onCommit={(value) => set({ field: 'frameWidth', value })}
      />
      <PaletteField
        label="Frame colour"
        palette={FRAME_COLORS}
        value={shared(items.map((item) => item.frameColor))}
        onCommit={(value) => set({ field: 'frameColor', value })}
      />
    </Section>
  );
}

/** Every selected piece is a canvas: depth and the floater frame. */
function CanvasesBulk({ items, unit }: BulkProps<CanvasItem>) {
  const { set, check } = useBulk(items);
  const [error, setError] = useState<string | null>(null);
  const floaters = items.flatMap((item) => (item.floater === null ? [] : [item.floater]));
  return (
    <Section title="Canvases">
      <LengthField
        label="Depth"
        value={shared(items.map((item) => item.depth ?? sx(0)))}
        unit={unit}
        allowZero
        onCommit={(value) => set({ field: 'depth', value })}
      />
      <CheckField
        label="Floater frame"
        checked={floaters.length === items.length}
        mixed={floaters.length > 0 && floaters.length < items.length}
        onChange={(on) => setError(set({ field: 'floater', on }))}
      />
      <Refusal message={error} />
      {floaters.length > 0 && (
        <>
          <LengthField
            label="Floater width"
            limit="band"
            value={shared(floaters.map((floater) => floater.width))}
            unit={unit}
            validate={check((value) => ({ field: 'floaterWidth', value }))}
            onCommit={(value) => set({ field: 'floaterWidth', value })}
          />
          <PaletteField
            label="Floater colour"
            palette={FRAME_COLORS}
            value={shared(floaters.map((floater) => floater.color))}
            onCommit={(value) => set({ field: 'floaterColor', value })}
          />
        </>
      )}
    </Section>
  );
}

/** Every selected piece is a TV: bezel and mount. */
function TvsBulk({ items, unit }: BulkProps<TvItem>) {
  const { set, check } = useBulk(items);
  return (
    <Section title="TVs">
      <LengthField
        label="Bezel"
        limit="band"
        value={shared(items.map((item) => item.bezel))}
        unit={unit}
        allowZero
        validate={check((value) => ({ field: 'bezel', value }))}
        onCommit={(value) => set({ field: 'bezel', value })}
      />
      <MountField value={shared(items.map((item) => item.mount))} onChange={(value) => set({ field: 'mount', value })} />
    </Section>
  );
}

/** Every selected piece is an object: the one thing they share is how far they stand out from the wall. */
function ObjectsBulk({ items, unit }: BulkProps<ObjectItem>) {
  const { set } = useBulk(items);
  return (
    <Section title="Objects">
      <LengthField
        label="Projection from wall"
        value={shared(items.map((item) => item.depth ?? sx(0)))}
        unit={unit}
        allowZero
        onCommit={(value) => set({ field: 'depth', value })}
      />
    </Section>
  );
}

/** Frames and mirrors together: the one thing they have in common is the frame's colour. */
function FramedBulk({ items }: { items: ReadonlyArray<FrameItem | MirrorItem> }) {
  const { set } = useBulk(items);
  return (
    <Section title="Frames and mirrors">
      <PaletteField
        label="Frame colour"
        palette={FRAME_COLORS}
        value={shared(items.map((item) => item.frameColor))}
        onCommit={(value) => set({ field: 'frameColor', value })}
      />
    </Section>
  );
}

/**
 * The fields several selected gallery pieces have in common (SEL-4, FRAME-3). A field shows
 * the value they share, or "Mixed" where they differ. Setting one sets it on every piece
 * in one undo step and leaves the other fields, mixed or not, as they were. A value that
 * would break some of the pieces is refused for all of them, with a message saying how many.
 * Nothing is shown for a selection with no style in common (a frame and a canvas, say).
 */
export function BulkFields({ items, unit }: BulkProps<GalleryItem>) {
  switch (bulkKind(items)) {
    case 'frames':
      return <FramesBulk items={items.filter((item) => item.type === 'frame')} unit={unit} />;
    case 'mirrors':
      return <MirrorsBulk items={items.filter((item) => item.type === 'mirror')} unit={unit} />;
    case 'canvases':
      return <CanvasesBulk items={items.filter((item) => item.type === 'canvas')} unit={unit} />;
    case 'tvs':
      return <TvsBulk items={items.filter((item) => item.type === 'tv')} unit={unit} />;
    case 'objects':
      return <ObjectsBulk items={items.filter((item) => item.type === 'object')} unit={unit} />;
    case 'framed':
      return <FramedBulk items={items.filter((item) => item.type === 'frame' || item.type === 'mirror')} />;
    case 'none':
      return null;
  }
}
