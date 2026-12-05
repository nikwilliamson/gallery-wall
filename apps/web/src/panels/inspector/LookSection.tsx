import { useId, useState } from 'react';
import { Label } from '@/components/ui/label';
import { DENSITIES, NO_STYLE, SIZES, STYLES, WALL_LAYOUTS } from '../../app/fillOptions';
import { formatDocLength } from '../../doc/display';
import { lookGap } from '../../doc/look';
import type { Sx } from '../../doc/types';
import type { LookId } from '../../onboarding/looks';
import { chooseLookStyle, lookEdited, setDensity, setLook, setLookGap } from '../../store/actions/look';
import { docStore, useDocStore } from '../../store/useDocStore';
import { SECTION, SECTION_TITLE } from '../../ui/headings';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { FieldRow, SELECT_CLASS } from './itemFields';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';

export const LOOK_ID = 'look';

/** The size answers by their last word, to fit the inspector's width: "Smaller", not "Mostly smaller". */
const SHORT_SIZES = SIZES.map((s) => ({ ...s, text: s.text.replace(/^Mostly /, '').replace(/^./, (c) => c.toUpperCase()) }));

/**
 * One of the look's answers as a segmented choice, its label on a line of its own above the options so they have the
 * panel's width. `value` '' presses none (a gap that is no density). `spans` sets the options out over rows of a
 * six-column track. `help` is a line under the options.
 */
function LookRow<T extends string>({
  label,
  value,
  options,
  onChange,
  spans,
  help,
}: {
  label: string;
  value: T | '';
  options: ReadonlyArray<{ value: T; text: string; about: string }>;
  onChange: (value: T) => void;
  /** Columns of six each option takes, in order (Layout: three on the first row, two on the second). */
  spans?: readonly number[];
  help?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label id={id} className={FIELD_LABEL}>
        {label}
      </Label>
      <Segmented
        type="single"
        className={spans === undefined ? 'w-full' : 'grid h-auto w-full grid-cols-6'}
        aria-labelledby={id}
        value={value}
        onValueChange={(next) => {
          const option = options.find((o) => o.value === next);
          if (option !== undefined && option.value !== value) onChange(option.value);
        }}
      >
        {options.map((o, i) => (
          <span key={o.value} title={o.about} className={`flex min-w-0 flex-1 ${spans?.[i] === 3 ? 'col-span-3' : spans !== undefined ? 'col-span-2' : ''}`}>
            <SegmentedItem value={o.value}>{o.text}</SegmentedItem>
          </span>
        ))}
      </Segmented>
      {help !== undefined && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

/** Layout's five over two rows: Grid, Mixed, Organic, then Row, Symmetric. */
const LAYOUT_SPANS = [2, 2, 2, 3, 3] as const;

/**
 * The wall's look (Style, Layout, Size, Density and Gap), which Arrange and Fill both follow. Each change is one undo
 * step, saved with the wall; `onChanged` is called after any change, so a run on show can be redone in its place. A
 * Size change says `sizeOnly`: Size is Fill's alone (Arrange ignores it), so it starts no re-run of Arrange, but it
 * joins one that is out, so that one is not left stale.
 */
export function LookSection({ onChanged }: { onChanged: (change: { readonly sizeOnly: boolean; readonly styleId?: LookId | null }) => void }) {
  const doc = useDocStore((s) => s.doc);
  const { look } = doc;
  const { minGap } = doc.constraints;
  const unit = doc.displayUnit;
  // A typed gap under the wall's minimum, and the gap it was raised to, while that is still the look's gap.
  const [raised, setRaised] = useState<{ typed: Sx; to: Sx } | null>(null);
  const gap = lookGap(look, minGap);

  /** Runs one edit and, if it changed the wall, tells the caller (`sizeOnly`: the size, which Arrange ignores). */
  const edit = <T,>(change: () => T, sizeOnly = false, styleId?: LookId | null): T => {
    const before = docStore.getState().revision;
    const result = change();
    if (docStore.getState().revision !== before) onChanged(styleId === undefined ? { sizeOnly } : { sizeOnly, styleId });
    return result;
  };
  const styleName = (id: string): string => STYLES.find((s) => s.value === id)?.text ?? id;
  const layoutAbout = WALL_LAYOUTS.find((l) => l.value === look.layout)?.about;

  return (
    <section id={LOOK_ID} aria-labelledby={`${LOOK_ID}-heading`} data-testid="look-section" className={`${SECTION} border-b`}>
      <h3 id={`${LOOK_ID}-heading`} className={SECTION_TITLE}>
        Look
      </h3>
      <FieldRow label="Style">
        {(labelId) => (
          <select
            aria-labelledby={labelId}
            value={look.styleId ?? NO_STYLE}
            onChange={(e) => {
              const id = e.target.value;
              setRaised(null);
              const style = id === NO_STYLE ? null : (id as LookId);
              edit(() => chooseLookStyle(docStore, style), false, style);
            }}
            className={SELECT_CLASS}
          >
            {STYLES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.value === look.styleId && lookEdited(look) ? `${styleName(s.value)}, edited` : s.text}
              </option>
            ))}
          </select>
        )}
      </FieldRow>
      <p className={`${FIELD_ROW} text-xs text-muted-foreground`}>
        <span className="col-start-2">Sets the layout, size and density below in one go.</span>
      </p>
      <LookRow label="Layout" value={look.layout} options={WALL_LAYOUTS} spans={LAYOUT_SPANS} help={layoutAbout} onChange={(layout) => edit(() => setLook(docStore, { layout }))} />
      <LookRow label="Size" value={look.size} options={SHORT_SIZES} help="Which frame sizes Fill the wall chooses." onChange={(size) => edit(() => setLook(docStore, { size }), true)} />
      <LookRow
        label="Density"
        value={look.density ?? ''}
        options={DENSITIES}
        help="How much wall shows between pieces."
        onChange={(density) => {
          setRaised(null);
          edit(() => setDensity(docStore, density));
        }}
      />
      <LengthField
        label="Gap"
        limit="spacing"
        value={gap}
        unit={unit}
        allowZero
        onCommit={(typed) => {
          const kept = edit(() => setLookGap(docStore, typed));
          setRaised(kept.raised ? { typed, to: kept.gap } : null);
        }}
      />
      {raised !== null && raised.to === gap && (
        <p role="status" data-testid="look-gap-raised" className="text-xs text-muted-foreground">
          {`${formatDocLength(raised.typed, unit)} is under the wall’s minimum gap, so the gap is ${formatDocLength(raised.to, unit)}.`}
        </p>
      )}
    </section>
  );
}
