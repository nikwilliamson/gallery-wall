import { FlipHorizontal2, GalleryHorizontal, LayoutDashboard, LayoutGrid, LoaderCircle, Rows3, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { layoutSession } from '../../app/layoutSession';
import { describeFailure, describeSummary } from '../../doc/layoutMessages';
import type { LayoutMode, UnitSystem } from '../../doc/types';
import { retryWithGapThatFits, retryWithinWall } from '../../store/actions/layout';
import type { LayoutRunState } from '../../store/uiStore';
import { uiStore } from '../../store/useUiStore';
import { Callout } from '../../ui/Callout';

/** The layouts a run can use, as the buttons that start one: in a group's and an area's own inspector. The wall's runs its look's. */
export const LAYOUT_MODES: ReadonlyArray<{ mode: LayoutMode; name: string; Icon: LucideIcon; title: string }> = [
  { mode: 'grid', name: 'Grid', Icon: LayoutGrid, title: 'Rows and columns with even gaps. Best for pieces of one size.' },
  { mode: 'mixed', name: 'Mixed', Icon: Rows3, title: 'Rows of different heights, sizes changing along each row.' },
  { mode: 'organic', name: 'Organic', Icon: LayoutDashboard, title: 'No rows across the wall: a few large pieces with smaller ones gathered around them.' },
  { mode: 'row', name: 'Row', Icon: GalleryHorizontal, title: 'One line across the wall.' },
  { mode: 'symmetric', name: 'Symmetric', Icon: FlipHorizontal2, title: 'Matching pairs mirrored either side of a center line. Needs pieces of the same size in pairs.' },
];

/** How the last run ended, in words. Outcomes for an earlier state of the wall are not shown. */
export function LayoutRunStatus({ layout, revision, unit }: { layout: LayoutRunState; revision: number; unit: UnitSystem }) {
  if (layout.status === 'running') {
    return (
      // Fades in after a moment, so a run that is over in a blink shows nothing.
      <p role="status" data-testid="layout-status" data-status="running" className="flex animate-in items-center gap-1.5 text-xs text-muted-foreground delay-200 duration-200 fill-mode-backwards fade-in">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        Arranging…
      </p>
    );
  }
  if (layout.status === 'idle' || layout.revision !== revision) return null;

  if (layout.status === 'done') {
    const [first, ...rest] = describeSummary(layout.summary, unit);
    return (
      <div role="status" data-testid="layout-status" data-status="done" className="flex flex-col gap-1 text-xs">
        <p>{first}</p>
        {rest.map((line) => (
          <p key={line} className="text-muted-foreground">
            {line}
          </p>
        ))}
      </div>
    );
  }

  if (layout.status === 'failed') {
    const { failure } = layout;
    const message = describeFailure(failure, unit);
    return (
      <Callout
        role="status"
        data-testid="layout-status"
        data-status="failed"
        data-reason={failure.reason}
        className="flex flex-col gap-1.5 rounded-md px-2 py-1.5 text-xs"
      >
        <p className="font-medium">Nothing was moved.</p>
        <p>{message.text}</p>
        <p>{message.advice}</p>
        {message.wallAction !== null && (
          <Button variant="outline" size="sm" className="h-auto min-h-8 self-start bg-background py-1 text-left whitespace-normal" onClick={() => void retryWithinWall(layoutSession, uiStore, failure)}>
            {message.wallAction}
          </Button>
        )}
        {message.gapAction !== null && (
          <Button variant="outline" size="sm" className="self-start bg-background" onClick={() => void retryWithGapThatFits(layoutSession, uiStore, failure)}>
            {message.gapAction}
          </Button>
        )}
      </Callout>
    );
  }

  return (
    <p role="alert" data-testid="layout-status" data-status="error" className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
      {layout.message}
    </p>
  );
}
