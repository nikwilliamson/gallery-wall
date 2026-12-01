import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDocLength, parseDistance, parsePosition, parseSize } from '../../doc/display';
import type { Sx, UnitSystem } from '../../doc/types';

/** Label column and gap shared by every row of a settings form. */
export const FIELD_ROW = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1';
export const FIELD_LABEL = 'text-xs leading-tight font-normal text-muted-foreground';

/**
 * A length input. It shows the stored value in the display unit; typing makes a draft that
 * is parsed, checked and committed on Enter or blur. A bad draft stays in the box with a
 * message under it and nothing is committed; Escape throws the draft away.
 *
 * A `value` of null is "Mixed": several pieces are selected and they differ. The box is
 * empty with "Mixed" as its placeholder, and stays that way unless something is typed.
 */
export function LengthField({
  label,
  value,
  unit,
  onCommit,
  allowZero = false,
  allowNegative = false,
  validate,
  disabled = false,
}: {
  label: string;
  /** Null: the selected pieces differ, and the field reads "Mixed". */
  value: Sx | null;
  unit: UnitSystem;
  onCommit: (value: Sx) => void;
  /** A distance or position, where zero is fine. Sizes (the default) must be above zero. */
  allowZero?: boolean;
  /** A coordinate, which may be on either side of the wall's corner. */
  allowNegative?: boolean;
  /** A further check on the parsed value: a sentence for the user, or null if it is fine. */
  validate?: (value: Sx) => string | null;
  /** Shown but not editable: a locked piece's position and size. */
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const discard = (): void => {
    setDraft(null);
    setError(null);
  };
  const commit = (): void => {
    if (draft === null) return;
    // Nothing typed into a "Mixed" field: it stays mixed.
    if (value === null && draft.trim() === '') return discard();
    const parsed = (allowNegative ? parsePosition : allowZero ? parseDistance : parseSize)(draft, unit);
    const problem = parsed.ok ? (validate?.(parsed.value) ?? null) : parsed.error;
    if (!parsed.ok || problem !== null) {
      setError(problem);
      return;
    }
    discard();
    if (parsed.value !== value) onCommit(parsed.value);
  };

  return (
    <div className={FIELD_ROW}>
      <Label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </Label>
      <Input
        id={id}
        value={draft ?? (value === null ? '' : formatDocLength(value, unit))}
        placeholder={value === null ? 'Mixed' : undefined}
        data-mixed={value === null ? 'true' : undefined}
        inputMode="text"
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        // An uncommitted draft keeps the browser's own text undo; see PlannerPage.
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
      {error !== null && (
        <p id={`${id}-error`} role="alert" className="col-start-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
