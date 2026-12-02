import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

const PANEL = 'text-xs font-medium tracking-wide text-muted-foreground';

/**
 * The title of a whole panel. `meta` sits at its right, on the same baseline (a step counter).
 * Other props, a ref and `tabIndex` for a heading that takes focus, go to the `h2`.
 */
export function PanelHeading({ children, meta, className, ...p }: ComponentProps<'h2'> & { meta?: ReactNode }) {
  if (meta === undefined) {
    return (
      <h2 className={cn('border-b px-3 py-2', PANEL, className)} {...p}>
        {children}
      </h2>
    );
  }
  return (
    <div className="flex items-baseline justify-between border-b px-3 py-2">
      <h2 className={cn(PANEL, className)} {...p}>
        {children}
      </h2>
      {meta}
    </div>
  );
}

/** A group within a panel. */
export function GroupHeading({ children }: { children: ReactNode }) {
  return <h3 className="px-3 pt-2.5 pb-0.5 text-xs font-medium text-muted-foreground">{children}</h3>;
}

/** A sub-group within a group. */
export function SubHeading({ children }: { children: ReactNode }) {
  return <h4 className="px-3 pt-1.5 pb-1 text-xs text-muted-foreground">{children}</h4>;
}
