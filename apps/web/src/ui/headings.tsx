import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

/** A panel's header bar: a 44px row over a hairline. `PanelHeading` draws it; a bar that is not a heading uses it as it is. */
export const PANEL = 'flex h-11 shrink-0 items-center justify-between border-b border-border px-3 text-[15px] font-semibold text-foreground';

/**
 * A titled section inside a panel (Arrange, Size, "8 pieces selected"): 12px
 * above its title, 8px under the title (or the row the title heads), 6px between rows.
 */
export const SECTION = 'flex flex-col gap-1.5 p-3 [&>:first-child]:mb-0.5';

/** A section's title: under the panel's title in size, over the group labels in weight. */
export const SECTION_TITLE = 'text-[13px] font-semibold text-foreground';

/**
 * The title of a whole panel, as the panel's header bar: a 44px row over a hairline. `meta`
 * sits at its right (a step counter).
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
