import { PanelHeading } from './PanelHeading';

function EmptyState({ children }: { children: string }) {
  return <p className="px-3 py-3 text-sm text-muted-foreground">{children}</p>;
}

/** The left pane: the library on top, layers below. Both are empty until M1.3 and M1.4. */
export function LeftPanel() {
  return (
    <aside aria-label="Library and layers" className="flex min-h-0 flex-col border-r bg-background">
      <section aria-label="Library" className="min-h-0 flex-1 overflow-y-auto">
        <PanelHeading>Library</PanelHeading>
        <EmptyState>Frames and other pieces will be listed here.</EmptyState>
      </section>
      <section aria-label="Layers" className="min-h-0 flex-1 overflow-y-auto border-t">
        <PanelHeading>Layers</PanelHeading>
        <EmptyState>Nothing is on this wall yet.</EmptyState>
      </section>
    </aside>
  );
}
