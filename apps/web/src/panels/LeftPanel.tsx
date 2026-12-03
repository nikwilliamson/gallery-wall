import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { canEditFixtures } from '../interaction/selection';
import { useUiStore } from '../store/useUiStore';
import { useWallEditStore } from '../wallEdit/useWallEditStore';
import { AreaLayers, useHasAreas } from './layers/AreaLayers';
import { FixtureLayers, useHasFixtures } from './layers/FixtureLayers';
import { ItemLayers, useHasItems } from './layers/ItemLayers';
import { useLayerRowKeys } from './layers/useLayerRowKeys';
import { GalleryPieces, OrientationToggle } from './library/GalleryPieces';
import { WallFeatures } from './library/WallFeatures';
import { GroupHeading, PanelHeading } from '../ui/headings';

function EmptyState({ children }: { children: string }) {
  return <p className="px-3 py-3 text-sm text-muted-foreground">{children}</p>;
}

/**
 * One group of the library. Its heading is a button that folds the group away and is never
 * scrolled out of view: only the body under it scrolls. When the library is short of room
 * the open groups shrink together, each keeping a few rows, so one can't crowd out the other.
 */
function LibraryGroup({
  title,
  actions,
  defaultOpen = true,
  children,
}: {
  title: string;
  actions?: ReactNode;
  /** Whether the group starts unfolded. */
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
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
 * The left pane: the library on top, layers below. While planning the library has gallery
 * pieces (frames, canvases, mirrors) and nothing else. In Edit wall it also has the wall
 * features (doors, windows, fixtures), first, since they are what that state is for: it is
 * the one place they are added from. The gallery pieces start folded then, to give that list
 * the room; one click unfolds them. Layers always lists both, and the wall's areas when it
 * has any, so a wall feature or an area can be found and selected at any time. The library takes what it needs up to three fifths of
 * the height (seven tenths while "Real frames" is open), and layers get the rest.
 */
export function LeftPanel() {
  const wallSetup = useWallEditStore(canEditFixtures);
  const hasFixtures = useHasFixtures();
  const hasItems = useHasItems();
  const hasAreas = useHasAreas();
  const layers = useRef<HTMLElement>(null);
  const rowKeys = useLayerRowKeys(layers);
  // Shopping the retailers' frames wants the room: the library takes seven tenths, and layers scroll in the rest.
  const shopping = useUiStore((s) => s.libraryFrameTab === 'real');
  return (
    <aside aria-label="Library and layers" className="flex min-h-0 flex-col border-r bg-background">
      <section aria-label="Library" className={`flex min-h-0 shrink-0 flex-col ${shopping ? 'max-h-[70%]' : 'max-h-[60%]'}`}>
        <PanelHeading>Library</PanelHeading>
        {wallSetup && (
          <LibraryGroup title="Wall features">
            <WallFeatures />
          </LibraryGroup>
        )}
        {/* Keyed on the state, so the group goes back to its default fold on the way in and on the way out. */}
        <LibraryGroup key={wallSetup ? 'wall-setup' : 'planning'} title="Gallery pieces" defaultOpen={!wallSetup} actions={<OrientationToggle />}>
          <GalleryPieces />
        </LibraryGroup>
      </section>
      {/* The keyboard's way to the pieces on the wall: see `layers/rowKeys.ts`. The handler is on the section because it serves every list. */}
      <section ref={layers} aria-label="Layers" className="min-h-0 flex-1 overflow-y-auto border-t" onKeyDown={rowKeys.onKeyDown}>
        <PanelHeading>Layers</PanelHeading>
        {(hasItems || hasFixtures || hasAreas) && (
          <p className="sr-only">
            Up and Down move between rows. Enter selects a row; the arrow keys then move that piece, and Escape lets go of it.
          </p>
        )}
        {hasItems && (
          <>
            <GroupHeading>Gallery pieces</GroupHeading>
            <ItemLayers />
          </>
        )}
        {hasAreas && (
          <>
            <GroupHeading>Areas</GroupHeading>
            <AreaLayers />
          </>
        )}
        {hasFixtures && (
          <>
            <GroupHeading>Wall features</GroupHeading>
            <FixtureLayers />
          </>
        )}
        {!hasItems && !hasFixtures && !hasAreas && <EmptyState>Nothing is on this wall yet.</EmptyState>}
      </section>
    </aside>
  );
}
