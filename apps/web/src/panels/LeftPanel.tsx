import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ownedPieces } from '../doc/myFrames';
import { canEditFixtures } from '../interaction/selection';
import type { LibraryFrameTab } from '../store/uiStore';
import { useDocStore } from '../store/useDocStore';
import { uiStore, useUiStore } from '../store/useUiStore';
import { useWallEditStore } from '../wallEdit/useWallEditStore';
import { GalleryPieces, OrientationToggle } from './library/GalleryPieces';
import { MyFrames } from './library/MyFrames';
import { RealFrames } from './library/RealFrames';
import { WALL_FEATURES_HEADING_ID, WallFeatures } from './library/WallFeatures';
import { PanelHeading } from '../ui/headings';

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

/** The Library's tabs: equal shares of the strip, tight padding and 12px text, so the three names fit the panel whole. */
const LIBRARY_TAB = 'basis-0 gap-0.5 px-0.5 text-xs';

/**
 * The left pane: the library, the full height of the column. Three tabs under its heading
 * choose what it shows. "My frames" is every piece the person owns, hung or not. "Real
 * frames" is the retailers' frames and nothing else: a bar that stays at the top
 * (orientation, search, filters, the count) over the products, in one scroller. "Other
 * pieces" is the gallery pieces (the standard frame sizes, canvases, mirrors and the rest).
 * "Real frames" and "Other pieces" stay mounted, so each keeps its place and its folds; "My
 * frames" is drawn afresh each time it opens.
 *
 * While the wall-features step is open (`canEditFixtures`), in onboarding or on its own, the
 * pane shows the wall-features library alone (doors, windows, fixtures), the one place they
 * are added from. The tabs are hidden meanwhile, not unmounted, so they come back as they
 * were. What is on the wall is reached from the canvas (see `interaction/canvasFocus.ts`).
 */
export function LeftPanel() {
  const features = useWallEditStore(canEditFixtures);
  const tab = useUiStore((s) => s.libraryFrameTab);
  const ownedCount = useDocStore((s) => ownedPieces(s.doc).length);

  /** Opens a tab. Coming back to "Real frames" finds the list where it was: the list keeps its own place (`ProductList`). */
  const showTab = (next: LibraryFrameTab): void => {
    if (next !== uiStore.getState().libraryFrameTab) uiStore.getState().setLibraryFrameTab(next);
  };

  return (
    <aside aria-label="Library" className="flex min-h-0 flex-col border-r bg-background">
      {features && (
        // Named once, by its heading: the section and the list under it both point at it.
        <section
          aria-labelledby={WALL_FEATURES_HEADING_ID}
          data-part="wall-features-library"
          className="flex min-h-0 flex-1 flex-col"
        >
          <PanelHeading id={WALL_FEATURES_HEADING_ID}>Wall features</PanelHeading>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <WallFeatures />
          </div>
        </section>
      )}
      <section aria-label="Library" className={`min-h-0 flex-1 flex-col ${features ? 'hidden' : 'flex'}`}>
        {/* On "Real frames" the orientation toggle sits by the heading; on "Other pieces" in the gallery pieces' group, as it always has. */}
        <PanelHeading meta={tab === 'real' ? <OrientationToggle /> : undefined}>Library</PanelHeading>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (value === 'mine' || value === 'real' || value === 'any') showTab(value);
          }}
          className="min-h-0 flex-1 gap-0"
        >
          {/* All three tabs fit the 260px panel on one line: a narrower margin, tight padding, 12px text and a small raised
              count (about 57 + 68 + 72px of text, 12-17px of count, 12px of padding: 229px at most in 239px). */}
          <div className="shrink-0 px-2 py-2">
            <TabsList aria-label="Library lists" className="w-full">
              <TabsTrigger value="mine" className={LIBRARY_TAB}>
                My frames <span className="relative -top-1 text-[10px] leading-none font-normal tabular-nums">{ownedCount}</span>
              </TabsTrigger>
              <TabsTrigger value="real" className={LIBRARY_TAB}>
                Real frames
              </TabsTrigger>
              <TabsTrigger value="any" className={LIBRARY_TAB}>
                Other pieces
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="mine" tabIndex={-1} data-part="my-frames" className="min-h-0 flex-1 overflow-y-auto">
            <MyFrames />
          </TabsContent>
          {/* These two stay mounted, hidden while another tab shows, and take no Tab stop of their own. */}
          <TabsContent
            value="real"
            tabIndex={-1}
            forceMount
            data-part="real-frames"
            className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden"
          >
            <RealFrames onOtherPieces={() => showTab('any')} />
          </TabsContent>
          <TabsContent value="any" tabIndex={-1} forceMount className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
            <LibraryGroup title="Gallery pieces" actions={<OrientationToggle />}>
              <GalleryPieces />
            </LibraryGroup>
          </TabsContent>
        </Tabs>
      </section>
    </aside>
  );
}
