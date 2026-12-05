import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FIELD_LABEL, FIELD_ROW } from './LengthField';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

/** A one-line text input that commits on Enter or blur. An empty value is not committed. It takes 80 characters unless `maxLength` says otherwise. */
export function TextField({ label, value, onCommit, maxLength = 80 }: { label: string; value: string; onCommit: (value: string) => void; maxLength?: number }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (): void => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (next !== '' && next !== value) onCommit(next);
  };

  return (
    <div className={FIELD_ROW}>
      <Label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </Label>
      <Input
        id={id}
        value={draft ?? value}
        autoComplete="off"
        spellCheck={false}
        maxLength={maxLength}
        data-draft={draft !== null}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </div>
  );
}

/**
 * A labelled checkbox on one line. `mixed` is for a selection whose pieces differ: the box
 * shows the indeterminate dash, and ticking it turns the setting on for all of them.
 */
export function CheckField({
  label,
  checked,
  onChange,
  mixed = false,
  strong = false,
  title,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Some of the selected pieces have it and some do not. */
  mixed?: boolean;
  /** A longer explanation, as a tooltip. */
  title?: string;
  /** Heads a group of fields, so it is set a little heavier. */
  strong?: boolean;
}) {
  const box = useRef<HTMLInputElement>(null);
  // `indeterminate` is a property of the element, not an attribute React can set.
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = mixed;
  }, [mixed]);
  return (
    // The box sits on the label's first line, however many lines the label wraps to.
    <label title={title} className={`flex items-start gap-2 text-sm select-none ${strong ? '' : 'text-muted-foreground'}`}>
      <input
        ref={box}
        type="checkbox"
        aria-checked={mixed ? 'mixed' : undefined}
        checked={checked && !mixed}
        onChange={(e) => onChange(e.target.checked)}
        className={`size-3.5 shrink-0 rounded-sm accent-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/70 ${strong ? 'mt-[3px]' : 'mt-px'}`}
      />
      <span className={strong ? '' : 'text-xs'}>{label}</span>
    </label>
  );
}

/** A titled block of fields inside a panel. */
export function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`${SECTION} border-t first:border-t-0 ${className}`}>
      <h3 id={id} className={SECTION_TITLE}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * A whole number typed into a box (a polygon's sides): a draft that is checked and
 * committed on Enter or blur, like a length field. A bad draft stays with its message.
 */
export function WholeNumberField({
  label,
  value,
  validate,
  onCommit,
  disabled = false,
}: {
  label: string;
  value: number;
  /** A sentence for the user, or null when the number is fine. */
  validate: (value: number) => string | null;
  onCommit: (value: number) => void;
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
    const text = draft.trim();
    const parsed = /^\d+$/.test(text) ? Number(text) : NaN;
    const problem = Number.isNaN(parsed) ? 'Enter a whole number' : validate(parsed);
    if (problem !== null) return setError(problem);
    discard();
    if (parsed !== value) onCommit(parsed);
  };
  return (
    <div className={FIELD_ROW}>
      <Label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </Label>
      <Input
        id={id}
        value={draft ?? String(value)}
        inputMode="numeric"
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        data-draft={draft !== null}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? `${id}-error` : undefined}
        className="tabular-nums"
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
