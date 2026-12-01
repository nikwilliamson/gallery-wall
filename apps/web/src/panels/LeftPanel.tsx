import type { ReactNode } from 'react';
import { FixtureLayers, useHasFixtures } from './layers/FixtureLayers';
import { ItemLayers, useHasItems } from './layers/ItemLayers';
import { GalleryPieces } from './library/GalleryPieces';
import { WallFeatures } from './library/WallFeatures';
import { PanelHeading } from './PanelHeading';

function EmptyState({ children }: { children: string }) {
  return <p className="px-3 py-3 text-sm text-muted-foreground">{children}</p>;
}

function GroupHeading({ children }: { children: ReactNode }) {
  return <h3 className="px-3 pt-2.5 pb-0.5 text-xs font-medium text-muted-foreground">{children}</h3>;
}

/**
 * The left pane: the library on top, layers below. Each lists gallery pieces (frames,
 * canvases, mirrors) first, then wall features (doors, windows, fixtures).
 */
export function LeftPanel() {
  const hasFixtures = useHasFixtures();
  const hasItems = useHasItems();
  return (
    <aside aria-label="Library and layers" className="flex min-h-0 flex-col border-r bg-background">
      <section aria-label="Library" className="max-h-[68%] shrink-0 overflow-y-auto">
        <PanelHeading>Library</PanelHeading>
        <GalleryPieces />
        <div className="border-t" />
        <GroupHeading>Wall features</GroupHeading>
        <WallFeatures />
      </section>
      <section aria-label="Layers" className="min-h-0 flex-1 overflow-y-auto border-t">
        <PanelHeading>Layers</PanelHeading>
        {hasItems && (
          <>
            <GroupHeading>Gallery pieces</GroupHeading>
            <ItemLayers />
          </>
        )}
        {hasFixtures && (
          <>
            <GroupHeading>Wall features</GroupHeading>
            <FixtureLayers />
          </>
        )}
        {!hasItems && !hasFixtures && <EmptyState>Nothing is on this wall yet.</EmptyState>}
      </section>
    </aside>
  );
}
