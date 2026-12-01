import { wallBounds } from '@salon/geometry';
import { useEffect, useId, useRef, useState } from 'react';
import { Label } from '@/components/ui/label';
import type { Sx } from '../../doc/types';
import { docStore, useDocStore } from '../../store/useDocStore';
import { LengthField } from './LengthField';

const setWidth = (width: Sx): void => {
  docStore.getState().commit('Set wall width', (draft) => {
    draft.wall.width = width;
  });
};

// v1 walls have a level ceiling, so one height sets both ends.
const setHeight = (height: Sx): void => {
  docStore.getState().commit('Set wall height', (draft) => {
    draft.wall.heightLeft = height;
    draft.wall.heightRight = height;
  });
};

const setColor = (color: string): void => {
  docStore.getState().commit('Set wall colour', (draft) => {
    draft.wall.color = color;
  });
};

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
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-2">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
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
          className="h-7 w-10 cursor-pointer rounded-md border border-input bg-transparent p-0.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <span className="text-xs text-muted-foreground tabular-nums">{shown}</span>
      </div>
    </div>
  );
}

/** Shown in the inspector when nothing is selected. */
export function WallSettings() {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const bounds = wallBounds(wall);

  return (
    <section aria-labelledby="wall-settings-heading" className="flex flex-col gap-2.5 p-3">
      <h3 id="wall-settings-heading" className="text-sm font-medium">
        Wall settings
      </h3>
      <LengthField label="Width" value={bounds.w} unit={unit} onCommit={setWidth} />
      <LengthField label="Height" value={bounds.h} unit={unit} onCommit={setHeight} />
      <ColorField value={wall.color} onCommit={setColor} />
    </section>
  );
}
