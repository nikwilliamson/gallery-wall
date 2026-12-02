import type { ComponentProps } from 'react';
import { cn } from 'cn';

/** A warning box: something the user should know, in the warning colours. */
export function Callout({ className, ...p }: ComponentProps<'div'>) {
  return <div className={cn('border border-warning-border bg-warning text-warning-foreground', className)} {...p} />;
}
