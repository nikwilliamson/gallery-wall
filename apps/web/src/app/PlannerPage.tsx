import { useEffect } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Canvas } from '../canvas/Canvas';
import { commandForKey } from '../interaction/keymap';
import { Inspector } from '../panels/inspector/Inspector';
import { LeftPanel } from '../panels/LeftPanel';
import { docStore } from '../store/useDocStore';
import { useWizardStore } from '../wizard/useWizardStore';
import { WallWizard } from '../wizard/WallWizard';
import { dismissNotice } from './session';
import { TopBar } from './TopBar';
import { useSession } from './useSession';

/** True when focus is in a text box holding edits that have not been committed to the doc. */
function hasUncommittedText(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.draft === 'true';
}

function useHistoryShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const command = commandForKey(e);
      // Mid-edit, undo belongs to the text box. Otherwise it is the doc's, even from a field.
      if (command === null || hasUncommittedText(e.target)) return;
      e.preventDefault();
      if (command === 'undo') docStore.getState().undo();
      else docStore.getState().redo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

function Notice({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-3 border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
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

/** The planner: top bar, then library and layers, the canvas, and the inspector. */
export function PlannerPage() {
  const phase = useSession((s) => s.phase);
  const notice = useSession((s) => s.notice);
  const wizardOpen = useWizardStore((s) => s.open);
  useHistoryShortcuts();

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
        {/* The wizard takes the inspector's place, a little wider, and the canvas stays live beside it. */}
        <div
          className={`grid min-h-0 flex-1 ${
            wizardOpen ? 'grid-cols-[260px_minmax(0,1fr)_340px]' : 'grid-cols-[260px_minmax(0,1fr)_260px]'
          }`}
        >
          <LeftPanel />
          <main aria-label="Canvas" className="min-h-0 min-w-0">
            <Canvas />
          </main>
          {wizardOpen ? <WallWizard /> : <Inspector />}
        </div>
      </div>
    </TooltipProvider>
  );
}
