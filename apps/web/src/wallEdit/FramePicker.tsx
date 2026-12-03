import { ChevronDown, ChevronRight, Minus, Plus, RectangleHorizontal, RectangleVertical, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { inches } from '@salon/geometry';
import { Button } from '@/components/ui/button';
import { formatDocLength, formatDocSize } from '../doc/display';
import {
  addCustomRow,
  describeTotal,
  orientationOfRow,
  parseQuantity,
  PICKER_MAX_QUANTITY,
  PICKER_SECTIONS,
  pickerProblem,
  pickerTotal,
  quantityOf,
  removeCustomRow,
  setCustomQuantity,
  setOrientation,
  setQuantity,
  type PickerSection,
  type PickerState,
} from '../doc/framePicker';
import type { Orientation } from '../doc/framing';
import { pieceName, pieceSize, type LibraryPiece } from '../doc/library';
import type { Sx, UnitSystem } from '../doc/types';
import { CheckField } from '../panels/inspector/fields';
import { LengthField } from '../panels/inspector/LengthField';
import { useDocStore } from '../store/useDocStore';
import { useWallEditStore, wallEditStore } from './useWallEditStore';
import { SEGMENT_ON } from '../ui/states';

const STEP_BUTTON =
  'flex size-6 shrink-0 items-center justify-center rounded-md border bg-background text-foreground outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 disabled:pointer-events-none disabled:opacity-40';

/** A quantity from 0 to 20: minus, a box to type in, plus. */
function Stepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" aria-label="Fewer" className={STEP_BUTTON} disabled={value <= 0} onClick={() => onChange(value - 1)}>
        <Minus className="size-3" aria-hidden />
      </button>
      <input
        aria-label="Quantity"
        inputMode="numeric"
        autoComplete="off"
        value={String(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          // Digits only; anything else is not typed. The store holds it to the range.
          const parsed = parseQuantity(e.target.value);
          if (parsed !== null) onChange(parsed);
        }}
        className={`h-6 w-8 rounded-md border border-input bg-transparent text-center text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 ${
          value > 0 ? 'font-medium text-foreground' : 'text-muted-foreground'
        }`}
      />
      <button type="button" aria-label="More" className={STEP_BUTTON} disabled={value >= PICKER_MAX_QUANTITY} onClick={() => onChange(value + 1)}>
        <Plus className="size-3" aria-hidden />
      </button>
    </div>
  );
}

// The segmented look (`ui/Segmented`), compact for a list row, on two pressed-state buttons.
const TURN_BUTTON = `flex h-5 w-6 items-center justify-center rounded-[5px] outline-none hover:text-foreground focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/70 ${SEGMENT_ON}`;

