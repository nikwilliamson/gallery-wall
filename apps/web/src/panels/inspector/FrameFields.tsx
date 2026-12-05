import { useState } from 'react';
import { formatDocSize } from '../../doc/display';
import {
  contentSize,
  DEFAULT_MAT_COLOR,
  defaultMat,
  FRAME_COLORS,
  FRAME_SIZES,
  frameOpening,
  frameSize,
  isUniformMat,
  MAT_COLORS,
  openingFor,
  orientationOf,
  oriented,
} from '../../doc/framing';
import { resizedAboutCenter } from '../../doc/items';
import { soldSizeOption } from '../../doc/product';
import type { FrameItem, MatSpec, Sx } from '../../doc/types';
import { checkLeavesOpening } from '../../doc/validate';
import { Button } from '@/components/ui/button';
import { CheckField, Section } from './fields';
import { FieldRow, PlacementFields, SELECT_CLASS, type ItemFieldsProps } from './itemFields';
import { LengthField } from './LengthField';
import { PaletteField } from './PaletteField';

const CUSTOM = 'custom';
const AS_SOLD = 'as-sold';

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="col-start-2 text-xs text-destructive">
      {children}
    </p>
  );
}

/** Position and size, and the standard-size menu. */
export function FramePlacement({ item, unit, change, position }: ItemFieldsProps<FrameItem>) {
  const [sizeError, setSizeError] = useState<string | null>(null);
  const { rect, frameWidth, mat, rotation } = item;

  const choosePreset = (id: string): void => {
    setSizeError(null);
    if (id === AS_SOLD) return;
    if (id === CUSTOM) return change({ sizePreset: null });
    const size = frameSize(id);
    if (size === null) return;
    // The new size keeps the frame's centre and which way up it hangs.
    const outer = oriented(size, orientationOf(rect));
    if (openingFor(outer, frameWidth, null) === null) {
      return setSizeError(`The moulding leaves no opening at ${size.name}`);
    }
    // A mat that no longer fits is swapped for the one this size usually takes, or dropped.
    const fits = openingFor(outer, frameWidth, mat, rotation) !== null;
    change({
      rect: resizedAboutCenter(rect, outer.w, outer.h),
      sizePreset: id,
      ...(fits ? {} : { mat: defaultMat(contentSize(outer, rotation), frameWidth, id, mat?.color ?? DEFAULT_MAT_COLOR) }),
    });
  };

  return (
    <>
      <PlacementFields
        item={item}
        unit={unit}
        change={change}
        position={position}
        checkWidth={checkLeavesOpening('that width', (w) => ({ outer: { w, h: rect.h }, frameWidth, mat, rotation }))}
        checkHeight={checkLeavesOpening('that height', (h) => ({ outer: { w: rect.w, h }, frameWidth, mat, rotation }))}
      />
      <FieldRow label="Standard size">
        {(labelId) => (
          <>
            <select
              aria-labelledby={labelId}
              value={item.productRef !== undefined ? AS_SOLD : (item.sizePreset ?? CUSTOM)}
              disabled={item.locked}
              onChange={(e) => choosePreset(e.target.value)}
              className={SELECT_CLASS}
            >
              {/* A product frame is the size it is sold as (its outside is in the fields above); another standard size is a new frame. */}
              {item.productRef !== undefined ? <option value={AS_SOLD}>{soldSizeOption(item.productRef, orientationOf(rect))}</option> : <option value={CUSTOM}>Custom</option>}
              {FRAME_SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {sizeError !== null && <Problem>{sizeError}</Problem>}
          </>
        )}
      </FieldRow>
    </>
  );
}

/** Moulding and frame colour, then the mat and the opening it leaves. */
export function FrameStyle({ item, unit, change }: ItemFieldsProps<FrameItem>) {
  const { rect, frameWidth, mat, rotation } = item;
  // "Same width all round" is a way of editing, not something the doc stores. It starts on
  // when the three widths agree and then stays as the user left it, so typing 2" into each of
  // three fields does not fold them into one halfway through. A mat whose widths differ
  // always shows all three.
  const [splitChosen, setSplitChosen] = useState(() => mat !== null && !isUniformMat(mat));
  const [matError, setMatError] = useState<string | null>(null);
  const split = mat !== null && (splitChosen || !isUniformMat(mat));
  const opening = frameOpening(item);

  const withMat = (next: Partial<MatSpec>): MatSpec | null => (mat === null ? null : { ...mat, ...next });
  const checkMat = (next: (v: Sx) => Partial<MatSpec>) =>
    checkLeavesOpening('that mat width', (v) => ({ outer: rect, frameWidth, mat: withMat(next(v)), rotation }));
  const setMat = (next: Partial<MatSpec>): void => {
    setMatError(null);
    change({ mat: withMat(next) });
  };

  const toggleMat = (on: boolean): void => {
    setMatError(null);
    if (!on) return change({ mat: null });
    const fresh = defaultMat(contentSize(rect, rotation), frameWidth, item.sizePreset);
    if (fresh === null) return setMatError('This frame is too small to take a mat');
    change({ mat: fresh });
  };

  const toggleUniform = (uniform: boolean): void => {
    setMatError(null);
    if (!uniform) return setSplitChosen(true);
    if (mat === null) return;
    if (!isUniformMat(mat)) {
      // All three take the side width, if that still leaves an opening.
      const even = { ...mat, top: mat.side, bottom: mat.side };
      if (openingFor(rect, frameWidth, even, rotation) === null) {
        return setMatError('The moulding and mat leave no opening with the side width all round');
      }
      change({ mat: even });
    }
    setSplitChosen(false);
  };

  return (
    <>
      <Section title="Frame">
        <LengthField
          label="Moulding"
          limit="band"
          value={frameWidth}
          unit={unit}
          validate={checkLeavesOpening('that moulding width', (v) => ({ outer: rect, frameWidth: v, mat, rotation }))}
          onCommit={(v) => change({ frameWidth: v })}
        />
        <PaletteField label="Frame colour" palette={FRAME_COLORS} value={item.frameColor} onCommit={(frameColor) => change({ frameColor })} />
      </Section>
      {typeof item.photo === 'string' && (
        <Section title="Photo">
          <img src={item.photo} alt={`What is in ${item.label || 'this frame'}`} className="max-h-32 w-full rounded-sm border object-contain" />
          <Button variant="outline" size="sm" onClick={() => change({ photo: null })}>
            Remove photo
          </Button>
        </Section>
      )}
      <Section title="Mat">
        <CheckField label="Use a mat" checked={mat !== null} onChange={toggleMat} />
        {mat !== null && (
          <>
            <PaletteField label="Mat colour" palette={MAT_COLORS} value={mat.color} onCommit={(color) => setMat({ color })} />
            <CheckField label="Same width all round" checked={!split} onChange={toggleUniform} />
            {split ? (
              <>
                <LengthField label="Mat top" limit="band" value={mat.top} unit={unit} allowZero validate={checkMat((top) => ({ top }))} onCommit={(top) => setMat({ top })} />
                <LengthField
                  label="Mat sides"
                  limit="band"
                  value={mat.side}
                  unit={unit}
                  allowZero
                  validate={checkMat((side) => ({ side }))}
                  onCommit={(side) => setMat({ side })}
                />
                <LengthField
                  label="Mat bottom"
                  limit="band"
                  value={mat.bottom}
                  unit={unit}
                  allowZero
                  validate={checkMat((bottom) => ({ bottom }))}
                  onCommit={(bottom) => setMat({ bottom })}
                />
              </>
            ) : (
              <LengthField
                label="Mat width"
                limit="band"
                value={mat.side}
                unit={unit}
                allowZero
                validate={checkMat((v) => ({ top: v, side: v, bottom: v }))}
                onCommit={(v) => setMat({ top: v, side: v, bottom: v })}
              />
            )}
          </>
        )}
        {split && rotation === 90 && (
          <p data-testid="mat-rotated-note" className="text-xs text-muted-foreground">
            Rotated 90°: the mat&rsquo;s bottom is on the left and its top on the right.
          </p>
        )}
        {matError !== null && (
          <p role="alert" className="text-xs text-destructive">
            {matError}
          </p>
        )}
        {opening === null ? (
          <p role="alert" data-testid="frame-opening" className="text-xs text-destructive">
            Opening: none. The moulding and mat leave nothing to see.
          </p>
        ) : (
          <p data-testid="frame-opening" className="text-xs text-muted-foreground tabular-nums">
            Opening: <span className="text-foreground">{formatDocSize(opening.w, opening.h, unit)}</span>
          </p>
        )}
      </Section>
    </>
  );
}
