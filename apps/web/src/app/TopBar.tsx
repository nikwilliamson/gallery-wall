import { Keyboard, Redo2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { UnitSystem } from '../doc/types';
import { chordsFor } from '../interaction/keymap';
import { docStore, useDocStore } from '../store/useDocStore';
import { historyModes, useHistoryGate } from '../store/useHistoryModes';
import { uiStore } from '../store/useUiStore';
import { HeaderActions } from './HeaderActions';
import { isApplePlatform } from './platform';
import { SaveStatus } from './SaveStatus';
import { Segmented, SegmentedItem } from '../ui/Segmented';

// Read off the keymap, so the tooltips cannot drift from what the keys do.
const UNDO_KEYS = chordsFor('undo', isApplePlatform())[0]?.text ?? '';
const REDO_KEYS = chordsFor('redo', isApplePlatform())[0]?.text ?? '';

/** A history button that is refused keeps its place in the tab order and under the pointer, so its tooltip can say why. */
const REFUSED = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent';

/**
 * Undo and Redo. History is partitioned by mode (`store/historyModes.ts`): in planning the
 * buttons step through the edits to the pieces and stop at an edit to the wall, and while
 * the room or wall-features step is open, the other way round. A button stopped like that is disabled
 * (`aria-disabled`, so it can still be hovered and focused) and its tooltip says where the
 * step can be undone. With nothing left at all it is plainly disabled.
 */
function History() {
  const { canUndo, canRedo, undoRefusal, redoRefusal, undoLabel, redoLabel } = useHistoryGate();

  return (
    <div role="group" aria-label="History" className="flex items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Undo"
            aria-keyshortcuts="Meta+Z Control+Z"
            disabled={!canUndo && undoRefusal === null}
            aria-disabled={undoRefusal !== null ? true : undefined}
            data-refused={undoRefusal !== null ? 'true' : undefined}
            className={REFUSED}
            onClick={() => historyModes.undo()}
          >
            <Undo2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{undoRefusal ?? `Undo${undoLabel === undefined ? '' : `: ${undoLabel}`} (${UNDO_KEYS})`}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Redo"
            aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
            disabled={!canRedo && redoRefusal === null}
            aria-disabled={redoRefusal !== null ? true : undefined}
            data-refused={redoRefusal !== null ? 'true' : undefined}
            className={REFUSED}
            onClick={() => historyModes.redo()}
          >
            <Redo2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{redoRefusal ?? `Redo${redoLabel === undefined ? '' : `: ${redoLabel}`} (${REDO_KEYS})`}</TooltipContent>
      </Tooltip>
    </div>
  );
}

function UnitToggle() {
  const unit = useDocStore((s) => s.doc.displayUnit);
  const setUnit = (next: UnitSystem): void => {
    docStore.getState().commit(next === 'metric' ? 'Switch to metric' : 'Switch to imperial', (d) => {
      d.displayUnit = next;
    });
  };

  return (
    <Segmented
      type="single"
      size="bar"
      aria-label="Units"
      value={unit}
      // Radix reports '' when the pressed item is pressed again; one unit is always on.
      onValueChange={(value) => {
        if (value === 'imperial' || value === 'metric') setUnit(value);
      }}
    >
      <SegmentedItem value="imperial" aria-label="Imperial">
        in
      </SegmentedItem>
      <SegmentedItem value="metric" aria-label="Metric">
        mm
      </SegmentedItem>
    </Segmented>
  );
}

/** Opens the keyboard shortcuts dialog; `?` does the same. */
function ShortcutsButton() {
  return (
    <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts" aria-keyshortcuts="?" onClick={() => uiStore.getState().setShortcutsOpen(true)}>
      <Keyboard />
    </Button>
  );
}

export function TopBar() {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4">
      <h1 className="text-lg font-bold tracking-tight">Salon</h1>
      <HeaderActions />
      <div className="ml-auto flex items-center gap-3">
        <SaveStatus />
        <History />
        <UnitToggle />
        <ShortcutsButton />
      </div>
    </header>
  );
}
