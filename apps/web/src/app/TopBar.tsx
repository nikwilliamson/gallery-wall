import { LayoutDashboard, Redo2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { UnitSystem } from '../doc/types';
import { chordsFor } from '../interaction/keymap';
import { AUTO_ARRANGE_ID } from '../panels/inspector/AutoArrangeSection';
import { docStore, useDocStore } from '../store/useDocStore';
import { historyModes, useHistoryGate } from '../store/useHistoryModes';
import { uiStore } from '../store/useUiStore';
import { useWallEditStore, wallEditStore } from '../wallEdit/useWallEditStore';
import { EDIT_WALL_BUTTON_ID } from '../wallEdit/EditWallPanel';
import { FileMenu, WALL_NAME_FIELD_ID } from './FileMenu';
import { isApplePlatform } from './platform';
import { SaveStatus } from './SaveStatus';
import { Segmented, SegmentedItem } from '../ui/Segmented';
import { PRESSED } from '../ui/states';

// Read off the keymap, so the tooltips cannot drift from what the keys do.
const UNDO_KEYS = chordsFor('undo', isApplePlatform())[0]?.text ?? '';
const REDO_KEYS = chordsFor('redo', isApplePlatform())[0]?.text ?? '';

function WallName() {
  const name = useDocStore((s) => s.doc.name);
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (): void => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    // An empty name is not a name: keep the old one.
    if (next === '') return;
    docStore.getState().commit('Rename wall', (d) => {
      d.name = next;
    });
  };

  return (
    <input
      id={WALL_NAME_FIELD_ID}
      aria-label="Wall name"
      value={draft ?? name}
      data-draft={draft !== null}
      autoComplete="off"
      spellCheck={false}
      maxLength={120}
      // As wide as the name, so Edit wall sits right after it; `size` is the fallback where the box cannot size to its text.
      size={Math.max(4, (draft ?? name).length)}
      className="h-7 max-w-72 min-w-16 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium text-ellipsis outline-none field-sizing-content hover:border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

/** A history button that is refused keeps its place in the tab order and under the pointer, so its tooltip can say why. */
const REFUSED = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent';

/**
 * Undo and Redo. History is partitioned by mode (`store/historyModes.ts`): in planning the
 * buttons step through the edits to the pieces and stop at an edit to the wall, and while
 * the wall is open for editing, the other way round. A button stopped like that is disabled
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

/**
 * Opens the Edit wall panel, the one place the wall's size, trim, spacing and features
 * (doors, windows, switches…) are changed. While it is open the button shows pressed, and
 * pressing it again closes it, like Done. Neither is an undo step. Pressed during
 * onboarding, it leaves onboarding for the panel.
 */
function EditWall() {
  const open = useWallEditStore((s) => s.mode === 'edit');
  return (
    <Button
      id={EDIT_WALL_BUTTON_ID}
      variant="outline"
      aria-pressed={open}
      title={open ? 'Close Edit wall' : 'Size, trim, spacing, doors, windows and fixtures'}
      className={open ? PRESSED : undefined}
      onClick={() => (open ? wallEditStore.getState().close() : wallEditStore.getState().openEdit())}
    >
      Edit wall
    </Button>
  );
}

/**
 * Takes the user to "Arrange automatically" in the inspector: unfolds it if a selected piece
 * has it folded, scrolls it into view and puts focus on its first control. While Edit wall
 * or onboarding has the inspector's place there is nowhere to go, so it waits.
 */
function ArrangeButton() {
  const busy = useWallEditStore((s) => s.mode);
  const reveal = (): void => {
    uiStore.getState().setLayoutPanelOpen(true);
    // After the panel has unfolded.
    requestAnimationFrame(() => {
      const panel = document.getElementById(AUTO_ARRANGE_ID);
      panel?.scrollIntoView({ block: 'nearest' });
      panel?.querySelector<HTMLElement>('[role="radio"]:not([disabled]), button:not([disabled])')?.focus();
    });
  };
  return (
    <span title={busy === 'edit' ? 'Close Edit wall first' : busy === 'onboarding' ? 'Finish or skip setup first' : 'Grid, Row or Salon: arrange the pieces in one go'}>
      <Button disabled={busy !== 'planning'} onClick={reveal}>
        <LayoutDashboard data-icon="inline-start" />
        Arrange automatically
      </Button>
    </span>
  );
}

export function TopBar() {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4">
      <h1 className="text-lg font-bold tracking-tight">Salon</h1>
      <FileMenu />
      <div className="flex min-w-0 items-center gap-2">
        <WallName />
        <EditWall />
      </div>
      <div className="ml-auto flex items-center gap-3">
        <SaveStatus />
        <History />
        <UnitToggle />
        <ArrangeButton />
      </div>
    </header>
  );
}
