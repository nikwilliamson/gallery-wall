import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { FixtureLayers, useHasFixtures } from './layers/FixtureLayers';
import { ItemLayers, useHasItems } from './layers/ItemLayers';
import { GalleryPieces, OrientationToggle } from './library/GalleryPieces';
import { WallFeatures } from './library/WallFeatures';
import { PanelHeading } from './PanelHeading';

function EmptyState({ children }: { children: string }) {
  return <p className="px-3 py-3 text-sm text-muted-foreground">{children}</p>;
}

function GroupHeading({ children }: { children: ReactNode }) {
  return <h3 className="px-3 pt-2.5 pb-0.5 text-xs font-medium text-muted-foreground">{children}</h3>;
}

/**
 * One group of the library. Its heading is a button that folds the group away and is never
 * scrolled out of view: only the body under it scrolls. When the library is short of room
 * the open groups shrink together, each keeping a few rows, so one can't crowd out the other.
 */
function LibraryGroup({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <>
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-t pr-3 [&:nth-child(2)]:border-t-0">
        <h3 className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen(!open)}
            className="flex h-8 w-full items-center gap-1 pl-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <Chevron className="size-3.5 shrink-0" aria-hidden />
            {title}
          </button>
        </h3>
        {open && actions}
      </div>
      {open && (
        <div id={bodyId} data-library-group={title} className="min-h-24 shrink overflow-y-auto">
          {children}
        </div>
      )}
    </>
  );
}

/**
 * The left pane: the library on top, layers below. Each lists gallery pieces (frames,
 * canvases, mirrors) first, then wall features (doors, windows, fixtures). The library
 * takes what it needs up to three fifths of the height, and layers get the rest.
 */
export function LeftPanel() {
  const hasFixtures = useHasFixtures();
  const hasItems = useHasItems();
  return (
    <aside aria-label="Library and layers" className="flex min-h-0 flex-col border-r bg-background">
      <section aria-label="Library" className="flex max-h-[60%] min-h-0 shrink-0 flex-col">
        <PanelHeading>Library</PanelHeading>
        <LibraryGroup title="Gallery pieces" actions={<OrientationToggle />}>
          <GalleryPieces />
        </LibraryGroup>
        <LibraryGroup title="Wall features">
          <WallFeatures />
        </LibraryGroup>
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
