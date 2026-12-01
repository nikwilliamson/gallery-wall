import { Redo2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { UnitSystem } from '../doc/types';
import { docStore, useDocStore } from '../store/useDocStore';
import { useWizardStore, wizardStore } from '../wizard/useWizardStore';
import { useSession } from './useSession';

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
const UNDO_KEYS = isMac ? '⌘Z' : 'Ctrl+Z';
const REDO_KEYS = isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z';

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
      aria-label="Wall name"
      value={draft ?? name}
      data-draft={draft !== null}
      autoComplete="off"
      spellCheck={false}
      maxLength={120}
      className="h-7 w-56 min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium text-ellipsis outline-none hover:border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

function History() {
  const canUndo = useDocStore((s) => s.canUndo);
  const canRedo = useDocStore((s) => s.canRedo);
  const undoLabel = useDocStore((s) => s.undoStack.at(-1)?.label);
  const redoLabel = useDocStore((s) => s.redoStack.at(-1)?.label);

  return (
    <div role="group" aria-label="History" className="flex items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Undo"
            aria-keyshortcuts="Meta+Z Control+Z"
            disabled={!canUndo}
            onClick={() => docStore.getState().undo()}
          >
            <Undo2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Undo{undoLabel === undefined ? '' : `: ${undoLabel}`} ({UNDO_KEYS})
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Redo"
            aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
            disabled={!canRedo}
            onClick={() => docStore.getState().redo()}
          >
            <Redo2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Redo{redoLabel === undefined ? '' : `: ${redoLabel}`} ({REDO_KEYS})
        </TooltipContent>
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
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      spacing={0}
      aria-label="Units"
      value={unit}
      // Radix reports '' when the pressed item is pressed again; one unit is always on.
      onValueChange={(value) => {
        if (value === 'imperial' || value === 'metric') setUnit(value);
      }}
    >
      <ToggleGroupItem value="imperial" aria-label="Imperial" className="data-[state=on]:bg-primary/10 data-[state=on]:text-primary">
        in
      </ToggleGroupItem>
      <ToggleGroupItem value="metric" aria-label="Metric" className="data-[state=on]:bg-primary/10 data-[state=on]:text-primary">
        mm
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

function SaveStatus() {
  const doc = useDocStore((s) => s.doc);
  const savedDoc = useSession((s) => s.savedDoc);
  const saveFailed = useSession((s) => s.saveFailed);
  const text = doc === savedDoc ? 'Saved' : saveFailed ? 'Not saved' : 'Saving…';
  return (
    <p role="status" data-testid="save-status" className="w-16 text-right text-xs text-muted-foreground">
      {text}
    </p>
  );
}

function WallSetup() {
  const open = useWizardStore((s) => s.open);
  return (
    <Button variant="outline" size="sm" aria-pressed={open} onClick={() => wizardStore.getState().start()}>
      Wall setup
    </Button>
  );
}

export function TopBar() {
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b bg-background px-3">
      <span className="text-sm font-semibold tracking-tight">Salon</span>
      <WallName />
      <WallSetup />
      <div className="ml-auto flex items-center gap-3">
        <History />
        <UnitToggle />
        <SaveStatus />
      </div>
    </header>
  );
}
