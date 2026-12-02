import type { ComponentProps } from 'react';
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
  'h-7 min-w-7 rounded-md border-0 bg-transparent px-2.5 text-[13px] font-medium text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:z-10 group-[.w-full]/segmented:min-w-0 group-[.w-full]/segmented:flex-1';

/**
 * A row of segments on a track, one of which is on: it is raised out of the track as a
 * white thumb (`SEGMENT_ON`). The same look for text and icon segments, everywhere.
 */
export function Segmented({ className, ...p }: ComponentProps<typeof ToggleGroup>) {
  // A spacing above 0 keeps the toggle group's joined-button corners and borders off.
  return <ToggleGroup variant="default" spacing={0.5} className={cn(TRACK, className)} {...p} />;
}

/** One segment of a `Segmented`. */
export function SegmentedItem({ className, ...p }: ComponentProps<typeof ToggleGroupItem>) {
  return <ToggleGroupItem className={cn(SEGMENT, SEGMENT_ON, className)} {...p} />;
}
