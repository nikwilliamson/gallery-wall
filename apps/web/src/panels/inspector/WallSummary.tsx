import { wallBounds } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { formatDocLength, formatDocSize } from '../../doc/display';
import { useDocStore } from '../../store/useDocStore';
import { wallEditStore } from '../../wallEdit/useWallEditStore';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

/**
 * Shown in the inspector when nothing is selected: the wall at a glance, read-only, and the
 * way to change it. Every wall control (size, colour, trim, spacing, wall features) is in
 * the Edit wall panel, not here.
 */
export function WallSummary() {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const centerline = useDocStore((s) => s.doc.constraints.centerlineHeight);
  const features = useDocStore((s) => Object.keys(s.doc.fixtures).length);
  const bounds = wallBounds(wall);
  return (
    <section aria-labelledby="wall-summary-heading" data-testid="wall-summary" className={SECTION}>
      <h3 id="wall-summary-heading" className={SECTION_TITLE}>
        Wall
      </h3>
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-sm">
        <dt className="text-xs leading-5 text-muted-foreground">Size</dt>
        <dd data-part="size" className="tabular-nums">
          {formatDocSize(bounds.w, bounds.h, unit)}
        </dd>
        <dt className="text-xs leading-5 text-muted-foreground">Centerline</dt>
        <dd data-part="centerline" className="tabular-nums">
          {formatDocLength(centerline, unit)}
        </dd>
        <dt className="text-xs leading-5 text-muted-foreground">Wall features</dt>
        <dd data-part="features" className="tabular-nums">
          {features === 0 ? 'None' : features}
        </dd>
      </dl>
      {/* Not an undo step: it only swaps this panel for the wall's own. */}
      <Button variant="outline" size="sm" className="self-start" onClick={() => wallEditStore.getState().openEdit()}>
        Edit wall
      </Button>
    </section>
  );
}
