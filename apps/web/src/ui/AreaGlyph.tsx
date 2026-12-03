import { useId, type ComponentProps } from 'react';
import { cn } from 'cn';

/**
 * The mark for an area, as the canvas draws it: a dashed square for a layout area, a
 * hatched one for a keep-clear area. Drawn in the current text colour. Other props (a
 * button's `data-icon`) go to the `svg`.
 */
export function AreaGlyph({ kind, className, ...p }: ComponentProps<'svg'> & { kind: 'layout' | 'clear' }) {
  const hatch = `area-glyph-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg aria-hidden viewBox="0 0 14 14" fill="none" stroke="currentColor" className={cn('size-3.5 shrink-0', className)} {...p}>
      {kind === 'clear' && (
        <>
          <defs>
            <pattern id={hatch} patternUnits="userSpaceOnUse" width={3} height={3} patternTransform="rotate(45)">
              <line x1={0} x2={0} y1={0} y2={3} strokeWidth={1.4} />
            </pattern>
          </defs>
          <rect x={1.5} y={1.5} width={11} height={11} fill={`url(#${hatch})`} stroke="none" opacity={0.7} />
        </>
      )}
      <rect x={1.5} y={1.5} width={11} height={11} rx={1} strokeWidth={1} strokeDasharray="2.2 1.6" />
    </svg>
  );
}
