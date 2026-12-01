import { useId, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FIELD_LABEL, FIELD_ROW } from './LengthField';

/** A one-line text input that commits on Enter or blur. An empty value is not committed. */
export function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => void }) {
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
        maxLength={80}
        data-draft={draft !== null}
        className="h-7 text-sm md:text-sm"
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

/** A labelled checkbox on one line. */
export function CheckField({
  label,
  checked,
  onChange,
  strong = false,
  title,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** A longer explanation, as a tooltip. */
  title?: string;
  /** Heads a group of fields, so it is set a little heavier. */
  strong?: boolean;
}) {
  return (
    <label title={title} className={`flex items-center gap-2 text-sm select-none ${strong ? '' : 'text-muted-foreground'}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-3.5 shrink-0 rounded-sm accent-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <span className={strong ? '' : 'text-xs'}>{label}</span>
    </label>
  );
}

/** A titled block of fields inside a panel. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5 border-t p-3 first:border-t-0">
      <h3 id={id} className="text-sm font-medium">
        {title}
      </h3>
      {children}
    </section>
  );
}
