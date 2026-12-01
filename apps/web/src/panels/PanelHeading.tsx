import type { ReactNode } from 'react';

export function PanelHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="border-b px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground">{children}</h2>
  );
}
