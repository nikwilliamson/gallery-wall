import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { wallBounds } from '@salon/geometry';
import { isScanFile, mouldingGuessed, readScan } from '../doc/scanImport';
import type { DocId } from '../doc/types';
import type { DocSummary } from '../persistence/repository';
import { addScannedFrames } from '../store/actions/items';
import { docStore, useDocStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { downloadBlob, downloadText, svgToPng } from './download';
import { imageFileName, imageSize } from './exportImage';
import { nothingChanged, reportProblem, reportResult } from './fileProblem';
import { openShoppingList } from './ShoppingListDialog';
import { walls } from './session';
import { exportWall, formatChangedAt } from './walls';


const exportJson = (): void => {
  const { fileName, text } = exportWall(docStore.getState().doc);
  downloadText(text, fileName, 'application/json');
};

const exportImage = async (): Promise<void> => {
  try {
    const doc = docStore.getState().doc;
    const bounds = wallBounds(doc.wall);
    const size = imageSize(bounds.w, bounds.h);
    // Loaded when first asked for: the server renderer is not needed to plan a wall.
    const { wallSvgMarkup } = await import('../canvas/wallMarkup');
    downloadBlob(await svgToPng(wallSvgMarkup(doc, size), size.width, size.height), imageFileName(doc.name));
  } catch (e) {
    reportProblem({ title: 'The image could not be made', lead: 'The wall itself is unchanged.', errors: [e instanceof Error ? e.message : String(e)] });
  }
};

const importFile = async (file: File): Promise<void> => {
  let text: string;
  try {
    text = await file.text();
  } catch (e) {
    reportProblem({ title: 'That file could not be read', lead: nothingChanged, errors: [e instanceof Error ? e.message : String(e)] });
    return;
  }
  // A file from the Frame Scanner phone app adds its frames to the open wall; anything else is a wall.
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    // Not JSON at all: the wall import below says so.
  }
  if (isScanFile(raw)) {
    const title = 'Those scanned frames could not be added';
    const scan = readScan(raw);
    if (!scan.ok) {
      reportProblem({ title, lead: `“${file.name}” is not a scan Salon can read. ${nothingChanged}`, errors: scan.errors });
      return;
    }
    const added = addScannedFrames(docStore, uiStore, scan.frames);
    if (!added.ok) {
      reportProblem({ title, lead: nothingChanged, errors: [added.error] });
      return;
    }
    const guessed = scan.frames.filter(mouldingGuessed).length;
    uiStore.getState().setNotice(
      `${added.added === 1 ? '1 scanned frame was' : `${added.added} scanned frames were`} added, marked as already yours.` +
        (guessed > 0 ? ` Check the moulding width on ${guessed === 1 ? '1 of them' : `${guessed} of them`}: the scan cannot tell moulding from mat.` : ''),
    );
    return;
  }
  reportResult('That file could not be imported', `“${file.name}” is not a wall Salon can open. ${nothingChanged}`)(await walls().importJson(text));
};

/**
 * The header's file buttons (A-28, OUT-6, OUT-7): New wall, Open (the saved walls), Import and
 * Export. Every decision is in `walls.ts` and `exportImage.ts`; this is the buttons, the
 * dropdowns and the file picker. Problems are said by `fileProblem.tsx`.
 *
 * Opening another wall saves the open one first. Undo history belongs to the wall that is
 * open, for this visit: it is not kept across a switch.
 */
export function HeaderActions() {
  const name = useDocStore((s) => s.doc.name);
  const currentId = useDocStore((s) => s.doc.id);
  const [recent, setRecent] = useState<readonly DocSummary[]>([]);
  const filePicker = useRef<HTMLInputElement>(null);
  /** Set when an Export item opens a dialog: that dialog is opened once the menu has closed and given up the focus. */
  const openAfterClose = useRef(false);

  const refreshRecent = (): void => {
    void walls()
      .list()
      .then(setRecent, () => setRecent([]));
  };

  return (
    <>
      {/* A new wall opens in onboarding, whose first step takes the focus. */}
      <Button variant="ghost" onClick={() => void walls().newWall().then(reportResult('A new wall could not be started', nothingChanged))}>
        New wall
      </Button>

      {/* Not modal: the page behind is not hidden from a screen reader while the menu is open (a modal menu marks it aria-hidden with its controls still focusable). Focus still returns to the button on close. */}
      <DropdownMenu modal={false} onOpenChange={(open) => open && refreshRecent()}>
        <DropdownMenuTrigger asChild>
          {/* The top bar's own size. The chevron says it opens a menu; the name stays "Open". */}
          <Button variant="ghost" className="gap-1 has-data-[icon=inline-end]:pr-1.5">
            Open
            <ChevronDown aria-hidden data-icon="inline-end" className="size-3.5 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 w-64 overflow-y-auto" align="start">
          <DropdownMenuRadioGroup
            value={currentId}
            onValueChange={(id) => {
              void walls()
                .open(id as DocId)
                .then(reportResult('That wall could not be opened', 'The wall you had open is still open.'));
            }}
          >
            {/* The open wall is always in the list, with its name as it is now. */}
            {(recent.some((w) => w.id === currentId) ? recent : [{ id: currentId, name, updatedAt: '' }, ...recent]).map((w) => {
              const changed = formatChangedAt(w.updatedAt, new Date());
              return (
                <DropdownMenuRadioItem key={w.id} value={w.id} data-wall={w.id}>
                  <span className="min-w-0 flex-1 truncate">{w.id === currentId ? name : w.name}</span>
                  {changed !== '' && <span className="shrink-0 text-xs text-muted-foreground">{changed}</span>}
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button variant="ghost" onClick={() => filePicker.current?.click()}>
        Import
      </Button>

      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="gap-1 has-data-[icon=inline-end]:pr-1.5">
            Export
            <ChevronDown aria-hidden data-icon="inline-end" className="size-3.5 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-56"
          align="start"
          onCloseAutoFocus={() => {
            if (!openAfterClose.current) return;
            openAfterClose.current = false;
            // Focus goes back to Export first; the dialog then takes it, and gives it back.
            openShoppingList();
          }}
        >
          <DropdownMenuItem onSelect={exportJson}>Wall file (JSON)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportImage()}>Image (PNG)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (openAfterClose.current = true)}>Shopping list…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* The picker behind Import. Hidden from everyone: the button is its control. */}
      <input
        ref={filePicker}
        type="file"
        accept=".json,.salon,application/json"
        hidden
        tabIndex={-1}
        aria-hidden
        data-testid="import-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared, so choosing the same file again is still a change.
          e.target.value = '';
          if (file !== undefined) void importFile(file);
        }}
      />
    </>
  );
}
