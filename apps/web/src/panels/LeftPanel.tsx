import type { ReactNode } from 'react';
import { FixtureLayers, useHasFixtures } from './layers/FixtureLayers';
import { WallFeatures } from './library/WallFeatures';
import { PanelHeading } from './PanelHeading';

function EmptyState({ children }: { children: string }) {
  return <p className="px-3 py-3 text-sm text-muted-foreground">{children}</p>;
}

function GroupHeading({ children }: { children: ReactNode }) {
  return <h3 className="px-3 pt-2.5 pb-0.5 text-xs font-medium text-muted-foreground">{children}</h3>;
}

/**
 * The left pane: the library on top, layers below. For now both hold only wall features
 * (doors, windows, fixtures); frames and other pieces arrive with M1.3.
 */
export function LeftPanel() {
  const hasFixtures = useHasFixtures();
  return (
    <aside aria-label="Library and layers" className="flex min-h-0 flex-col border-r bg-background">
      <section aria-label="Library" className="max-h-[70%] shrink-0 overflow-y-auto">
        <PanelHeading>Library</PanelHeading>
        <GroupHeading>Wall features</GroupHeading>
        <WallFeatures />
      </section>
      <section aria-label="Layers" className="min-h-0 flex-1 overflow-y-auto border-t">
        <PanelHeading>Layers</PanelHeading>
        {hasFixtures ? (
          <>
            <GroupHeading>Wall features</GroupHeading>
            <FixtureLayers />
          </>
        ) : (
          <EmptyState>Nothing is on this wall yet.</EmptyState>
        )}
      </section>
    </aside>
  );
}
