import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDocLength, parseSize } from '../../doc/display';
import type { Sx, UnitSystem } from '../../doc/types';

/**
 * A size input. It shows the stored value in the display unit; typing makes a draft that is
 * parsed and committed on Enter or blur. A bad draft stays in the box with a message under it,
 * and Escape throws the draft away.
 */
export function LengthField({
  label,
  value,
  unit,
  onCommit,
}: {
  label: string;
  value: Sx;
  unit: UnitSystem;
  onCommit: (value: Sx) => void;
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
    const parsed = parseSize(draft, unit);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    discard();
    onCommit(parsed.value);
  };

  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        value={draft ?? formatDocLength(value, unit)}
        inputMode="text"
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
