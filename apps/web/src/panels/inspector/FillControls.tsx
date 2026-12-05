import { Grid2x2Plus, LoaderCircle, ShoppingCart, Shuffle } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { openFillSetup } from '../../app/FillSetupDialog';
import { fillSession } from '../../app/fillSession';
import { safeLocalStorage } from '../../app/platform';
import { openShoppingList } from '../../app/ShoppingListDialog';
import { areaOf } from '../../doc/areas';
import { describeFillSummary, fillScopeKey, type FillRunState } from '../../doc/fillMessages';
import { fillPlan, type FillScope } from '../../doc/toFillRequest';
import type { AreaId } from '../../doc/types';
import { readFillPrefs } from '../../store/fillPrefs';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { Callout } from '../../ui/Callout';

/** The fill scope a key names (`fillScopeKey`). */
export const scopeOf = (key: string): FillScope => (key === 'wall' ? { kind: 'wall' } : { kind: 'area', id: key as AreaId });

/**
 * Fill and Shuffle while a fill runs: unavailable, but still focusable (`aria-disabled`, not
 * `disabled`), so the button pressed keeps keyboard focus through the run.
 */
const BUSY = 'aria-disabled:pointer-events-none aria-disabled:opacity-50';

/**
 * Fill the wall's controls: the button that fills (asking the wizard's questions the first
 * time), then how the fill went. The whole wall's controls report a fill of any scope (an area's
 * fill selects what it added, so its own inspector is gone by then); an area's report only its own.
 * The wall's style, layout, size and density are the Look section's (`LookSection`).
 * Shuffle asks for another fill with the same answers.
 */
export function FillControls({ scope }: { scope: FillScope }) {
  const doc = useDocStore((s) => s.doc);
  const revision = useDocStore((s) => s.revision);
  const fill = useUiStore((s) => s.fill);
  const key = fillScopeKey(scope);
  const running = fill.status === 'running';
  // Read each render: the step writes them, and pressing Fill re-renders through the run state.
  const answered = readFillPrefs(safeLocalStorage(), doc.id) !== null;
  // The last fill that landed, kept on show (Shuffle unavailable) while a Shuffle runs.
  const [lastDone, setLastDone] = useState<Extract<FillRunState, { status: 'done' }> | null>(null);
  if (fill.status === 'done' && fill !== lastDone) setLastDone(fill);
  const landed = fill.status === 'done' ? fill : running ? lastDone : null;

  /** The run's scope, when these controls report it. */
  const reported = (runKey: string): boolean => runKey === key || scope.kind === 'wall';
  const done = landed !== null && landed.revision === revision && reported(landed.summary.scopeKey) ? landed.summary : null;
  const failed = fill.status === 'failed' && fill.revision === revision && reported(fill.scopeKey) ? fill : null;
  const doneArea = done !== null && done.scopeKey !== 'wall' && done.scopeKey !== key ? areaOf(doc, done.scopeKey) : undefined;

  const run = (target: FillScope, shuffle = false): void => {
    if (running) return;
    // A remembered "Keep layout: No" takes frames off: ask again, so the live count is seen first.
    const stored = readFillPrefs(safeLocalStorage(), doc.id);
    if (!shuffle && stored !== null && !stored.answers.keepLayout && fillPlan(doc, target, false).removals.length > 0) {
      openFillSetup(target);
      return;
    }
    if (target.kind === 'wall') uiStore.getState().setEnteredGroup(null);
    void fillSession.run(target, { shuffle });
  };


  return (
    <div data-testid="fill-controls" data-scope={key} className="flex flex-col gap-1.5 border-t pt-2.5">
      <div className="flex items-center gap-2">
        <Button variant={scope.kind === 'wall' ? 'default' : 'outline'} size="sm" data-testid="fill-wall" className={`flex-1 ${BUSY}`} aria-disabled={running || undefined} onClick={() => run(scope)}>
          <Grid2x2Plus data-icon="inline-start" />
          {scope.kind === 'wall' ? 'Fill the wall' : 'Fill this area'}
        </Button>
        {answered && (
          <Button
            variant="link"
            size="xs"
            className={BUSY}
            aria-disabled={running || undefined}
            onClick={() => {
              if (!running) openFillSetup(done !== null ? scopeOf(done.scopeKey) : scope);
            }}
          >
            Change answers
          </Button>
        )}
      </div>

      {running && (
        <p role="status" data-testid="fill-status" data-status="running" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
          Filling…
        </p>
      )}
      {done !== null ? (
        <>
          <div role="status" data-testid="fill-summary" className="flex flex-col gap-1 text-xs">
            {describeFillSummary(done).map((line, i) => (
              <p key={line} className={i === 0 ? undefined : 'text-muted-foreground'}>
                {i === 0 && doneArea !== undefined ? `${doneArea.name}: ${line}` : line}
              </p>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className={BUSY}
              aria-disabled={running || undefined}
              title="Show another fill with the same answers"
              onClick={() => run(scopeOf(done.scopeKey), true)}
            >
              <Shuffle data-icon="inline-start" />
              Shuffle
            </Button>
            <Button variant="outline" size="sm" onClick={openShoppingList}>
              <ShoppingCart data-icon="inline-start" />
              Shopping list
            </Button>
          </div>
        </>
      ) : failed !== null ? (
        <Callout role="status" data-testid="fill-status" data-status="failed" className="rounded-md px-2 py-1.5 text-xs">
          {failed.message}
        </Callout>
      ) : running ? null : (
        <p data-testid="fill-hint" className="text-xs text-muted-foreground">
          {scope.kind === 'wall' ? 'Uses the frames you have, then adds frames you can buy.' : 'Fills this area with the frames you have, then frames you can buy.'}
        </p>
      )}
    </div>
  );
}
