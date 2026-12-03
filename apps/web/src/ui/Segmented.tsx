import { createContext, useContext, type ComponentProps } from 'react';
import { cn } from 'cn';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SEGMENT_ON } from './states';

/** The track: a quiet well 32px tall, with 2px of room round the segments. */
const TRACK = 'group/segmented h-8 w-fit rounded-lg bg-muted p-0.5';

/**
 * A segment: borderless and muted on the track. Given a full-width track (`w-full`), the
 * segments share its width equally.
 */
const SEGMENT =
  'h-7 min-w-7 rounded-md border-0 bg-transparent font-medium text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:z-10 group-[.w-full]/segmented:min-w-0 group-[.w-full]/segmented:flex-1';

/**
 * How big a segment's text is: `panel`, the side panels' 13px; `bar`, the top bar's 14px,
 * to match the buttons beside it. The track is 32px tall either way.
 */
export type SegmentedSize = 'panel' | 'bar';
const SEGMENT_SIZE: Record<SegmentedSize, string> = {
  panel: 'px-2.5 text-[13px]',
  bar: 'px-3 text-sm',
};
const SizeContext = createContext<SegmentedSize>('panel');

/** `Omit` that keeps a union of prop sets a union (single and multiple toggle groups). */
type OmitEach<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A row of segments on a track, one of which is on: it is raised out of the track as a
 * white thumb (`SEGMENT_ON`). The same look for text and icon segments, everywhere.
 */

export function Segmented({ className, size = 'panel', ...p }: OmitEach<ComponentProps<typeof ToggleGroup>, 'size'> & { size?: SegmentedSize }) {
  return (
    <SizeContext.Provider value={size}>
      {/* A spacing above 0 keeps the toggle group's joined-button corners and borders off. */}
      <ToggleGroup variant="default" spacing={0.5} className={cn(TRACK, className)} {...p} />
    </SizeContext.Provider>
  );
}

/** One segment of a `Segmented`. */
export function SegmentedItem({ className, ...p }: ComponentProps<typeof ToggleGroupItem>) {
  const size = useContext(SizeContext);
  return <ToggleGroupItem className={cn(SEGMENT, SEGMENT_SIZE[size], SEGMENT_ON, className)} {...p} />;
}
