import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

const PANEL = 'flex items-baseline justify-between px-3 pt-3.5 pb-2 text-[15px] font-semibold text-foreground';

/**
 * The title of a whole panel. `meta` sits at its right, on the same baseline (a step counter).
 * Other props, a ref and `tabIndex` for a heading that takes focus, go to the `h2`.
 */
export function PanelHeading({ children, meta, className, ...p }: ComponentProps<'h2'> & { meta?: ReactNode }) {
  const heading = (
    <h2 className={cn(meta === undefined ? PANEL : undefined, className)} {...p}>
      {children}
    </h2>
  );
  if (meta === undefined) return heading;
  return (
    <div className={PANEL}>
      {heading}
      <span className="text-xs font-normal text-muted-foreground">{meta}</span>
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
