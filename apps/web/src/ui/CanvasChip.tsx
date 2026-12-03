import type { ComponentProps } from 'react';
import { cn } from 'cn';

const TONES = {
  neutral: 'rounded-md bg-popover px-2 py-1 text-xs text-muted-foreground shadow-xs',
  accent: 'rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary',
};

/** A small label floating over the canvas. */
export function CanvasChip({ tone = 'neutral', className, ...p }: ComponentProps<'p'> & { tone?: keyof typeof TONES }) {
  return <p className={cn(TONES[tone], className)} {...p} />;
}
