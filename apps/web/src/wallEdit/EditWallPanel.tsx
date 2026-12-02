import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { selectionLeaves } from '../doc/groups';
import { useDocStore } from '../store/useDocStore';
import { useUiStore } from '../store/useUiStore';
import { wallEditStore } from './useWallEditStore';
import { firstInvalidField, WallControls } from './WallControls';

/** The top bar's "Edit wall" button, which opened this panel and gets focus back when it closes. */
export const EDIT_WALL_BUTTON_ID = 'edit-wall-button';

/**
 * Edit wall: one panel, docked beside the canvas in place of the inspector, with every wall
 * control in a single scrolling column. There are no steps. While it is open the wall is
 * open for editing, the only state in which wall features can be added or changed
 * (`canEditFixtures`). Done, the top bar's button and Escape (with nothing selected) close
 * it; whatever is selected stays selected.
 *
 * Gallery pieces can still be selected and moved meanwhile, but this panel stays on the
 * wall: a selected piece's own fields are in the inspector, which is back once this closes.
 */
export function EditWallPanel() {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pieceSelected = useSelectedPieces();
  // The panel announces itself and starts keyboard users at its top.
  useEffect(() => {
    heading.current?.focus();
    // Closing (Done, or Escape with focus on one of the panel's buttons) takes what had focus
    // off the page. Focus then goes back to the button that opens the panel, not to nowhere.
    // Focus that is somewhere else already (the canvas, the top bar's own button) stays there.
    return () => {
      queueMicrotask(() => {
        const active = document.activeElement;
        if (active === null || active === document.body) document.getElementById(EDIT_WALL_BUTTON_ID)?.focus();
      });
    };
  }, []);
  const done = (): void => {
    // A field still showing an error has not been saved: stay until it is fixed or cleared.
    const invalid = firstInvalidField(panel.current);
    if (invalid !== null) return invalid.focus();
    wallEditStore.getState().close();
  };
  return (
    <aside ref={panel} aria-label="Edit wall" className="flex min-h-0 flex-col border-l bg-background">
      <h2 ref={heading} tabIndex={-1} className="border-b px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground outline-none">
        Edit wall
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <WallControls />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2">
        {pieceSelected && (
          <p data-testid="edit-wall-piece-note" className="min-w-0 text-xs text-muted-foreground">
            Close Edit wall to change the selected piece.
          </p>
        )}
        <Button size="sm" className="ml-auto" onClick={done}>
          Done
        </Button>
      </div>
    </aside>
  );
}

/** True when the selection holds a gallery piece or a group of them. */
function useSelectedPieces(): boolean {
  const doc = useDocStore((s) => s.doc);
  const selection = useUiStore((s) => s.selection);
  return selectionLeaves(doc, selection).length > 0;
}
