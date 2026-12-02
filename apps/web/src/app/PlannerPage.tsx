import { useEffect } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Canvas } from '../canvas/Canvas';
import { commandForKey } from '../interaction/keymap';
import { Inspector } from '../panels/inspector/Inspector';
import { LeftPanel } from '../panels/LeftPanel';
import { runCommand } from '../store/commands';
import { docStore } from '../store/useDocStore';
import { uiStore } from '../store/useUiStore';
import { useWallEditStore, wallEditStore } from '../wallEdit/useWallEditStore';
import { EditWallPanel } from '../wallEdit/EditWallPanel';
import { OnboardingPanel } from '../wallEdit/OnboardingPanel';
import { useDocStore } from '../store/useDocStore';
import { isApplePlatform } from './platform';
import { dismissNotice } from './session';
import { ShortcutsDialog } from './ShortcutsDialog';
import { TopBar } from './TopBar';
import { useSession } from './useSession';

/** True when focus is in a text box holding edits that have not been committed to the doc. */
function hasUncommittedText(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.draft === 'true';
}

/** True when the keystroke belongs to a field: Backspace there edits text, it does not delete a piece. */
function isTextEntry(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * True when the keystroke is inside a menu or a dialog: every key there is that layer's
 * own (arrows walk a menu, Escape closes a dialog), never a command on the wall behind it.
 */
function isInOverlay(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="menu"], [role="dialog"], [role="alertdialog"]') !== null;
}

/**
 * True when focus is on a control that moves with the arrow keys itself: one of a set of
 * radio buttons (units, orientation, the scale cue, the arrange choices). An arrow there
 * changes the choice; it must not also nudge the selection.
 */
function takesArrowKeys(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="radio"], [role="radiogroup"], [role="slider"], [role="tab"]') !== null;
}

/**
 * The planner's keyboard shortcuts. Which chord means which command, and when a key
 * belongs to a text field instead, is all in the table in `interaction/keymap.ts`; what each
 * command does is in `store/commands.ts`. This only joins the two to the window.
 */
function useKeyboardShortcuts(): void {
  useEffect(() => {
    const mac = isApplePlatform();
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isInOverlay(e.target)) return;
      const command = commandForKey(e, {
        mac,
        inTextField: isTextEntry(e.target),
        hasDraft: hasUncommittedText(e.target),
        arrowsTaken: takesArrowKeys(e.target),
      });
      if (command === null) return;
      if (runCommand(command, { doc: docStore, ui: uiStore, wallEdit: wallEditStore })) e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

function Notice({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-3 border-b border-warning-border bg-warning px-3 py-2 text-sm text-warning-foreground"
    >
      <p className="min-w-0 flex-1 break-words">{message}</p>
      <button
        type="button"
        onClick={dismissNotice}
        className="shrink-0 rounded-sm px-1 font-medium underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Dismiss
      </button>
    </div>
  );
}

/**
 * The planner: top bar, then library and layers, the canvas, and the right-hand panel. That
 * panel is the inspector while planning (the default), the Edit wall panel while the wall is
 * being edited, and the onboarding panel while a wall made in this visit is being set up
 * (`wallEdit/wallEditStore.ts`). Wall features can be added and changed only in Edit wall
 * and on onboarding's first step.
 */
export function PlannerPage() {
  const phase = useSession((s) => s.phase);
  const notice = useSession((s) => s.notice);
  const mode = useWallEditStore((s) => s.mode);
  const name = useDocStore((s) => s.doc.name);
  useKeyboardShortcuts();

  // The tab is named after the wall, so several open walls can be told apart.
  useEffect(() => {
    document.title = phase === 'ready' ? `${name} — Salon` : 'Salon';
    return () => {
      document.title = 'Salon';
    };
  }, [name, phase]);

  // Until the saved wall is loaded there is nothing to edit: edits to the placeholder would be lost.
  if (phase === 'loading') {
    return (
      <div role="status" className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Opening your wall…
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-dvh min-w-[900px] flex-col overflow-hidden text-foreground">
        <TopBar />
        {notice !== null && <Notice message={notice} />}
        {/* Edit wall and onboarding take the inspector's place, a little wider, and the canvas stays live beside them. */}
        <div
          className={`grid min-h-0 flex-1 ${
            mode !== 'planning' ? 'grid-cols-[260px_minmax(0,1fr)_340px]' : 'grid-cols-[260px_minmax(0,1fr)_260px]'
          }`}
        >
          <LeftPanel />
          <main aria-label="Canvas" className="min-h-0 min-w-0">
            <Canvas />
          </main>
          {mode === 'edit' ? <EditWallPanel /> : mode === 'onboarding' ? <OnboardingPanel /> : <Inspector />}
        </div>
        <ShortcutsDialog />
      </div>
    </TooltipProvider>
  );
}
