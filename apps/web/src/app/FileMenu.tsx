import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { wallBounds } from '@salon/geometry';
import { isScanFile, mouldingGuessed, readScan } from '../doc/scanImport';
import type { DocId } from '../doc/types';
import { chordsFor } from '../interaction/keymap';
import type { DocSummary } from '../persistence/repository';
import { addScannedFrames } from '../store/actions/items';
import { docStore, useDocStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { downloadBlob, downloadText, svgToPng } from './download';
import { imageFileName, imageSize } from './exportImage';
import { isApplePlatform } from './platform';
import { openShoppingList } from './ShoppingListDialog';
import { walls } from './session';
import { exportWall, formatChangedAt, type WallResult } from './walls';

export const WALL_NAME_FIELD_ID = 'wall-name';

/** At most this many problems are listed; a damaged file can have hundreds. */
const ERRORS_SHOWN = 8;

type Problem = { title: string; lead: string; errors: readonly string[] };

type AfterClose = { run: () => void; takesFocus: boolean };

/**
 * The File menu (A-28, OUT-6, OUT-7): the saved walls and the ways in and out of them.
 * Every decision is in `walls.ts` and `exportImage.ts`; this is the menu, the two dialogs
 * (confirm a delete, say why something failed) and the file picker.
 *
 * Opening another wall saves the open one first. Undo history belongs to the wall that is
 * open, for this visit: it is not kept across a switch.
 */
export function FileMenu() {
  const name = useDocStore((s) => s.doc.name);
  const currentId = useDocStore((s) => s.doc.id);
  const [recent, setRecent] = useState<readonly DocSummary[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The last problem stays in place while its dialog closes, so the text does not vanish mid-fade.
  const [problem, setProblemText] = useState<Problem | null>(null);
  const [problemOpen, setProblemOpen] = useState(false);
  const setProblem = (next: Problem): void => {
    setProblemText(next);
    setProblemOpen(true);
  };
  const trigger = useRef<HTMLButtonElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  /** What to do once the menu has closed and given up the focus. */
  const afterClose = useRef<AfterClose | null>(null);

  const report = (title: string, lead: string) => (result: WallResult): void => {
    if (!result.ok) setProblem({ title, lead, errors: result.errors });
  };
  const nothingChanged = 'Nothing was changed.';

  const refreshRecent = (): void => {
    void walls()
      .list()
      .then(setRecent, () => setRecent([]));
  };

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
      setProblem({ title: 'The image could not be made', lead: 'The wall itself is unchanged.', errors: [e instanceof Error ? e.message : String(e)] });
    }
  };

  const importFile = async (file: File): Promise<void> => {
    let text: string;
    try {
      text = await file.text();
    } catch (e) {
      setProblem({ title: 'That file could not be read', lead: nothingChanged, errors: [e instanceof Error ? e.message : String(e)] });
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
        setProblem({ title, lead: `“${file.name}” is not a scan Salon can read. ${nothingChanged}`, errors: scan.errors });
        return;
      }
      const added = addScannedFrames(docStore, uiStore, scan.frames);
      if (!added.ok) {
        setProblem({ title, lead: nothingChanged, errors: [added.error] });
        return;
      }
      const guessed = scan.frames.filter(mouldingGuessed).length;
      uiStore.getState().setNotice(
        `${added.added === 1 ? '1 scanned frame was' : `${added.added} scanned frames were`} added, marked as already yours.` +
          (guessed > 0 ? ` Check the moulding width on ${guessed === 1 ? '1 of them' : `${guessed} of them`}: the scan cannot tell moulding from mat.` : ''),
      );
      return;
    }
    report('That file could not be imported', `“${file.name}” is not a wall Salon can open. ${nothingChanged}`)(await walls().importJson(text));
  };

  const focusName = (): void => {
    const field = document.getElementById(WALL_NAME_FIELD_ID);
    if (field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  };

  return (
    <>
      {/* Not modal: the page behind is not hidden from a screen reader while the menu is open (a modal menu marks it aria-hidden with its controls still focusable). Focus still returns to File on close. */}
      <DropdownMenu modal={false} onOpenChange={(open) => open && refreshRecent()}>
        <DropdownMenuTrigger asChild>
          {/* The top bar's own size. The chevron says it opens a menu; the name stays "File". */}
          <Button ref={trigger} variant="ghost" className="gap-1 has-data-[icon=inline-end]:pr-1.5">
            File
            <ChevronDown aria-hidden data-icon="inline-end" className="size-3.5 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-56"
          onCloseAutoFocus={(e) => {
            const after = afterClose.current;
            afterClose.current = null;
            if (after === null) return;
            // Either the action puts focus somewhere itself, or focus goes back to File first and the action follows.
            if (after.takesFocus) e.preventDefault();
            after.run();
          }}
        >
          <DropdownMenuItem
            onSelect={() => {
              // A new wall opens in onboarding, whose first step takes the focus.
              afterClose.current = { takesFocus: true, run: () => undefined };
              void walls().newWall().then(report('A new wall could not be started', nothingChanged));
            }}
          >
            New wall
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Open recent</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
              <DropdownMenuRadioGroup
                value={currentId}
                onValueChange={(id) => {
                  void walls()
                    .open(id as DocId)
                    .then(report('That wall could not be opened', 'The wall you had open is still open.'));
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
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => (afterClose.current = { takesFocus: true, run: focusName })}>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void walls().duplicate().then(report('The wall could not be duplicated', nothingChanged))}>
            Duplicate wall
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => (afterClose.current = { takesFocus: false, run: () => setConfirmDelete(true) })}>
            Delete wall…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => filePicker.current?.click()}>Import JSON…</DropdownMenuItem>
          <DropdownMenuItem onSelect={exportJson}>Export JSON</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportImage()}>Export image (PNG)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (afterClose.current = { takesFocus: false, run: openShoppingList })}>Shopping list…</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            aria-keyshortcuts="?"
            onSelect={() => (afterClose.current = { takesFocus: false, run: () => uiStore.getState().setShortcutsOpen(true) })}
          >
            Keyboard shortcuts
            {/* Said by aria-keyshortcuts; hidden here so the item's name is just its name. */}
            <DropdownMenuShortcut aria-hidden>{chordsFor('showShortcuts', isApplePlatform())[0]?.text}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* The picker behind "Import JSON…". Hidden from everyone: the menu item is its control. */}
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

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the wall and everything on it from this browser. It cannot be undone. To keep a copy, cancel and use Export JSON first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              variant="destructive"
              onClick={() => void walls().remove(docStore.getState().doc.id).then(report('The wall could not be deleted', 'It is still saved.'))}
            >
              Delete wall
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={problemOpen} onOpenChange={setProblemOpen}>
        <DialogContent
          data-testid="file-problem"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{problem?.title}</DialogTitle>
            <DialogDescription>{problem?.lead}</DialogDescription>
          </DialogHeader>
          {/* It scrolls when a file has many problems, so it takes focus: the arrow keys scroll it. */}
          <ul
            aria-label="What is wrong"
            tabIndex={0}
            className="flex max-h-60 list-disc flex-col gap-1 overflow-y-auto rounded-sm pl-5 text-sm break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {problem?.errors.slice(0, ERRORS_SHOWN).map((error) => <li key={error}>{error}</li>)}
            {problem !== null && problem.errors.length > ERRORS_SHOWN && (
              <li className="list-none text-muted-foreground">and {problem.errors.length - ERRORS_SHOWN} more</li>
            )}
          </ul>
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>
    </>
  );
}
