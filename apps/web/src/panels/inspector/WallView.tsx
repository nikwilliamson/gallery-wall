import type { ReactNode } from 'react';
import { wallBounds } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { DENSITIES, NO_STYLE, STYLES, WALL_LAYOUTS } from '../../app/fillOptions';
import { clearAreas, layoutAreas } from '../../doc/areas';
import { formatDocLength, formatDocSize } from '../../doc/display';
import { densityOf } from '../../doc/look';
import { ownedPieces } from '../../doc/myFrames';
import type { WallDoc } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { wallEditStore } from '../../wallEdit/useWallEditStore';
import { editButtonId, type EditableStep } from '../../wallEdit/steps';
import { SECTION_TITLE } from '../../ui/headings';
import { AutoArrangeSection } from './AutoArrangeSection';
import { FillControls } from './FillControls';
import { WallActions } from './WallActions';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * One read-only fact about the wall: its title, a line saying how it stands (truncated when the panel is too
 * narrow), and the button that changes it, if there is one (the setup's last step shows the facts alone). The
 * button's name says which row it belongs to; `actionId` is its id, for focus to come back to.
 */
export function SummaryRow({
  title,
  summary,
  action,
  onAction,
  actionId,
  testId,
}: {
  title: string;
  summary: ReactNode;
  action?: string;
  onAction?: () => void;
  actionId?: string;
  testId?: string;
}) {
  const id = `wall-row-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section aria-labelledby={id} data-testid={testId} className="flex flex-col gap-0.5 border-b px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 id={id} className={SECTION_TITLE}>
          {title}
        </h3>
        {action !== undefined && (
          <Button id={actionId} variant="outline" size="xs" aria-label={`${action} ${title.toLowerCase()}`} onClick={onAction}>
            {action}
          </Button>
        )}
      </div>
      <p className="truncate text-xs text-muted-foreground"
        // The line truncates in a narrow panel: its full text is the tooltip. Read off the element, as the summary may be markup.
        ref={(el) => {
          if (el !== null) el.title = el.textContent ?? '';
        }}
      >{summary}</p>
    </section>
  );
}

/** The trims that are on, each with its size. */
function trimsOn(doc: WallDoc): string[] {
  const { baseboard, crown, chairRail } = doc.wall.trim;
  const unit = doc.displayUnit;
  return [
    ...(baseboard === null ? [] : [`baseboard ${formatDocLength(baseboard.height, unit)}`]),
    ...(crown === null ? [] : [`crown ${formatDocLength(crown.depth, unit)}`]),
    ...(chairRail === null ? [] : [`${chairRail.mode === 'wainscot' ? 'wainscot' : 'chair rail'} ${formatDocLength(chairRail.height, unit)}`]),
  ];
}

/** The look's style, layout and density (or its gap, when it is no density's). */
function lookLine(doc: WallDoc): string {
  const { look } = doc;
  const style = STYLES.find((s) => s.value === (look.styleId ?? NO_STYLE))?.text ?? 'No style';
  const layout = WALL_LAYOUTS.find((l) => l.value === look.layout)?.text ?? look.layout;
  const density = densityOf(look.gap) === null ? `${formatDocLength(look.gap, doc.displayUnit)} apart` : DENSITIES.find((d) => d.value === look.density)?.text;
  return [style, layout, density].filter((part) => part !== undefined).join(' · ');
}

/**
 * The wall's four facts, read-only: the room, its features and areas, its look, its pieces. With `onEdit`, each
 * has the button that opens its setup step on its own (`wallEditStore`'s `openEdit`; not an undo step); without
 * it, the facts alone, as the setup's last step shows them.
 */
export function WallSummaryRows({ onEdit }: { onEdit?: (step: EditableStep) => void }) {
  const doc = useDocStore((s) => s.doc);
  const unit = doc.displayUnit;
  const bounds = wallBounds(doc.wall);
  // Owned pieces on the wall and off it (My frames), and how many of them are hung.
  const ownedList = ownedPieces(doc);
  const owned = ownedList.length;
  const ownedOnWall = ownedList.filter((piece) => piece.placed).length;
  const action = (step: EditableStep, verb = 'Edit') =>
    onEdit === undefined ? {} : { action: verb, onAction: () => onEdit(step), actionId: editButtonId(step) };

  const room = [
    formatDocSize(bounds.w, bounds.h, unit),
    ...trimsOn(doc),
    `${formatDocLength(doc.constraints.minGap, unit)} apart`,
  ];
  const features = Object.keys(doc.fixtures).length;

  return (
    <>
      <SummaryRow
        title="Room"
        testId="wall-summary"
        summary={
          <>
            <span data-part="size">{room[0]}</span>
            {room.slice(1).map((part) => ` · ${part}`)}
          </>
        }
        {...action('basics')}
      />
      <SummaryRow
        title="Wall features and areas"
        summary={
          <span data-part="features">
            {[plural(features, 'feature'), plural(layoutAreas(doc).length, 'layout area'), `${clearAreas(doc).length} keep-clear`].join(' · ')}
          </span>
        }
        {...action('features')}
      />
      <SummaryRow title="Look" summary={lookLine(doc)} {...action('look')} />
      <SummaryRow title="Gallery pieces" summary={`${owned} in My frames · ${ownedOnWall} on the wall`} {...action('pieces', 'Add')} />
    </>
  );
}

const openStep = (step: EditableStep): void => wallEditStore.getState().openEdit(step);

/**
 * Shown in the inspector when nothing is selected: the wall's name and actions, its four facts read-only with
 * the way to change each (the step that does is opened by `wallEditStore`), then Arrange, then Fill the wall.
 * Fill is the panel's one primary button.
 */
export function WallView() {
  return (
    <>
      <WallActions />
      <WallSummaryRows onEdit={openStep} />
      <AutoArrangeSection />
      {/* The Arrange section ends in a rule, so FillControls' own rule above it is dropped here. */}
      <div className="p-3 [&>[data-testid=fill-controls]]:border-t-0 [&>[data-testid=fill-controls]]:pt-0">
        <FillControls scope={{ kind: 'wall' }} />
      </div>
    </>
  );
}
