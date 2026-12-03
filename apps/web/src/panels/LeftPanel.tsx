import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { canEditFixtures } from '../interaction/selection';
import { uiStore, useUiStore } from '../store/useUiStore';
import { useWallEditStore } from '../wallEdit/useWallEditStore';
import { AreaLayers, useHasAreas } from './layers/AreaLayers';
import { FixtureLayers, useHasFixtures } from './layers/FixtureLayers';
import { ItemLayers, useHasItems } from './layers/ItemLayers';
import { useLayerRowKeys } from './layers/useLayerRowKeys';
import { GalleryPieces, OrientationToggle } from './library/GalleryPieces';
import { RealFrames } from './library/RealFrames';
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
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-t pr-3 first:border-t-0">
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
 * The left pane: the library on top, layers below. Two tabs under the library's heading
 * choose what it shows. "Real frames", first, is the retailers' frames and nothing else: a
 * bar that stays at the top (orientation, search, filters, the count) over the products, in
 * one scroller; the library takes seven tenths of the height then. "Other pieces" is
 * everything else, as groups: while planning the gallery pieces (the standard frame sizes,
 * canvases, mirrors and the rest); in Edit wall also the wall features (doors, windows,
 * fixtures), first, since they are what that state is for: it is the one place they are added
 * from, so Edit wall opens this tab, and closing it goes back to the tab that was open. The
 * gallery pieces start folded then, to give that list the room; one click unfolds them. There
 * the library takes what it needs up to three fifths of the height. Both tabs stay mounted,
 * so each keeps its place and its folds. Layers always lists both, and the wall's areas when
 * it has any, so a wall feature or an area can be found and selected at any time; layers get
 * the rest of the height.
 */
export function LeftPanel() {
  const wallSetup = useWallEditStore(canEditFixtures);
  const hasFixtures = useHasFixtures();
  const hasItems = useHasItems();
  const hasAreas = useHasAreas();
  const layers = useRef<HTMLElement>(null);
  const rowKeys = useLayerRowKeys(layers);
  const tab = useUiStore((s) => s.libraryFrameTab);
  const realScroller = useRef<HTMLDivElement>(null);
  const realScroll = useRef<number | null>(null);

  /** Opens a tab, remembering how far down the real frames were so coming back finds the same place. */
  const showTab = (next: 'real' | 'any'): void => {
    const ui = uiStore.getState();
    if (next === ui.libraryFrameTab) return;
    if (next === 'any' && realScroller.current !== null) realScroll.current = realScroller.current.scrollTop;
    ui.setLibraryFrameTab(next);
  };

  // Back on "Real frames": the list where it was left (a hidden box loses its scroll position).
  useLayoutEffect(() => {
    if (tab !== 'real' || realScroller.current === null || realScroll.current === null) return;
    realScroller.current.scrollTop = realScroll.current;
    realScroll.current = null;
  }, [tab]);

  // Edit wall adds wall features, which are under "Other pieces": it opens that tab, and leaving it goes back.
  // Only on the way in and out: an effect run again with nothing changed (React's strict mode) does nothing.
  const wasSetup = useRef(false);
  const tabBeforeSetup = useRef<'real' | 'any'>('real');
  useLayoutEffect(() => {
    if (wallSetup === wasSetup.current) return;
    wasSetup.current = wallSetup;
    if (wallSetup) {
      tabBeforeSetup.current = uiStore.getState().libraryFrameTab;
      showTab('any');
    } else showTab(tabBeforeSetup.current);
    // `showTab` reads the store and refs only.
  }, [wallSetup]);

  return (
    <aside aria-label="Library and layers" className="flex min-h-0 flex-col border-r bg-background">
      {/* Shopping the retailers' frames wants the room: the library takes seven tenths, however few frames a search leaves, and layers scroll in the rest. */}
      <section aria-label="Library" className={`flex min-h-0 shrink-0 flex-col ${tab === 'real' ? 'h-[70%]' : 'max-h-[60%]'}`}>
        <PanelHeading>Library</PanelHeading>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (value === 'real' || value === 'any') showTab(value);
          }}
          className="min-h-0 flex-1 gap-0"
        >
          <div className="shrink-0 px-3 py-2">
            <TabsList aria-label="Library" className="w-full">
              <TabsTrigger value="real">Real frames</TabsTrigger>
              <TabsTrigger value="any">Other pieces</TabsTrigger>
            </TabsList>
          </div>
          {/* Each panel stays mounted, hidden while the other shows, and takes no Tab stop of its own. */}
          <TabsContent
            ref={realScroller}
            value="real"
            tabIndex={-1}
            forceMount
            data-part="real-frames"
            className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden"
          >
            <RealFrames onOtherPieces={() => showTab('any')} />
          </TabsContent>
          <TabsContent value="any" tabIndex={-1} forceMount className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
            {wallSetup && (
              <LibraryGroup title="Wall features">
                <WallFeatures />
              </LibraryGroup>
            )}
            {/* Keyed on the state, so the group goes back to its default fold on the way in and on the way out. */}
            <LibraryGroup key={wallSetup ? 'wall-setup' : 'planning'} title="Gallery pieces" defaultOpen={!wallSetup} actions={<OrientationToggle />}>
              <GalleryPieces />
            </LibraryGroup>
          </TabsContent>
        </Tabs>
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
