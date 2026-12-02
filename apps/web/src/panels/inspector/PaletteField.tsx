import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { paletteColor, resolveColor, type PaletteColor } from '../../doc/framing';
import { parseHexColor } from '../../doc/validate';
import { FIELD_LABEL } from './LengthField';

/**
 * A colour picked from a palette or typed as a custom hex. The palette entries are swatch
 * buttons; the box beside them takes a hex colour, committed on Enter or blur. A value that
 * is not a hex colour stays in the box with a message under it and nothing is committed.
 *
 * A `value` of null is "Mixed": the selected pieces differ. No swatch is marked, and the
 * hex box is empty with "Mixed" as its placeholder.
 */
export function PaletteField({
  label,
  palette,
  value,
  onCommit,
}: {
  label: string;
  palette: readonly PaletteColor[];
  /** What the doc stores: a palette id, or a hex string for a custom colour. Null: mixed. */
  value: string | null;
  onCommit: (value: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const custom = value === null || paletteColor(palette, value) !== null ? '' : value;

  const discard = (): void => {
    setDraft(null);
    setError(null);
  };
  const commit = (): void => {
    if (draft === null) return;
    // Clearing the box is not a colour: go back to what was there.
    if (draft.trim() === '') return discard();
    const parsed = parseHexColor(draft);
    if (!parsed.ok) return setError(parsed.error);
    discard();
    if (parsed.value !== value) onCommit(parsed.value);
  };

  return (
    <div role="group" aria-labelledby={`${id}-label`} data-mixed={value === null ? 'true' : undefined} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1.5">
      <Label id={`${id}-label`} className={`${FIELD_LABEL} pt-1`}>
        {label}
      </Label>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-1 py-0.5">
          {palette.map((c) => {
            const on = c.id === value;
            return (
              <button
                key={c.id}
                type="button"
                data-color={c.id}
                aria-label={c.label}
                aria-pressed={on}
                title={c.label}
                onClick={() => {
                  discard();
                  if (!on) onCommit(c.id);
                }}
                style={{ backgroundColor: c.hex }}
                className={`size-[18px] rounded-full border border-foreground/25 outline-none focus-visible:ring-3 focus-visible:ring-ring/70 ${
                  on ? 'ring-2 ring-primary ring-offset-1 ring-offset-background' : ''
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden
            data-part="custom-swatch"
            style={{ backgroundColor: custom === '' ? 'transparent' : resolveColor(custom) }}
            className={`size-5 shrink-0 rounded-full border ${custom === '' ? 'border-dashed border-input' : 'border-foreground/25 ring-2 ring-primary ring-offset-1 ring-offset-background'}`}
          />
          <Input
            aria-label={`${label}, custom hex`}
            value={draft ?? custom}
            placeholder={value === null ? 'Mixed' : 'Custom #hex'}
            autoComplete="off"
            spellCheck={false}
            maxLength={9}
            data-draft={draft !== null}
            aria-invalid={error !== null}
            aria-describedby={error !== null ? `${id}-error` : undefined}
            className="h-7 text-sm tabular-nums md:text-sm"
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') discard();
            }}
          />
        </div>
        {error !== null && (
          <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
