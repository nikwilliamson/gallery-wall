import { MoreHorizontal } from 'lucide-react';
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { nothingChanged, reportResult } from '../../app/fileProblem';
import { walls } from '../../app/session';
import { WALL_NAME_MAX_LENGTH } from '../../doc/limits';
import { docStore, useDocStore } from '../../store/useDocStore';

export const WALL_NAME_FIELD_ID = 'wall-name';

/** The wall's name, edited where it stands. An empty name is not a name: the old one stays. */
function WallName() {
  const name = useDocStore((s) => s.doc.name);
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (): void => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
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
      maxLength={WALL_NAME_MAX_LENGTH}
      className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[15px] font-semibold text-ellipsis outline-none hover:border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

/**
 * The wall's name as a heading-sized field, and its actions: Rename, Duplicate wall and
 * Delete wall. Delete asks first; the other two act at once.
 */
export function WallActions() {
  const name = useDocStore((s) => s.doc.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  /** What to do once the menu has closed and given up the focus. */
  const afterClose = useRef<{ run: () => void; takesFocus: boolean } | null>(null);

  const focusName = (): void => {
    const field = document.getElementById(WALL_NAME_FIELD_ID);
    if (field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  };

  return (
    <div className="flex items-center gap-1 border-b px-3 py-2">
      <WallName />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="ghost" size="icon" aria-label="Wall actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-48"
          onCloseAutoFocus={(e) => {
            const after = afterClose.current;
            afterClose.current = null;
            if (after === null) return;
            // Either the action puts focus somewhere itself, or focus goes back to the button first and the action follows.
            if (after.takesFocus) e.preventDefault();
            after.run();
          }}
        >
          <DropdownMenuItem onSelect={() => (afterClose.current = { takesFocus: true, run: focusName })}>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void walls().duplicate().then(reportResult('The wall could not be duplicated', nothingChanged))}>
            Duplicate wall
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => (afterClose.current = { takesFocus: false, run: () => setConfirmDelete(true) })}>
            Delete wall…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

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
              This removes the wall and everything on it from this browser. It cannot be undone. To keep a copy, cancel and use Export first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              variant="destructive"
              onClick={() => void walls().remove(docStore.getState().doc.id).then(reportResult('The wall could not be deleted', 'It is still saved.'))}
            >
              Delete wall
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
