import { wallBounds } from '@salon/geometry';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  HORIZONTAL_REF_LABELS,
  HORIZONTAL_REF_SHORT,
  HORIZONTAL_REFS,
  placeAt,
  positionRefOf,
  readPosition,
  VERTICAL_REF_LABELS,
  VERTICAL_REF_SHORT,
  VERTICAL_REFS,
} from '../../doc/position';
import type { Rect } from '../../doc/types';
import { checkPositionLimit } from '../../doc/validate';
import { setPositionRef } from '../../store/actions/position';
import { docStore, useDocStore } from '../../store/useDocStore';
import { LengthField } from './LengthField';

/**
 * The three-way choice of what a position is measured to. Each segment shows one word and
 * is named, for screen readers and as a tooltip, by the full sentence that then heads the
 * field beside it.
 */
function ReferenceSelector<R extends string>({
  name,
  options,
  short,
  labels,
  value,
  onChange,
}: {
  name: string;
  options: readonly R[];
  short: Record<R, string>;
  labels: Record<R, string>;
  value: R;
  onChange: (ref: R) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      spacing={0}
      aria-label={name}
      value={value}
      className="w-34 shrink-0"
      // Radix reports '' when the pressed item is pressed again; one reference is always on.
      onValueChange={(next) => {
        const ref = options.find((o) => o === next);
        if (ref !== undefined && ref !== value) onChange(ref);
      }}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o}
          value={o}
          aria-label={labels[o]}
          title={labels[o]}
          className="min-w-0 flex-auto px-1 text-xs font-normal data-[state=on]:bg-primary/10 data-[state=on]:font-medium data-[state=on]:text-primary"
        >
          {short[o]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * Where a piece or fixture is, as one row per axis: what the distance is measured to
 * (Left · Center · Right, Bottom · Center · Top), and the distance. The label over each
 * row spells the choice out: "Right edge, from right wall". Choosing moves nothing; it is
 * saved with the wall for this object alone. Typing a distance moves the object so that
 * distance holds.
 *
 * `rect` is what gets measured: a piece's bounding box, a fixture's opening or body.
 */
export function PositionFields({
  id,
  rect,
  onMove,
  vertical = true,
  allowNegative = false,
  disabled = false,
  hint,
  validate,
}: {
  /** The item or fixture id the reference is saved under. */
  id: string;
  rect: Rect;
  /** Given `rect` moved along one axis. */
  onMove: (to: Rect) => void;
  /** False for a door, which sits on the floor: only the horizontal row is shown. */
  vertical?: boolean;
  /** A gallery piece may hang past the wall's corner; a fixture may not. */
  allowNegative?: boolean;
  /** A locked piece: the distances are shown but can't be typed. The selectors still work. */
  disabled?: boolean;
  /** A short note under the rows. */
  hint?: string;
  /** A check on where a typed distance would put `rect`: a sentence for the user, or null if it is fine. */
  validate?: (to: Rect) => string | null;
}) {
  const doc = useDocStore((s) => s.doc);
  const wall = wallBounds(doc.wall);
  const unit = doc.displayUnit;
  const ref = positionRefOf(doc, id);
  const at = readPosition(rect, wall, ref);
  const sign = allowNegative ? { allowNegative: true } : { allowZero: true };
  /** Where the typed distance would put it: whatever the caller asks (its reason is the more telling one), then the position limit. */
  const check = (axis: 'x' | 'y') => {
    const corner = checkPositionLimit(axis, unit);
    return (to: Rect): string | null => validate?.(to) ?? corner(to);
  };
  const checkX = check('x');
  const checkY = check('y');

  return (
    <div data-testid="position-fields" className="flex flex-col gap-2">
      <LengthField
        label={HORIZONTAL_REF_LABELS[ref.x]}
        value={at.x.value}
        unit={unit}
        {...sign}
        limit={null}
        disabled={disabled}
        validate={(distance) => checkX(placeAt(rect, wall, 'x', ref.x, distance))}
        onCommit={(distance) => onMove(placeAt(rect, wall, 'x', ref.x, distance))}
        before={
          <ReferenceSelector
            name="Measure across to"
            options={HORIZONTAL_REFS}
            short={HORIZONTAL_REF_SHORT}
            labels={HORIZONTAL_REF_LABELS}
            value={ref.x}
            onChange={(next) => setPositionRef(docStore, id, 'x', next)}
          />
        }
      />
      {vertical && (
        <LengthField
          label={VERTICAL_REF_LABELS[ref.y]}
          value={at.y.value}
          unit={unit}
          {...sign}
          limit={null}
          disabled={disabled}
          validate={(distance) => checkY(placeAt(rect, wall, 'y', ref.y, distance))}
          onCommit={(distance) => onMove(placeAt(rect, wall, 'y', ref.y, distance))}
          before={
            <ReferenceSelector
              name="Measure up to"
              options={VERTICAL_REFS}
              short={VERTICAL_REF_SHORT}
              labels={VERTICAL_REF_LABELS}
              value={ref.y}
              onChange={(next) => setPositionRef(docStore, id, 'y', next)}
            />
          }
        />
      )}
      {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
