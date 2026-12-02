import { wallBounds } from '@salon/geometry';
import { useEffect, useId, useRef, useState } from 'react';
import { Label } from '@/components/ui/label';
import type { Sx } from '../../doc/types';
import { checkCenterline, checkSpacing } from '../../doc/validate';
import { setConstraints, setWallColor, setWallHeight, setWallWidth } from '../../store/actions/wall';
import { docStore, useDocStore } from '../../store/useDocStore';
import { Section } from './fields';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';
import { TrimFields } from './TrimFields';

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
          className="h-7 w-10 cursor-pointer rounded-md border border-input bg-transparent p-0.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70"
        />
        <span className="text-xs text-muted-foreground tabular-nums">{shown}</span>
      </div>
    </div>
  );
}

/** Width and height of the wall. Shared with the wall wizard's first step. */
export function WallSizeFields() {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const bounds = wallBounds(wall);
  return (
    <>
      <LengthField label="Width" value={bounds.w} unit={unit} onCommit={setWidth} />
      <LengthField label="Height" value={bounds.h} unit={unit} onCommit={setHeight} />
    </>
  );
}

function SpacingFields() {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const c = useDocStore((s) => s.doc.constraints);
  const ctx = { wall: wallBounds(wall), unit };
  const spacing = checkSpacing(ctx);
  return (
    <>
      <LengthField
        label="Minimum gap"
        value={c.minGap}
        unit={unit}
        allowZero
        validate={spacing}
        onCommit={(minGap) => setConstraints(docStore, { minGap })}
      />
      <LengthField
        label="Edge margin"
        value={c.edgeMargin}
        unit={unit}
        allowZero
        validate={spacing}
        onCommit={(edgeMargin) => setConstraints(docStore, { edgeMargin })}
      />
      <LengthField
        label="Fixture clearance"
        value={c.fixtureClearance}
        unit={unit}
        allowZero
        validate={spacing}
        onCommit={(fixtureClearance) => setConstraints(docStore, { fixtureClearance })}
      />
      <LengthField
        label="Centerline height"
        value={c.centerlineHeight}
        unit={unit}
        validate={checkCenterline(ctx)}
        onCommit={(centerlineHeight) => setConstraints(docStore, { centerlineHeight })}
      />
    </>
  );
}

/** Shown in the inspector when nothing is selected. */
export function WallSettings() {
  const color = useDocStore((s) => s.doc.wall.color);

  return (
    <>
      <section aria-labelledby="wall-settings-heading" className="flex flex-col gap-2.5 p-3">
        <h3 id="wall-settings-heading" className="text-sm font-medium">
          Wall settings
        </h3>
        <WallSizeFields />
        <ColorField value={color} onCommit={setColor} />
      </section>
      <Section title="Trim">
        <TrimFields />
      </Section>
      <Section title="Spacing">
        <SpacingFields />
      </Section>
    </>
  );
}
