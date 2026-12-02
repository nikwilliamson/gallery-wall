import { useId, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDocLength, parseDistance, parsePosition, parseSize } from '../../doc/display';
import type { Sx, UnitSystem } from '../../doc/types';
import { checkLimit, type LengthKind } from '../../doc/validate';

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
 * With `emptyText`, null is instead a setting left empty (an area's own gap), and the
 * placeholder says what is used in its place.
 */
export function LengthField({
  label,
  value,
  unit,
  onCommit,
  allowZero = false,
  allowNegative = false,
  limit,
  validate,
  disabled = false,
  before,
  emptyText,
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
  /**
   * Which bound a saved wall holds this value to (`checkLimit`). Left out: a coordinate's
   * when `allowNegative`, otherwise the one for any size or distance. A spacing rule and a
   * band round a piece (moulding, mat, bezel) have tighter ones. Null only where `validate`
   * holds the result to its bound itself (a position, which is measured to a reference).
   */
  limit?: LengthKind | null;
  /** A further check on the parsed value: a sentence for the user, or null if it is fine. */
  validate?: (value: Sx) => string | null;
  /** Shown but not editable: a locked piece's position and size. */
  disabled?: boolean;
  /**
   * A control that goes with the input (a position's reference selector). With it the field
   * is stacked: the label on a line of its own, then this control and the input side by side.
   */
  before?: ReactNode;
  /** What an empty field (`value` null) stands for, as its placeholder, in place of "Mixed". */
  emptyText?: string;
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
    const kind = limit === undefined ? (allowNegative ? 'position' : 'length') : limit;
    const bound = kind === null ? null : checkLimit(kind, unit);
    const problem = parsed.ok ? (bound?.(parsed.value) ?? validate?.(parsed.value) ?? null) : parsed.error;
    if (!parsed.ok || problem !== null) {
      setError(problem);
      return;
    }
    discard();
    if (parsed.value !== value) onCommit(parsed.value);
  };

  const labelEl = (
    <Label htmlFor={id} className={FIELD_LABEL}>
      {label}
    </Label>
  );
  const input = (
    <Input
      id={id}
      value={draft ?? (value === null ? '' : formatDocLength(value, unit))}
      placeholder={value === null ? (emptyText ?? 'Mixed') : undefined}
      data-mixed={value === null && emptyText === undefined ? 'true' : undefined}
      inputMode="text"
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
      // An uncommitted draft keeps the browser's own text undo; see PlannerPage.
      data-draft={draft !== null}
      aria-invalid={error !== null}
      aria-describedby={error !== null ? `${id}-error` : undefined}
      className={`h-7 text-sm tabular-nums md:text-sm ${before === undefined ? '' : 'min-w-0 flex-1 px-2'}`}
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
  );
  const problem = (className: string) =>
    error !== null && (
      <p id={`${id}-error`} role="alert" className={`${className} text-xs text-destructive`}>
        {error}
      </p>
    );

  if (before !== undefined) {
    return (
      <div className="flex flex-col gap-1">
        {labelEl}
        <div className="flex items-center gap-2">
          {before}
          {input}
        </div>
        {problem('')}
      </div>
    );
  }
  return (
    <div className={FIELD_ROW}>
      {labelEl}
      {input}
      {problem('col-start-2')}
    </div>
  );
}
