import type { ComponentProps } from 'react';
import { cn } from 'cn';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SEGMENT_ON } from './states';

/** A row of joined buttons, one of which is on. A `ToggleGroup` with the app's defaults. */
export function Segmented({ variant = 'outline', size = 'sm', spacing = 0, ...p }: ComponentProps<typeof ToggleGroup>) {
  return <ToggleGroup variant={variant} size={size} spacing={spacing} {...p} />;
}

/** One segment of a `Segmented`. */
export function SegmentedItem({ className, ...p }: ComponentProps<typeof ToggleGroupItem>) {
  return <ToggleGroupItem className={cn(SEGMENT_ON, className)} {...p} />;
}
