import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { keepMyVersion, reloadForLatest } from './session';

export const STALE_TAB_MESSAGE = 'This wall was changed in another tab. Reload to see the latest version.';

/**
 * Shown, and kept showing, while another tab has changed the open wall since this tab
 * loaded it. Nothing is saved from this tab until the user chooses: "Reload" takes the
 * other tab's version, "Keep my version" writes this tab's over it, after a second click
 * to confirm. It cannot be dismissed, because either choice loses somebody's work and
 * neither should happen by itself.
 *
 * It floats under the top bar instead of taking a row of the layout, so the canvas does
 * not jump when it appears.
 */
export function StaleTabNotice() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  return createPortal(
    <div
      role="alert"
      data-testid="stale-tab-notice"
      className="fixed top-12 left-1/2 z-50 flex max-w-[min(44rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-md border border-warning-border bg-warning px-3 py-2 text-sm text-warning-foreground shadow-md"
    >
      {confirming ? (
        <>
          <p className="min-w-0 flex-1">Overwrite the other tab’s changes with this tab’s version? The other tab’s changes will be lost.</p>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void keepMyVersion().finally(() => {
                setBusy(false);
                setConfirming(false);
              });
            }}
          >
            Overwrite
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <>
          <p className="min-w-0 flex-1">{STALE_TAB_MESSAGE}</p>
          <Button size="sm" onClick={reloadForLatest}>
            Reload
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>
            Keep my version
          </Button>
        </>
      )}
    </div>,
    document.body,
  );
}
