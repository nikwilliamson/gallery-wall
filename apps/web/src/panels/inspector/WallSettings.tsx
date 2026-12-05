import { wallBounds } from '@salon/geometry';
import { useEffect, useId, useRef, useState } from 'react';
import { Label } from '@/components/ui/label';
import type { Sx } from '../../doc/types';
import { describeOffWall, offWallCounts } from '../../doc/offWall';
import { checkCenterline, checkSpacing, checkWallHeight } from '../../doc/validate';
import { setConstraints, setWallColor, setWallHeight, setWallWidth } from '../../store/actions/wall';
import { docStore, useDocStore } from '../../store/useDocStore';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';

const setWidth = (width: Sx): void => setWallWidth(docStore, width);
const setHeight = (height: Sx): void => setWallHeight(docStore, height);
const setColor = (color: string): void => setWallColor(docStore, color);

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function ColorField({ value, onCommit }: { value: string; onCommit: (color: string) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // While the picker is open the swatch follows it; the doc changes once, when it closes.
  const [draft, setDraft] = useState<string | null>(null);

  // React's onChange fires on every picker movement; the native `change` event fires on commit.
  useEffect(() => {
    const el = input.current;
    if (el === null) return;
    const commit = (): void => {
      setDraft(null);
      onCommit(el.value);
    };
    el.addEventListener('change', commit);
    return () => el.removeEventListener('change', commit);
  }, [onCommit]);

  const shown = draft ?? value;
  return (
    <div className={FIELD_ROW}>
      <Label htmlFor={id} className={FIELD_LABEL}>
        Colour
      </Label>
      <div className="flex items-center gap-2">
        <input
          ref={input}
          id={id}
          type="color"
          // The picker only accepts #rrggbb; a doc may hold any CSS colour.
          value={HEX_COLOR.test(shown) ? shown : '#ffffff'}
          onChange={(e) => setDraft(e.target.value)}
          className="h-8 w-10 cursor-pointer rounded-lg border border-input bg-transparent p-0.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70"
        />
        <span className="text-xs text-muted-foreground tabular-nums">{shown}</span>
      </div>
    </div>
  );
}

/**
 * Width and height of the wall. The height has to clear the trim (G6). The wall may be made
 * smaller under what is on it: nothing is moved or deleted, and a line here says how many
 * wall features and pieces are left outside it (each such feature is flagged in the list
 * below and on the wall).
 */
export function WallSizeFields() {
  const doc = useDocStore((s) => s.doc);
  const { wall, displayUnit: unit } = doc;
  const bounds = wallBounds(wall);
  const outside = describeOffWall(offWallCounts(doc));
  return (
    <>
      <LengthField label="Width" value={bounds.w} unit={unit} onCommit={setWidth} />
      <LengthField label="Height" value={bounds.h} unit={unit} validate={checkWallHeight(wall.trim, unit)} onCommit={setHeight} />
      {outside !== null && (
        <p role="status" data-testid="off-wall-warning" className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {outside}
        </p>
      )}
    </>
  );
}

/** The wall's spacing rules: minimum gap, edge margin, ceiling margin, fixture clearance and centerline height. */
export function SpacingFields() {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const c = useDocStore((s) => s.doc.constraints);
  const ctx = { wall: wallBounds(wall), unit };
  const spacing = checkSpacing(ctx);
  return (
    <>
      <LengthField
        label="Minimum gap"
        limit="spacing"
        value={c.minGap}
        unit={unit}
        allowZero
        validate={spacing}
        onCommit={(minGap) => setConstraints(docStore, { minGap })}
      />
      <LengthField
        label="Edge margin"
        limit="spacing"
        value={c.edgeMargin}
        unit={unit}
        allowZero
        validate={spacing}
        onCommit={(edgeMargin) => setConstraints(docStore, { edgeMargin })}
      />
      <div className="flex flex-col gap-1">
        <LengthField
          label="Ceiling margin"
          limit="spacing"
          value={c.ceilingMargin}
          unit={unit}
          allowZero
          validate={spacing}
          onCommit={(ceilingMargin) => setConstraints(docStore, { ceilingMargin })}
        />
        <p className={`${FIELD_ROW} text-xs text-muted-foreground`}>
          <span className="col-start-2">Arrange leaves this much space below the ceiling. Pieces you place by hand can go higher.</span>
        </p>
      </div>
      <LengthField
        label="Feature clearance"
        limit="spacing"
        value={c.fixtureClearance}
        unit={unit}
        allowZero
        validate={spacing}
        onCommit={(fixtureClearance) => setConstraints(docStore, { fixtureClearance })}
      />
      <div className="flex flex-col gap-1">
        <LengthField
          label="Centerline height"
          limit="spacing"
          value={c.centerlineHeight}
          unit={unit}
          validate={checkCenterline(ctx)}
          onCommit={(centerlineHeight) => setConstraints(docStore, { centerlineHeight })}
        />
        <p className={`${FIELD_ROW} text-xs text-muted-foreground`}>
          <span className="col-start-2">Arrange and Fill centre pieces at this height above the floor.</span>
        </p>
      </div>
    </>
  );
}

/** The wall's colour, as a swatch that opens the browser's picker. */
export function WallColorField() {
  const color = useDocStore((s) => s.doc.wall.color);
  return <ColorField value={color} onCommit={setColor} />;
}
