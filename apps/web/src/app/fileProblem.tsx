import { useSyncExternalStore } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { WallResult } from './walls';

/** At most this many problems are listed; a damaged file can have hundreds. */
const ERRORS_SHOWN = 8;

/** The lead for a problem that stopped an action before it changed anything. */
export const nothingChanged = 'Nothing was changed.';

export type FileProblem = { title: string; lead: string; errors: readonly string[] };

// The last problem stays in place while its dialog closes, so the text does not vanish mid-fade.
let problem: FileProblem | null = null;
let open = false;
const listeners = new Set<() => void>();

const emit = (): void => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Says why a file action failed. `<FileProblemDialog />` is mounted once on the page and shows it. */
export function reportProblem(p: FileProblem): void {
  problem = p;
  open = true;
  emit();
}

/** A callback for a `WallResult`: silent when it worked, the problem dialog when it did not. */
export function reportResult(title: string, lead: string): (r: WallResult) => void {
  return (result) => {
    if (!result.ok) reportProblem({ title, lead, errors: result.errors });
  };
}

function setOpen(next: boolean): void {
  open = next;
  emit();
}

export function FileProblemDialog() {
  const isOpen = useSyncExternalStore(subscribe, () => open);
  const shown = useSyncExternalStore(subscribe, () => problem);
  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent data-testid="file-problem">
        <DialogHeader>
          <DialogTitle>{shown?.title}</DialogTitle>
          <DialogDescription>{shown?.lead}</DialogDescription>
        </DialogHeader>
        {/* It scrolls when a file has many problems, so it takes focus: the arrow keys scroll it. */}
        <ul
          aria-label="What is wrong"
          tabIndex={0}
          className="flex max-h-60 list-disc flex-col gap-1 overflow-y-auto rounded-sm pl-5 text-sm break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {shown?.errors.slice(0, ERRORS_SHOWN).map((error) => <li key={error}>{error}</li>)}
          {shown !== null && shown.errors.length > ERRORS_SHOWN && (
            <li className="list-none text-muted-foreground">and {shown.errors.length - ERRORS_SHOWN} more</li>
          )}
        </ul>
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