/** Which way up this row's frames hang. */
function Turn({ value, onChange }: { value: Orientation; onChange: (value: Orientation) => void }) {
  return (
    <div role="group" aria-label="Orientation" className="flex shrink-0 gap-0.5 rounded-md bg-muted p-0.5 text-muted-foreground">
      <button type="button" aria-label="Portrait" title="Portrait" aria-pressed={value === 'portrait'} className={TURN_BUTTON} onClick={() => onChange('portrait')}>
        <RectangleVertical className="size-3.5" aria-hidden />
      </button>
      <button type="button" aria-label="Landscape" title="Landscape" aria-pressed={value === 'landscape'} className={TURN_BUTTON} onClick={() => onChange('landscape')}>
        <RectangleHorizontal className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

/** A piece's real size beside its name, where the name is not already the size. */
function detailOf(piece: LibraryPiece, orientation: Orientation, unit: UnitSystem): string | null {
  // An inch frame or canvas is named by its size.
  if ((piece.kind === 'frame' || piece.kind === 'canvas') && piece.name.includes('×')) return null;
  const { w, h } = pieceSize(piece, orientation);
  return piece.shape === 'round' || piece.objectShape === 'circle' ? `${formatDocLength(w, unit)} dia.` : formatDocSize(w, h, unit);
}

const ROW = 'flex h-7 items-center gap-2';

function PieceRow({ piece, section, picker, unit }: { piece: LibraryPiece; section: PickerSection; picker: PickerState; unit: UnitSystem }) {
  const orientation = section.turnable ? orientationOfRow(picker, piece.id) : 'portrait';
  const quantity = quantityOf(picker, piece.id);
  const detail = detailOf(piece, orientation, unit);
  const update = (next: PickerState): void => wallEditStore.getState().setPicker(next);
  return (
    <li>
      {/* Named for the piece as listed, whichever way it is turned, so the row can always be found by its size. */}
      <div role="group" aria-label={`${piece.name} ${section.noun}`} data-row={piece.id} data-quantity={quantity} className={ROW}>
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className={`truncate text-sm tabular-nums ${quantity > 0 ? 'font-medium' : ''}`}>{pieceName(piece, orientation)}</span>
          {detail !== null && <span className="truncate text-xs text-muted-foreground tabular-nums">{detail}</span>}
        </span>
        {section.turnable && <Turn value={orientation} onChange={(next) => update(setOrientation(wallEditStore.getState().picker, piece.id, next))} />}
        <Stepper value={quantity} onChange={(next) => update(setQuantity(wallEditStore.getState().picker, piece.id, next))} />
      </div>
    </li>
  );
}

function SectionRows({ section, picker, unit }: { section: PickerSection; picker: PickerState; unit: UnitSystem }) {
  const headingId = useId();
  return (
    <div data-section={section.id} className="flex flex-col gap-0.5">
      <h4 id={headingId} className="text-xs font-medium text-muted-foreground">
        {section.title}
      </h4>
      <ul aria-labelledby={headingId} className="flex flex-col">
        {section.pieces.map((piece) => (
          <PieceRow key={piece.id} piece={piece} section={section} picker={picker} unit={unit} />
        ))}
      </ul>
    </div>
  );
}

/** A width and a height to type, and a button that adds a frame of that size as a row of its own. */
function CustomSize({ picker, unit }: { picker: PickerState; unit: UnitSystem }) {
  const [size, setSize] = useState<{ w: Sx; h: Sx }>({ w: inches(12), h: inches(18) });
  // The latest committed size: a field commits on blur, which comes just before the Add button's click.
  const latest = useRef(size);
  const change = (next: { w: Sx; h: Sx }): void => {
    latest.current = next;
    setSize(next);
  };
  const headingId = useId();
  return (
    <div data-section="custom" className="flex flex-col gap-1.5">
      <h4 id={headingId} className="text-xs font-medium text-muted-foreground">
        Custom size
      </h4>
      {picker.custom.length > 0 && (
        <ul aria-labelledby={headingId} className="flex flex-col">
          {picker.custom.map((row) => {
            const name = formatDocSize(row.w, row.h, unit);
            return (
              <li key={row.key}>
                <div role="group" aria-label={`${name} custom frame`} data-row={row.key} data-quantity={row.quantity} className={ROW}>
                  <span className={`min-w-0 flex-1 truncate text-sm tabular-nums ${row.quantity > 0 ? 'font-medium' : ''}`}>{name}</span>
                  <button
                    type="button"
                    aria-label="Remove"
                    title="Remove this size"
                    className={`${STEP_BUTTON} border-transparent text-muted-foreground`}
                    onClick={() => wallEditStore.getState().setPicker(removeCustomRow(wallEditStore.getState().picker, row.key))}
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                  <Stepper value={row.quantity} onChange={(next) => wallEditStore.getState().setPicker(setCustomQuantity(wallEditStore.getState().picker, row.key, next))} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div role="group" aria-label="Add a custom size" className="flex flex-col gap-1.5">
        <LengthField label="Width" value={size.w} unit={unit} onCommit={(w) => change({ ...latest.current, w })} />
        <LengthField label="Height" value={size.h} unit={unit} onCommit={(h) => change({ ...latest.current, h })} />
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={(e) => {
            // A size still showing an error was not taken: fix it first.
            const invalid = e.currentTarget.parentElement?.querySelector<HTMLElement>('[aria-invalid="true"]');
            if (invalid != null) return invalid.focus();
            wallEditStore.getState().setPicker(addCustomRow(wallEditStore.getState().picker, latest.current.w, latest.current.h));
          }}
        >
          <Plus data-icon="inline-start" />
          Add custom size
        </Button>
      </div>
    </div>
  );
}

/**
 * Onboarding's frame picker: a quantity for every piece the library has, frames first with
 * a portrait/landscape toggle each, then custom frame sizes, and the other kinds folded
 * under "More pieces". Every rule is in `doc/framePicker.ts`; the state is in the wall-edit
 * store, so Back and Next do not empty it. The running total is `FramePickerSummary`, which
 * the panel keeps in view under the list.
 */
export function FramePicker() {
  const picker = useWallEditStore((s) => s.picker);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const more = PICKER_SECTIONS.filter((s) => s.more);
  const moreCount = more.reduce((sum, s) => sum + s.pieces.reduce((n, p) => n + quantityOf(picker, p.id), 0), 0);
  const Chevron = moreOpen ? ChevronDown : ChevronRight;
  return (
    <div data-part="frame-picker" className="flex flex-col gap-3">
      {PICKER_SECTIONS.filter((s) => !s.more).map((section) => (
        <SectionRows key={section.id} section={section} picker={picker} unit={unit} />
      ))}
      <CustomSize picker={picker} unit={unit} />
      <div className="flex flex-col gap-2 border-t pt-2">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setMoreOpen(!moreOpen)}
          className="-ml-1 flex items-center gap-1 self-start rounded-sm pr-1 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          More pieces
          {moreCount > 0 && <span className="text-xs font-normal text-muted-foreground tabular-nums">({moreCount} chosen)</span>}
        </button>
        {moreOpen && (
          <div id={moreId} className="flex flex-col gap-3">
            {more.map((section) => (
              <SectionRows key={section.id} section={section} picker={picker} unit={unit} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The picker's running total, why it cannot be added if it cannot, and whether to arrange the pieces once they are on the wall. */
export function FramePickerSummary() {
  const picker = useWallEditStore((s) => s.picker);
  const arrange = useWallEditStore((s) => s.arrange);
  const problem = pickerProblem(picker);
  return (
    <div data-part="picker-summary" className="flex flex-col gap-1.5">
      <p role="status" data-testid="picker-total" className="text-sm font-medium tabular-nums">
        {describeTotal(pickerTotal(picker))}
      </p>
      {problem !== null && (
        <p role="alert" data-testid="picker-problem" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      <CheckField label="Arrange them on the wall for me" checked={arrange} onChange={(on) => wallEditStore.getState().setArrange(on)} />
    </div>
  );
}
